// desk's harness, its core: a Claude Code session run through the Agent SDK with the SDK's own defaults and nothing
// added, so it runs as `claude` does in the user's terminal, with their settings, CLAUDE.md, rules, skills and hooks.
// Claude Code writes the transcript as always, and that is the record: a page draws what it holds, then each SDK message
// as it comes (socket.ts).
//
// How a chat's process lives, in the order this file goes:
//   - send() puts the user's message in the session's inbox, starting a process first if none runs.
//   - start() spawns `claude` through the SDK, which reads the inbox through messages(), one turn after another.
//   - read() takes everything Claude Code says, passes it on to the page, and notes when each turn starts and ends.
//   - closeIdle() ends a process that has been quiet for IDLE_CLOSE. The transcript stays, and the next send() resumes it.
//   - The rest tells the page and the sidebar where the session stands, and moves a session to another folder.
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

// --- A running session -----------------------------------------------------------------------------------------------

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

// One entry per session whose process runs in desk. It is a promise because a session is in here from the moment its
// process starts, so that a second message sent meanwhile does not start another.
const running = new Map<string, Promise<Session>>();

export const holds = (id: string) => running.has(id);

// --- Sending a message -----------------------------------------------------------------------------------------------

// An image goes in the message itself, as Claude Code's own composer sends one. Any other file is kept on disk and the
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

// The uuid is the page's own, so that the page can take the message back while it waits (withdraw). `now` is Claude
// Code's "send now", which does not wait for a running command to finish (the session host's, host.ts).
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

// Takes back a message Claude has not read yet, from desk's inbox or from Claude Code's own queue. False once Claude
// has read it.
export async function withdraw(id: string, uuid: string): Promise<boolean> {
  const s = await running.get(id);
  if (!s) return false;
  const at = s.inbox.findIndex((m) => m.uuid === uuid);
  if (at >= 0) return Boolean(s.inbox.splice(at, 1));
  // The SDK's Query has this method but leaves it out of its types.
  return Boolean(await (s.q as Query & { cancelAsyncMessage(uuid: string): Promise<boolean> }).cancelAsyncMessage(uuid));
}

export async function interrupt(id: string) {
  await (await running.get(id))?.q.interrupt();
}

// --- Starting the process --------------------------------------------------------------------------------------------

async function start(id: string): Promise<Session> {
  // A session that ran before resumes in its folder; a new one starts in the home folder, as a terminal does.
  const before = await getSessionInfo(id), cwd = await folderOf(id);
  const claude = which("claude");
  const s: Session = { q: null as unknown as Query, inbox: [], wake: null, working: false, since: Date.now(), heard: Date.now(), prompted: null, replied: null, ended: null, closing: false, runs: null, moving: null, ...streamed.nothing() };
  s.q = query({
    prompt: messages(id, s),
    options: {
      cwd,
      ...(before ? { resume: id } : { sessionId: id }),
      // Without it, the SDK gives Claude a bare system prompt instead of Claude Code's.
      systemPrompt: { type: "preset", preset: "claude_code" },
      includePartialMessages: true,
      // The user's own `claude` rather than the one the SDK comes with, so that the models are those the chip lists
      // (models.ts).
      ...(claude && { pathToClaudeCodeExecutable: claude }),
    },
  });
  void read(id, s);
  return s;
}

// The prompt stream the SDK reads: it hands Claude Code the inbox's messages one turn after another, and never ends,
// so the process lives until desk closes it. It holds messages back while the process is closing or moving, so that
// they go to the next process.
async function* messages(id: string, s: Session): AsyncGenerator<SDKUserMessage> {
  for (;;) {
    const next = s.moving || s.closing ? undefined : s.inbox.shift();
    if (next) {
      setWorking(id, s, true);
      yield next;
    } else await new Promise<void>((wake) => (s.wake = wake));
  }
}

// --- Reading what Claude Code says -----------------------------------------------------------------------------------

async function read(id: string, s: Session) {
  const idle = setInterval(() => closeIdle(id, s), 10_000);
  try {
    for await (const message of s.q) {
      s.heard = Date.now();
      // A turn that Claude starts on its own, such as when a task it left running finishes, counts as working too.
      if ((message.type === "stream_event" || message.type === "assistant") && !message.parent_tool_use_id) setWorking(id, s, true);
      streamed.take(s, message, (event) => emit(id, event as Event));
      emit(id, { type: "message", message });
      // The model or effort can change at the start and end of any turn, which a typed /model or /effort is too.
      const ended = message.type === "result";
      if (ended || (message.type === "system" && message.subtype === "init")) void look(id, s).catch(() => {}); // its process has gone
      if (!ended) continue;
      if (message.subtype === "success") s.replied = Date.now();
      setWorking(id, s, false);
      if (s.moving) s.q.close();
      else void count(id, s).catch(() => {}); // its process has gone
    }
  } catch (error) {
    // A process that dies throws here, and nothing waits on this call: uncaught, the error would take desk down.
    console.error(`desk harness: ${id}: ${(error as Error).message}`);
  } finally {
    // The process has ended, whether it closed idle, moved, or died.
    clearInterval(idle);
    running.delete(id);
    setWorking(id, s, false);
    tell(id, s, false);
    emit(id, { type: "tasks", tasks: [] }); // they ended with its process
    if (s.moving) void arrive(id, s);
    else if (s.closing && s.inbox.length) void resume(id, s);
  }
}

