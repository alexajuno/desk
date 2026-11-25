// desk's harness, its core: a Claude Code session run through the Agent SDK with the SDK's own defaults and nothing
// added, so it runs as `claude` does in the user's terminal, with their settings, CLAUDE.md, rules, skills and hooks.
// Claude Code writes the transcript as always, and that is the record: a page draws what it holds, then each SDK message
// as it comes (socket.ts).
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { claudeDefault, describe, type Context } from "../models.ts";
import * as streamed from "../streamed.ts";
import { tasksOf, type Streamed } from "../streamed.ts";
import { attach, type Upload } from "../uploads.ts";
import { getSessionInfo, getSessionMessages, query, type Query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export interface Runs {
  model: string;
  name: string;
  efforts: string[]; // what the model takes
  effort: string; // "" until picked: Claude Code's own default runs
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

// What a session runs on, picked from the chip and kept until desk restarts; after that, the model of the transcript's
// last reply, which is what the session resumed on (start passes it), and then what ~/.claude/settings.json says.
const picked = new Map<string, Pick>();

// Claude Code writes an API error as a reply of its own, from no model.
const modelOf = (messages: { type: string; message: unknown }[]) =>
  messages.map((m) => (m.type === "assistant" ? (m.message as { model?: string })?.model : undefined)).findLast((model) => model && model !== "<synthetic>");

export async function runs(id: string): Promise<Runs> {
  const pick = picked.get(id) ?? {};
  const model = pick.model ?? modelOf(await getSessionMessages(id)) ?? claudeDefault().model ?? "default";
  const told = await describe(model);
  return { ...told, effort: told.efforts.length ? pick.effort ?? claudeDefault(model).effort ?? "" : "" };
}

export async function pick(id: string, change: Pick) {
  const now = { ...picked.get(id), ...(change.model && { model: change.model }), ...(change.effort && { effort: change.effort }) };
  picked.set(id, now);
  const s = await running.get(id);
  if (s && change.model) await s.q.setModel(change.model);
  if (s && change.effort) await s.q.applyFlagSettings({ effortLevel: change.effort });
  emit(id, { type: "moved" });
}

// The session as it runs now, for a page that just opened; null when nothing here runs it.
export async function now(id: string): Promise<{ working: boolean; since: number; partial: streamed.Block[]; tasks: streamed.Task[]; status: streamed.Status | null } | null> {
  const s = await running.get(id);
  return s ? { working: s.working, since: s.since, partial: [...s.partial.values()], tasks: tasksOf(s), status: s.status } : null;
}

export const folderOf = async (id: string) => (await getSessionInfo(id))?.cwd ?? homedir();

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
  emit(id, { type: "working", working, since: s.since });
}

// Claude Code reads the messages as they are sent, one turn after another, from this one process.
async function* messages(id: string, s: Session): AsyncGenerator<SDKUserMessage> {
  for (;;) {
    const next = s.inbox.shift();
    if (next) {
      setWorking(id, s, true);
      yield next;
    } else await new Promise<void>((wake) => (s.wake = wake));
  }
}

async function start(id: string): Promise<Session> {
  // A session that ran before resumes in the folder it ran in; a new one starts in the home folder, as a terminal does.
  const before = await getSessionInfo(id);
  const now = await runs(id);
  const s: Session = { q: null as unknown as Query, inbox: [], wake: null, working: false, since: Date.now(), ...streamed.nothing() };
  s.q = query({
    prompt: messages(id, s),
    options: {
      cwd: before?.cwd ?? homedir(),
      ...(before ? { resume: id } : { sessionId: id }),
      // Left out, the SDK gives Claude a bare prompt rather than Claude Code's.
      systemPrompt: { type: "preset", preset: "claude_code" },
      includePartialMessages: true,
      ...(now.model !== "default" && { model: now.model }),
      ...(now.effort && { effort: now.effort as Pick["effort"] }),
    },
  });
  void read(id, s);
  return s;
}

async function read(id: string, s: Session) {
  try {
    for await (const message of s.q) {
      // A turn Claude starts on its own, such as when a task it left running finishes, works too.
      if ((message.type === "stream_event" || message.type === "assistant") && !message.parent_tool_use_id) setWorking(id, s, true);
      streamed.take(s, message, (event) => emit(id, event as Event));
      emit(id, { type: "message", message });
      if (message.type !== "result") continue;
      setWorking(id, s, false);
      void count(id, s).catch(() => {}); // its process has gone
    }
  } finally {
    running.delete(id);
    setWorking(id, s, false);
    emit(id, { type: "tasks", tasks: [] }); // they ended with its process
  }
}
