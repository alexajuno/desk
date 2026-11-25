// desk's harness, its core: a Claude Code session run through the Agent SDK with the SDK's own defaults and nothing
// added, so it runs as `claude` does in the user's terminal, with their settings, CLAUDE.md, rules, skills and hooks.
// Claude Code writes the transcript as always, and that is the record: a page reads it with getSessionMessages, then
// gets each SDK message as it comes, untouched.
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { claudeDefault, describe } from "../models.ts";
import { attach, type Upload } from "../uploads.ts";
import { getSessionInfo, getSessionMessages, query, type Query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export interface Runs {
  model: string;
  name: string;
  effort: string; // "" until picked: Claude Code's own default runs
}

export interface Pick {
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

export type Event = { type: "message"; message: SDKMessage } | { type: "working"; working: boolean } | { type: "runs"; runs: Runs };
type Watcher = (event: Event) => void;

interface Session {
  q: Query;
  inbox: SDKUserMessage[];
  wake: (() => void) | null;
  working: boolean;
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

const modelOf = (messages: { type: string; message: unknown }[]) =>
  messages.findLast((m) => m.type === "assistant" && (m.message as { model?: string })?.model)?.message as { model?: string } | undefined;

export async function runs(id: string): Promise<Runs> {
  const pick = picked.get(id) ?? {};
  const model = pick.model ?? modelOf(await history(id))?.model ?? claudeDefault().model ?? "default";
  return { ...describe(model), effort: pick.effort ?? claudeDefault(model).effort ?? "" };
}

export async function pick(id: string, change: Pick) {
  const now = { ...picked.get(id), ...(change.model && { model: change.model }), ...(change.effort && { effort: change.effort }) };
  picked.set(id, now);
  const s = await running.get(id);
  if (s && change.model) await s.q.setModel(change.model);
  if (s && change.effort) await s.q.applyFlagSettings({ effortLevel: change.effort });
  emit(id, { type: "runs", runs: await runs(id) });
}

export const history = (id: string) => getSessionMessages(id, { includeSystemMessages: true });

export async function working(id: string): Promise<boolean> {
  return Boolean(await running.get(id)?.then((s) => s.working));
}

// An image goes in the message itself, as Claude Code's own composer sends one; any other file is kept on disk and the
// message names it by its path (uploads.ts), as a file dragged into Claude Code's terminal is.
export interface Image {
  media_type: string;
  data: string; // base64
}

export async function send(id: string, text: string, images: Image[] = [], files: Upload[] = []) {
  const typed = attach(id, text, files);
  const content = images.length
    ? [...images.map(({ media_type, data }) => ({ type: "image" as const, source: { type: "base64" as const, media_type: media_type as "image/png", data } })),
       ...(typed ? [{ type: "text" as const, text: typed }] : [])]
    : typed;
  const message: SDKUserMessage = { type: "user", message: { role: "user", content }, parent_tool_use_id: null, uuid: randomUUID() };
  if (!running.has(id)) running.set(id, start(id));
  const s = await running.get(id)!;
  s.inbox.push(message);
  s.wake?.();
  emit(id, { type: "message", message });
}

export async function interrupt(id: string) {
  await (await running.get(id))?.q.interrupt();
}

function setWorking(id: string, s: Session, working: boolean) {
  if (s.working === working) return;
  s.working = working;
  emit(id, { type: "working", working });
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
  const s: Session = { q: null as unknown as Query, inbox: [], wake: null, working: false };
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
      emit(id, { type: "message", message });
      if (message.type === "result") setWorking(id, s, false);
    }
  } finally {
    running.delete(id);
    setWorking(id, s, false);
  }
}
