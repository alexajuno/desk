// desk's harness, its core: a Claude Code session run through the Agent SDK with the SDK's own defaults and nothing
// added, so it runs as `claude` does in the user's terminal, with their settings, CLAUDE.md, rules, skills and hooks.
// Claude Code writes the transcript as always, and that is the record: a page draws what it holds, then each SDK message
// as it comes (socket.ts).
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import * as db from "../db.ts";
import { applied, describe, type Applied, type Context } from "../models.ts";
import { which } from "../proc.ts";
import { fill, MOVED } from "../prompts.ts";
import * as streamed from "../streamed.ts";
import { IDLE_CLOSE, tasksOf, type Streamed } from "../streamed.ts";
import * as turns from "../turns.ts";
import { attach, type Upload } from "../uploads.ts";
import { getSessionInfo, getSessionMessages, query, type Query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export interface Runs {
  model: string;
  name: string;
  efforts: string[]; // what the model takes
  effort: string; // "" when it sends none
}

export interface Pick {
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

// "message" carries an SDK message, "moved" says the session's model, effort or context changed, and the rest are what
// the chat draws as they stand (streamed.ts, and "working").
export type Event = { type: string; message?: SDKMessage } & Record<string, unknown>;
type Watcher = (event: Event) => void;

interface Session extends Streamed {
  q: Query;
  inbox: SDKUserMessage[];
  wake: (() => void) | null;
  working: boolean;
  since: number; // when its turn last started or ended
  heard: number; // when Claude Code last said anything
  prompted: number | null; // when the user last wrote to it, or desk for them
  replied: number | null; // when its last turn ended with its reply
  ended: number | null; // when its last turn ended, however
  closing: boolean; // idle too long, its process on the way out
  runs: Applied | null; // what Claude Code said it runs on; null until it first said
  moving: string | null; // the folder it moves to once its turn ends
}

const running = new Map<string, Promise<Session>>();
const watchers = new Map<string, Set<Watcher>>();

function emit(id: string, event: Event) {
  for (const w of watchers.get(id) ?? []) w(event);
}

export function watch(id: string, w: Watcher): () => void {
  const set = watchers.get(id) ?? new Set();
  watchers.set(id, set.add(w));
  return () => {
    set.delete(w);
    if (!set.size) watchers.delete(id);
  };
}

// What the Inbox and the sidebar read of it (turns.ts).
const tell = (id: string, { working, prompted, replied, ended }: Session, open = true) =>
  turns.own({ id, open, working, asks: 0, prompted, replied, ended });

// The model and effort a session with no process starts on: what the user picked, or what it ran on as it was closed idle.
// From then on Claude Code holds them.
const picked = new Map<string, Pick>();

// Claude Code writes an API error as a reply of its own, from no model.
const modelOf = (messages: { type: string; message: unknown }[]) =>
  messages.map((m) => (m.type === "assistant" ? (m.message as { model?: string })?.model : undefined)).findLast((model) => model && model !== "<synthetic>");

// A running session's, as Claude Code says it. One with no process shows what it will start on: Claude Code resumes a
// session on the model of its last reply, at the effort it gives that model.
export async function runs(id: string): Promise<Runs> {
  const now = (await running.get(id))?.runs;
  if (now) return { ...(await describe(now.model)), effort: now.effort ?? "" };
  const pick = picked.get(id) ?? {};
  const told = await describe(pick.model ?? modelOf(await getSessionMessages(id)));
  return { ...told, effort: told.efforts.length ? pick.effort ?? told.effort : "" };
}

async function look(id: string, s: Session) {
  s.runs = await applied(s.q);
  picked.delete(id);
  emit(id, { type: "moved" });
}

export async function pick(id: string, { model, effort }: Pick): Promise<Runs> {
  const s = await running.get(id);
  if (s && !s.closing) {
    if (model) await s.q.setModel(model);
    if (effort) await s.q.applyFlagSettings({ effortLevel: effort });
    await look(id, s);
  } else {
    picked.set(id, { ...picked.get(id), ...(model && { model }), ...(effort && { effort }) });
    emit(id, { type: "moved" });
  }
  return runs(id);
}

// The session as it runs now, for a page that just opened; null when nothing here runs it.
export async function now(id: string): Promise<{ working: boolean; since: number; partial: streamed.Block[]; tasks: streamed.Task[]; status: streamed.Status | null } | null> {
  const s = await running.get(id);
  return s ? { working: s.working, since: s.since, partial: [...s.partial.values()], tasks: tasksOf(s), status: s.status } : null;
}

// The SDK goes on naming the folder a session's transcript began in, so the one it moved to is kept here.
export const folderOf = async (id: string) =>
  (await db.sql().query<{ folder: string }>("select folder from session_folders where session = $1", [id])).rows[0]?.folder
    ?? (await getSessionInfo(id))?.cwd ?? homedir();

export const movedTo = async () =>
  new Map((await db.sql().query<{ session: string; folder: string }>("select session, folder from session_folders")).rows.map((r) => [r.session, r.folder]));

export const holds = (id: string) => running.has(id);

// Into another folder once its turn ends, so that Claude Code loads what that folder holds, in the same conversation.
// What is sent meanwhile waits for the process there.
export async function move(id: string, folder: string) {
  const s = await running.get(id);
  if (!s) throw new Error("Nothing here runs that session.");
  // They end with its process.
  if (s.tasks.size) throw new Error(`Still running: ${tasksOf(s).map((t) => t.description).join("; ")}.`);
  await db.write((tx) => tx.query(`insert into session_folders values ($1, $2)
    on conflict (session) do update set folder = excluded.folder`, [id, folder]));
  s.moving = folder;
  if (!s.working) s.q.close();
}

// How full the session's context was as its last turn ended, until desk restarts.
const contexts = new Map<string, Context>();
export const contextOf = (id: string) => contexts.get(id);

async function count(id: string, s: Session) {
  const { totalTokens, maxTokens, percentage } = await s.q.getContextUsage({ detail: "summary" });
  contexts.set(id, { tokens: totalTokens, max: maxTokens, percent: percentage });
  emit(id, { type: "moved" });
}

// An image goes in the message itself, as Claude Code's own composer sends one; any other file is kept on disk and the
// message names it by its path (uploads.ts), as a file dragged into Claude Code's terminal is.
export interface Image {
  media_type: string;
  data: string; // base64
}

export interface Sent {
  text?: string;
  images?: Image[];
  files?: Upload[];
  uuid?: string;
  now?: boolean;
}

// The uuid, the page's own, is how it takes the message back while it waits (withdraw). now: Claude Code's send now,
// which waits for no running command (the host's, host.ts).
export async function send(id: string, { text = "", images = [], files = [], uuid = randomUUID(), now = false }: Sent) {
  const typed = attach(id, text, files);
  const content = images.length
    ? [...images.map(({ media_type, data }) => ({ type: "image" as const, source: { type: "base64" as const, media_type: media_type as "image/png", data } })),
       ...(typed ? [{ type: "text" as const, text: typed }] : [])]
    : typed;
  if (!running.has(id)) running.set(id, start(id));
  const s = await running.get(id)!;
  const urgent = now && s.working;
  s.inbox.push({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, uuid: uuid as SDKUserMessage["uuid"], ...(urgent && { priority: "now" as const }) });
  s.prompted = Date.now();
  tell(id, s);
  s.wake?.();
  if (urgent) await s.q.backgroundTasks().catch(() => {}); // it throws when background tasks are turned off: then it waits
}

// Take back a message Claude has not read yet, from here or from Claude Code's own queue. False once Claude has read it.
export async function withdraw(id: string, uuid: string): Promise<boolean> {
  const s = await running.get(id);
  if (!s) return false;
  const at = s.inbox.findIndex((m) => m.uuid === uuid);
  if (at >= 0) return Boolean(s.inbox.splice(at, 1));
  // The SDK's Query has it but types it not.
  return Boolean(await (s.q as Query & { cancelAsyncMessage(uuid: string): Promise<boolean> }).cancelAsyncMessage(uuid));
}

export async function interrupt(id: string) {
  await (await running.get(id))?.q.interrupt();
}

function setWorking(id: string, s: Session, working: boolean) {
  if (s.working === working) return;
  s.working = working;
  s.since = Date.now();
  if (!working) s.ended = s.since;
  emit(id, { type: "working", working, since: s.since });
  tell(id, s);
}

// Claude Code reads the messages as they are sent, one turn after another, from this one process.
async function* messages(id: string, s: Session): AsyncGenerator<SDKUserMessage> {
  for (;;) {
    const next = s.moving || s.closing ? undefined : s.inbox.shift();
    if (next) {
      setWorking(id, s, true);
      yield next;
    } else await new Promise<void>((wake) => (s.wake = wake));
  }
}

async function start(id: string): Promise<Session> {
  // A session that ran before resumes in its folder; a new one starts in the home folder, as a terminal does.
  const before = await getSessionInfo(id), cwd = await folderOf(id);
  const { model, effort } = picked.get(id) ?? {}, claude = which("claude");
  const s: Session = { q: null as unknown as Query, inbox: [], wake: null, working: false, since: Date.now(), heard: Date.now(), prompted: null, replied: null, ended: null, closing: false, runs: null, moving: null, ...streamed.nothing() };
  s.q = query({
    prompt: messages(id, s),
    options: {
      cwd,
      ...(before ? { resume: id } : { sessionId: id }),
      // Left out, the SDK gives Claude a bare prompt rather than Claude Code's.
      systemPrompt: { type: "preset", preset: "claude_code" },
      includePartialMessages: true,
      // Only what the user picked: an effort passed stays through every change of model, as one picked does.
      ...(model && { model }),
      ...(effort && { effort }),
      // The user's own, rather than the one the SDK comes with, so that the models are those the chip lists (models.ts).
      ...(claude && { pathToClaudeCodeExecutable: claude }),
    },
  });
  void read(id, s);
  return s;
}

// Ends an idle session's process, which holds memory as long as it lives; the transcript stays, and the next message
// resumes it. One with a task still running keeps its process, which the task would end with. Quiet is counted from
// anything Claude Code says, so that a task that just ended has time to start its turn.
function closeIdle(id: string, s: Session) {
  if (s.closing || s.working || s.moving || s.tasks.size || Date.now() - s.heard <= IDLE_CLOSE) return;
  s.closing = true;
  // A resume alone would drop the effort.
  if (s.runs) picked.set(id, { model: s.runs.model, ...(s.runs.effort && { effort: s.runs.effort }) });
  s.q.close();
}

async function read(id: string, s: Session) {
  const idle = setInterval(() => closeIdle(id, s), 10_000);
  try {
    for await (const message of s.q) {
      s.heard = Date.now();
      // A turn Claude starts on its own, such as when a task it left running finishes, works too.
      if ((message.type === "stream_event" || message.type === "assistant") && !message.parent_tool_use_id) setWorking(id, s, true);
      streamed.take(s, message, (event) => emit(id, event as Event));
      emit(id, { type: "message", message });
      // As a turn starts and as it ends, which a /model or /effort sent to Claude does too.
      const ended = message.type === "result";
      if (ended || (message.type === "system" && message.subtype === "init")) void look(id, s).catch(() => {}); // its process has gone
      if (!ended) continue;
      if (message.subtype === "success") s.replied = Date.now();
      setWorking(id, s, false);
      if (s.moving) s.q.close();
      else void count(id, s).catch(() => {}); // its process has gone
    }
  } catch (error) {
    // A process that dies throws here, and nothing waits on this call: uncaught, it would take desk down.
    console.error(`desk harness: ${id}: ${(error as Error).message}`);
  } finally {
    clearInterval(idle);
    running.delete(id);
    setWorking(id, s, false);
    tell(id, s, false);
    emit(id, { type: "tasks", tasks: [] }); // they ended with its process
    if (s.moving) void arrive(id, s);
    else if (s.closing && s.inbox.length) void resume(id, s);
  }
}

// What was sent while its process was closing goes to a new one.
async function resume(id: string, s: Session) {
  if (!running.has(id)) running.set(id, start(id));
  const next = await running.get(id)!;
  next.inbox.push(...s.inbox);
  next.wake?.();
}

async function arrive(id: string, s: Session) {
  await send(id, { text: fill(MOVED, { folder: s.moving!, issue: "" }) });
  const there = await running.get(id);
  there?.inbox.push(...s.inbox);
  there?.wake?.();
}