function setWorking(id: string, s: Session, working: boolean) {
  if (s.working === working) return;
  s.working = working;
  s.since = Date.now();
  if (!working) s.ended = s.since;
  emit(id, { type: "working", working, since: s.since });
  tell(id, s);
}

// --- Closing when idle, and resuming ---------------------------------------------------------------------------------

// A process holds memory for as long as it lives, and Claude Code never ends one on its own. The transcript stays, and
// the next message resumes the session. A session with a task still running keeps its process, since the task would end
// with it. Quiet is counted from anything Claude Code says, so that a task that just ended has time to start its turn.
function closeIdle(id: string, s: Session) {
  if (s.closing || s.working || s.moving || s.tasks.size || Date.now() - s.heard <= IDLE_CLOSE) return;
  s.closing = true;
  s.q.close();
}

// Messages sent while the old process was closing go to a new one.
async function resume(id: string, s: Session) {
  if (!running.has(id)) running.set(id, start(id));
  const next = await running.get(id)!;
  next.inbox.push(...s.inbox);
  next.wake?.();
}

// --- Telling the page and the sidebar --------------------------------------------------------------------------------

// "message" carries an SDK message, "moved" says the session's model, effort or context changed, and the rest are what
// the chat draws as they stand (streamed.ts, and "working").
export type Event = { type: string; message?: SDKMessage } & Record<string, unknown>;
type Watcher = (event: Event) => void;

// The pages open on each session (socket.ts).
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

// Where the session stands, for the Inbox and the sidebar (turns.ts).
const tell = (id: string, { working, prompted, replied, ended }: Session, open = true) =>
  turns.own({ id, open, working, asks: 0, prompted, replied, ended });

// The session as it runs now, for a page that just opened; null when no process runs it.
export async function now(id: string): Promise<{ working: boolean; since: number; partial: streamed.Block[]; tasks: streamed.Task[]; status: streamed.Status | null } | null> {
  const s = await running.get(id);
  return s ? { working: s.working, since: s.since, partial: [...s.partial.values()], tasks: tasksOf(s), status: s.status } : null;
}

// --- The model, effort and context the page shows --------------------------------------------------------------------

// What the session runs on, for the label above the composer.
export interface Runs {
  model: string;
  name: string;
  efforts: string[]; // the efforts the model takes
  effort: string; // "" when it sends none
}

// A running session's comes from Claude Code itself. A session with no process shows what it will start on: Claude Code
// resumes a session on the model of its last reply, at the effort it gives that model.
export async function runs(id: string): Promise<Runs> {
  const now = (await running.get(id))?.runs;
  if (now) return { ...(await describe(now.model)), effort: now.effort ?? "" };
  return describe(modelOf(await getSessionMessages(id)));
}

// The model of the last reply. Claude Code writes an API error as a reply of its own, from no model.
const modelOf = (messages: { type: string; message: unknown }[]) =>
  messages.map((m) => (m.type === "assistant" ? (m.message as { model?: string })?.model : undefined)).findLast((model) => model && model !== "<synthetic>");

async function look(id: string, s: Session) {
  s.runs = await applied(s.q);
  emit(id, { type: "moved" });
}

// How full each session's context was as its last turn ended, kept until desk restarts.
const contexts = new Map<string, Context>();
export const contextOf = (id: string) => contexts.get(id);

async function count(id: string, s: Session) {
  const { totalTokens, maxTokens, percentage } = await s.q.getContextUsage({ detail: "summary" });
  contexts.set(id, { tokens: totalTokens, max: maxTokens, percent: percentage });
  emit(id, { type: "moved" });
}

// --- Moving to another folder ----------------------------------------------------------------------------------------

// The SDK goes on naming the folder a session's transcript began in, so the folder it moved to is kept in the database.
export const folderOf = async (id: string) =>
  (await db.sql().query<{ folder: string }>("select folder from session_folders where session = $1", [id])).rows[0]?.folder
    ?? (await getSessionInfo(id))?.cwd ?? homedir();

export const movedTo = async () =>
  new Map((await db.sql().query<{ session: string; folder: string }>("select session, folder from session_folders")).rows.map((r) => [r.session, r.folder]));

// Claude Code loads a project's instructions only from the folder its process starts in, so a move ends the process
// once its turn ends and resumes the same conversation in the new folder. Messages sent meanwhile wait for the process
// there.
export async function move(id: string, folder: string) {
  const s = await running.get(id);
  if (!s) throw new Error("Nothing here runs that session.");
  // Background tasks end with the process.
  if (s.tasks.size) throw new Error(`Still running: ${tasksOf(s).map((t) => t.description).join("; ")}.`);
  await db.write((tx) => tx.query(`insert into session_folders values ($1, $2)
    on conflict (session) do update set folder = excluded.folder`, [id, folder]));
  s.moving = folder;
  if (!s.working) s.q.close();
}

// Starts the process in the new folder by telling Claude it moved, then hands it the messages that waited.
async function arrive(id: string, s: Session) {
  await send(id, { text: fill(MOVED, { folder: s.moving!, issue: "" }) });
  const there = await running.get(id);
  there?.inbox.push(...s.inbox);
  there?.wake?.();
}
