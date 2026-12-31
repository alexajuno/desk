// desk's session host: it holds the Claude Code sessions desk's chats talk to, each one Claude Code run through the
// Agent SDK with the SDK's own defaults and nothing added, so it runs as `claude` does in the user's terminal, with their
// settings, CLAUDE.md, rules, skills and hooks. It runs on its own, apart from desk's server: desk restarts on every
// landing, and a turn running inside it would be cut off. desk starts it (hosted.ts) in a systemd scope of its own, which
// desk.service's restart leaves alone, and talks to it over a unix socket. Run: node apps/server/src/host.ts --socket <path>.
//
// The session's transcript (~/.claude/projects/<folder>/<id>.jsonl) stays the record, written by Claude Code as always:
// desk reads the finished messages there. What only the host knows it sends over each session's event stream: the words
// as they stream, whether a turn runs, and what runs beside it.
//
//     {"type": "hello", "working": true, "since": <ms>, "partial": [<block>, ...], "tasks": [...], "status": …}
//                                                                                             first, on connect
//     {"type": "stream", "msg": "msg_…", "index": 0, "kind": "text", "text": "…"}            a piece of a block
//     {"type": "message", "entry": <the SDK's assistant or user message>}                    a block done
//     {"type": "working", "working": false, "since": <ms>}                                    a turn began or ended
//     {"type": "tasks", "tasks": [<task>, ...]}                                               what runs now changed
//     {"type": "status", "status": <status> | null}                                           a retry, a compaction, a limit
//     {"type": "runs"}                                         its model or effort may have changed: ask /runs
//     {"type": "closed", "error": "…"}                                                        the process ended
//
// A <task> is something Claude Code runs beside the conversation: a subagent, a background command, a watch (Task).
// A <status> is what holds the turn up, which the panel's working line says: {kind: "retry" | "compacting" | "limit", …}.
//
// desk itself hears what each session does from the host, which keeps a WebSocket open to desk's /api/host (turns.ts
// there says what goes over it): whether its process runs, whether a turn runs, when the user last wrote to it and it
// last replied, and what it has spent so far.
//
// How a session's process lives, in the order this file goes:
//   - start() spawns `claude` through the SDK, which reads the session's inbox through inbox(), one turn after another.
//   - take() hears everything Claude Code says, passes it on, and notes when each turn starts and ends.
//   - Idle for IDLE_CLOSE, the process ends. The transcript stays, and desk's next message resumes it.
//   - A move ends the process once its turn ends; messages that came meanwhile start it again in the new folder.
//   - A compaction the session asked for goes in as its turn ends, and the note that carries it on once that ends.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createSdkMcpServer, query, tool, type HookInput, type HookJSONOutput, type Query, type SDKMessage, type SDKResultMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import { WebSocket } from "ws";
import { z } from "zod";
import { startingMode } from "./permission.ts";
import * as streamed from "./streamed.ts";
import { IDLE_CLOSE, tasksOf, type Streamed } from "./streamed.ts";

const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] ?? "" : "");
const SOCKET = option("--socket");
if (!SOCKET) throw new Error("usage: node host.ts --socket <path> [--desk <desk's address>]");
const DESK = option("--desk"); // desk, which the host tells what each session does: http://127.0.0.1:<port>
// desk compares this with its own copy of the files, and starts a host of the new code beside this one when they differ;
// this one then drains, taking no new session, and desk asks it to quit once it holds none (hosted.ts, whose CODE lists
// the same files).
const EXT = extname(fileURLToPath(import.meta.url));
const VERSION = ["./host", "./streamed"].reduce((h, f) => h.update(readFileSync(fileURLToPath(new URL(f + EXT, import.meta.url)))), createHash("sha1"))
  .digest("hex").slice(0, 12);
// The user's own Claude Code, the one their terminal runs, rather than the copy the SDK's package carries.
const CLAUDE = execFileSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).trim();

type Content = string | Record<string, unknown>[];

// What desk starts a session with: where it runs, and for a chat that keeps its own, the model, the effort and the agent
// (hosted.ts says each).
export interface StartOptions {
  id?: string;
  resume?: boolean;
  cwd: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  additionalDirectories?: string[];
  agent?: string;
  settings?: Record<string, unknown>;
  env?: Record<string, string>;
  message?: Content;
  uuid?: string; // the message's, by which the panel that sent it knows it in the transcript
  resumeAt?: string; // resume only up to this entry of the transcript, leaving what followed it (an edited message)
  compact?: boolean;
}

interface Session extends Streamed {
  id: string;
  o: StartOptions; // as it started, for a move to start it again the same way in another folder
  q: Query;
  inbox: SDKUserMessage[]; // messages not yet read by Claude Code
  compact: string | null;
  compacting: boolean;
  held: SDKUserMessage[];
  failed: string | null; // the note that goes in place of the first one held when the compaction failed
  compacted: boolean;
  why: string;
  wake: (() => void) | null;
  working: boolean;
  cut: boolean;
  since: number; // when it last started or finished a turn
  heard: number; // when Claude Code last said anything
  prompted: number | null; // when the user last wrote to it, or desk for them, in ms
  replied: number | null; // when its last turn ended with its reply
  finished: number | null; // when its last turn ended, however: its reply, Stop, an error, or its process going
  spent: Spent | null; // what it has spent so far, from its last turn's result (spentOf)
  windows: Record<string, number>;
  watchers: Set<WebSocket>;
  closing: boolean; // its process asked to end: it reads no more messages
  moving: string | null; // the folder it starts again in once its turn ends
  closed: boolean; // its process has ended
  opening: Set<string>;
  ended: Promise<void>; // once it has
}

const sessions = new Map<string, Session>();
let stopping = false;

function send(s: Session, event: Record<string, unknown>) {
  const text = JSON.stringify(event);
  for (const ws of s.watchers) ws.send(text);
}

function setWorking(s: Session, working: boolean) {
  if (s.working === working) return;
  s.working = working;
  s.since = Date.now();
  send(s, { type: "working", working, since: s.since });
  tell(s);
}

// Words the user wrote, as the transcript's reader on desk's side counted them before (sessions.ts): not a slash
// command, nor what a script or desk pushes in a tag such as <desk-push>, nor a screenshot alone.
const textOf = (content: Content) =>
  (typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n")).trim();

function said(content: Content): boolean {
  const text = textOf(content);
  return Boolean(text) && !text.startsWith("<") && !/^\/[\w:-]+(\s|$)/.test(text);
}

// The messages Claude Code reads, one at a time, as the user sends them; it reads the next while a turn runs and folds
// it in, as Enter does in its terminal. A process that closes or moves reads no more, so that they go to the next one.
async function* inbox(s: Session): AsyncGenerator<SDKUserMessage> {
  while (!s.closed) {
    const next = s.closing || s.moving ? undefined : s.inbox.shift();
    if (next) {
      if (said(next.message.content as Content)) {
        s.prompted = Date.now();
        tell(s);
      }
      setWorking(s, true);
      yield next;
      continue;
    }
    await new Promise<void>((r) => (s.wake = r));
    s.wake = null;
  }
}

// The uuid, when the panel gave one, is how the message is taken back while it waits (withdraw). Priority "now" has
// Claude Code read it at once, cutting short the reply it writes, rather than at the turn's next step.
function userMessage(content: Content, uuid?: string, priority?: SDKUserMessage["priority"]): SDKUserMessage {
  return { type: "user", message: { role: "user", content: content as never }, parent_tool_use_id: null, session_id: "", origin: { kind: "human" },
    ...(uuid ? { uuid } : {}), ...(priority ? { priority } : {}) } as SDKUserMessage;
}

function queue(s: Session, message: SDKUserMessage | null, compact = false) {
  if (compact && !s.working) {
    s.inbox.push(userMessage("/compact"));
    s.compacting = true;
  }
  if (message) (s.compacting && message.priority !== "now" ? s.held : s.inbox).push(message);
  tell(s);
}

async function stepDone(id: string, input: HookInput): Promise<HookJSONOutput> {
  if (!DESK || input.hook_event_name !== "PostToolUse" || input.agent_id || (input.tool_input as { status?: string }).status !== "completed") return {};
  try {
    const res = await fetch(`${DESK}/api/sessions/${id}/step`, { signal: AbortSignal.timeout(5_000) });
    const { note } = (res.ok ? await res.json() : {}) as { note?: string | null };
    return note ? { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: note } } : {};
  } catch {
    return {};
  }
}

const WAIT_FOR = "Call this last in a turn after which the work still waits on something other than the user, such as a review, QA, a release, "
  + "a background command or a set time, even when what you were asked for in this turn is done, and name that thing in a few words. "
  + "Do not call it when the user has to answer or decide something, nor for a dev server left running.";

async function waitFor(id: string, on: string): Promise<string> {
  try {
    const res = await fetch(`${DESK}/api/sessions/${id}/waiting`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ on }), signal: AbortSignal.timeout(5_000) });
    if (res.ok) return "Noted.";
  } catch {}
  return "desk did not answer, so this was not noted.";
}

const deskTools = (id: string) => createSdkMcpServer({ name: "desk", tools: [
  tool("wait_for", WAIT_FOR, { on: z.string() }, async ({ on }) => ({ content: [{ type: "text", text: await waitFor(id, on) }] }), { alwaysLoad: true }),
] });

type Waiting = Pick<Session, "inbox" | "held" | "failed" | "compacting" | "working" | "since">;

function start(o: StartOptions, waiting: Waiting = { inbox: [], held: [], failed: null, compacting: false, working: false, since: Date.now() }): Session {
  const id = o.id ?? randomUUID();
  // The message and where to resume at are for this start alone: a later one, as after a move, takes the session whole.
  const s: Session = { id, o: { ...o, id, message: undefined, uuid: undefined, resumeAt: undefined, compact: undefined }, q: null as unknown as Query, ...waiting, compact: null, compacted: false, why: "", wake: null, cut: false,
    heard: Date.now(), prompted: null, replied: null, finished: null, spent: null, windows: {}, watchers: new Set(), closing: false,
    moving: null, closed: false, opening: new Set(), ended: Promise.resolve(), ...streamed.nothing() };
  // The first message waits in the inbox before the SDK first reads it.
  if (o.message || o.compact) queue(s, o.message ? userMessage(o.message, o.uuid) : null, o.compact);
  // With an MCP server of its own, query() reads the inbox a moment later, and the session is at work from now.
  if (s.inbox.length) setWorking(s, true);
  s.q = query({
    prompt: inbox(s),
    options: {
      cwd: o.cwd,
      ...(o.resume ? { resume: id } : { sessionId: id }),
      ...(o.resumeAt ? { resumeSessionAt: o.resumeAt } : {}),
      // Without it, the SDK gives Claude a bare system prompt instead of Claude Code's.
      systemPrompt: { type: "preset", preset: "claude_code" },
      ...(o.model ? { model: o.model } : {}),
      ...(o.effort ? { effort: o.effort } : {}),
      ...(o.additionalDirectories?.length ? { additionalDirectories: o.additionalDirectories } : {}),
      ...(o.agent ? { agent: o.agent } : {}),
      ...(o.settings ? { settings: o.settings } : {}),
      ...(startingMode() ? { permissionMode: startingMode() } : {}),
      ...(o.env ? { env: { ...process.env, ...o.env } } : {}),
      hooks: { PostToolUse: [{ matcher: "TaskUpdate", hooks: [(input) => stepDone(id, input)] }] },
      mcpServers: { desk: deskTools(id) },
      allowedTools: ["mcp__desk__wait_for"],
      includePartialMessages: true,
      pathToClaudeCodeExecutable: CLAUDE,
    },
  });
  sessions.set(id, s);
  s.ended = read(s);
  tell(s);
  if (!o.resume && o.message) titled(s, textOf(o.message));
  return s;
}

// Claude Code names a new session from its first message, a few seconds in, and sends no word when it has. Asking for the
// name answers once there is one, and desk is then told of the session again, so it reads the title. The wait lets the
// transcript's line land, past desk's last look at it, which it reuses for a moment (sessions.ts, LOOK_FOR). The SDK
// has the method and leaves it out of its types.
function titled(s: Session, message: string) {
  const q = s.q as Query & { generateSessionTitle(description: string, options: { persist: boolean }): Promise<string | null> };
  void q.generateSessionTitle(message, { persist: true })
    .then(() => setTimeout(() => tell(s), 1500))
    .catch((e) => console.error(`desk host: ${s.id}: no title: ${(e as Error).message}`));
}

// Read what Claude Code says until its process ends, whether it closed idle, moved, or died. Messages that came while
// it closed or moved start it again, in the folder it moved to.
async function read(s: Session) {
  let error = "";
  try {
    for await (const m of s.q) take(s, m);
  } catch (e) {
    error = (e as Error).message;
    console.error(`desk host: ${s.id}: ${error}`);
  } finally {
    s.closed = true;
    s.wake?.();
    if (sessions.get(s.id) === s) sessions.delete(s.id);
    const inTurn = s.working && !s.compacting;
    if (s.compacting && !s.inbox.length && (s.moving || !s.closing)) {
      s.inbox = afterCompaction(s);
      s.compacting = false;
    }
    const goesOn = s.working && movesOn(s) && !stopping;
    if (!goesOn) {
      if (inTurn) s.finished = Date.now(); // cut short
      tell(s);
    }
    send(s, { type: "closed", error, goesOn });
    for (const ws of s.watchers) ws.close();
    if (s.inbox.length && !stopping) start({ ...s.o, resume: true, cwd: s.moving ?? s.o.cwd }, { inbox: s.inbox, held: s.compacting ? s.held : [], failed: s.compacting ? s.failed : null, compacting: s.compacting,
      working: goesOn, since: goesOn ? s.since : Date.now() });
  }
}

function afterCompaction(s: Session): SDKUserMessage[] {
  const held = s.held.splice(0);
  if (s.failed && !s.compacted) held[0] = userMessage(s.failed.replace("{why}", () => s.why || "Claude Code gave no reason."));
  s.failed = null;
  s.compacted = false;
  s.why = "";
  return held;
}

const movesOn = (s: Session) => Boolean(s.moving && s.inbox.length);

function take(s: Session, m: SDKMessage) {
  s.heard = Date.now();
  // A turn Claude starts on its own, such as when a task it left running in the background finishes, works too.
  if ((m.type === "stream_event" || m.type === "assistant") && !m.parent_tool_use_id) setWorking(s, true);
  const tasks = s.tasks.size;
  streamed.take(s, m, (event) => send(s, event));
  if (s.tasks.size !== tasks) tell(s);
  opened(s, m);
  if ((m.type === "assistant" || m.type === "user") && !m.parent_tool_use_id) send(s, { type: "message", entry: m });
  // The model or effort can change at the start and end of any turn, which a typed /model or /effort is too.
  if (m.type === "result" || (m.type === "system" && m.subtype === "init")) send(s, { type: "runs" });
  if (m.type === "system" && m.subtype === "compact_boundary") s.compacted = true;
  if (m.type === "system" && m.subtype === "status" && m.compact_error) s.why = m.compact_error;
  if (m.type !== "result") return;
  const cut = s.cut && Boolean(m.terminal_reason?.startsWith("aborted"));
  s.cut = false;
  if (!s.compacting && !cut && !s.compact && !movesOn(s)) {
    s.finished = Date.now();
    if (m.subtype === "success") s.replied = s.finished;
  }
  s.spent = spentOf(m) ?? s.spent;
  for (const [model, u] of Object.entries(m.modelUsage ?? {})) if (u.contextWindow) s.windows[model] = u.contextWindow;
  tell(s);
  if (s.compacting) {
    s.compacting = false;
    s.inbox.push(...afterCompaction(s));
  } else if (s.compact) {
    s.inbox.push(userMessage(s.compact));
    s.compact = null;
    s.compacting = true;
    s.compacted = false;
    s.why = "";
  }
  if (s.inbox.length) s.wake?.();
  if (!movesOn(s) && ((!s.inbox.length && !cut) || s.closing || s.moving)) setWorking(s, false);
  if (s.moving) close(s);
}

const OPENS = /gh\s+(pr\s+create|stack\s+submit)/;
const PULL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;

function opened(s: Session, m: SDKMessage) {
  if (m.type !== "assistant" && m.type !== "user") return;
  const content = (m.message as { content?: unknown }).content;
  if (!Array.isArray(content)) return;
  for (const b of content as Record<string, any>[]) {
    if (m.type === "assistant" && b.type === "tool_use" && b.name === "Bash" && OPENS.test(String(b.input?.command ?? ""))) s.opening.add(String(b.id));
    if (m.type !== "user" || b.type !== "tool_result" || !s.opening.delete(String(b.tool_use_id))) continue;
    const text = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((c: Record<string, unknown>) => String(c.text ?? "")).join("\n") : "";
    const prs = [...new Set(text.match(PULL) ?? [])];
    if (prs.length && desk?.readyState === WebSocket.OPEN) desk.send(JSON.stringify({ type: "opened", id: s.id, prs }));
  }
}

// --- telling desk ------------------------------------------------------------------------------------------------------
// Each session's state goes to desk the moment it changes, several changes at once as one. While desk is away, as it
// restarts on every landing, the host tries again each second, and says every session anew once it is back: one that
// ended meanwhile is left out, which tells desk so.

let desk: WebSocket | null = null; // open
const changed = new Set<Session>();

// asks: the questions waiting on the user, which the host no longer asks, and a desk that has not restarted since still
// writes into a column that takes no null (turns.ts).
const stateOf = (s: Session) => ({ id: s.id, open: !s.closed, working: s.working && !s.closed, asks: 0, prompted: s.prompted, replied: s.replied,
  ended: s.finished, cost: s.spent?.cost ?? null, tokens: s.spent?.tokens ?? null, tasks: s.closed ? 0 : s.tasks.size,
  compacting: s.compacting && !s.held.length && !s.closed });

// What the session has spent so far, as Claude Code counts it on each turn's result: its dollars, and the tokens its
// model calls read, fresh or from the cache, subagents' and compactions' included. Both are running totals, which a
// resumed session carries on from the total its transcript saved as its last process ended. A crash's result, zeroed,
// says nothing.
interface Spent {
  cost: number;
  tokens: number;
}

function spentOf(m: SDKResultMessage): Spent | null {
  const used = Object.values(m.modelUsage ?? {});
  if (typeof m.total_cost_usd !== "number" || (!m.total_cost_usd && !used.length)) return null;
  return { cost: m.total_cost_usd, tokens: used.reduce((n, u) => n + (u.inputTokens ?? 0) + (u.cacheReadInputTokens ?? 0) + (u.cacheCreationInputTokens ?? 0), 0) };
}

function tell(s: Session) {
  if (!changed.size) queueMicrotask(flush);
  changed.add(s);
}

function flush() {
  const now = [...changed];
  changed.clear();
  if (desk?.readyState !== WebSocket.OPEN) return;
  for (const s of now) desk.send(JSON.stringify({ type: "session", ...stateOf(s) }));
}

function reach() {
  if (!DESK) return;
  // desk takes this socket only from its own address, as it does its pages' (app.ts, fromDesk).
  const ws = new WebSocket(`${DESK.replace(/^http/, "ws")}/api/host`, { origin: DESK });
  ws.on("open", () => {
    desk = ws;
    // version: this host's, which tells desk which of its hosts this is.
    ws.send(JSON.stringify({ type: "hello", version: VERSION, sessions: [...sessions.values()].filter((s) => !s.closed).map(stateOf) }));
  });
  ws.on("close", () => {
    if (desk === ws) desk = null;
    setTimeout(reach, 1000);
  });
  ws.on("error", () => {}); // it closes next
}

// --- closing -----------------------------------------------------------------------------------------------------------

// End a session's process; its transcript stays, and its next message resumes it.
function close(s: Session) {
  s.closing = true;
  s.wake?.();
  try {
    s.q.close();
  } catch {
    // already ended
  }
}

// A process holds memory for as long as it lives, and Claude Code never ends one on its own. One with a task still
// running keeps its process, since the task would end with it. Quiet is counted from anything Claude Code says, so that
// a task that just ended has time to start its turn.
setInterval(() => {
  for (const s of sessions.values()) if (!s.closing && !s.moving && !s.working && !s.tasks.size && Date.now() - s.heard > IDLE_CLOSE) close(s);
}, 10_000);

// --- the socket ----------------------------------------------------------------------------------------------------------

const row = (s: Session) => ({ id: s.id, cwd: s.o.cwd, working: s.working, since: s.since, tasks: s.tasks.size,
  watchers: s.watchers.size });

function find(id: string): Session {
  const s = sessions.get(id);
  if (!s) throw Object.assign(new Error("No such session in the host"), { statusCode: 404 });
  return s;
}

const app = Fastify();
await app.register(websocket);

app.get("/version", async () => ({ version: VERSION, pid: process.pid }));
app.get("/sessions", async () => [...sessions.values()].map(row));

app.post<{ Body: StartOptions }>("/sessions", async (req) => {
  const o = req.body;
  const before = o.id ? sessions.get(o.id) : undefined;
  // One closing, as when desk moves it to the newest host, is started again once its process has exited.
  if (before?.closing) await Promise.race([before.ended, new Promise((r) => setTimeout(r, 15_000))]);
  if (o.id && sessions.has(o.id)) throw Object.assign(new Error("The host already holds this session"), { statusCode: 409 });
  if (!o.cwd || !existsSync(o.cwd)) throw Object.assign(new Error(`No folder ${o.cwd}`), { statusCode: 400 });
  return row(start(o));
});

// Priority "now" is Claude Code's send now (Ctrl+Enter in its terminal). The priority alone waits for a running command
// or subagent to finish, so it goes to the background, as Ctrl+B does, and the turn reads the message on.
app.post<{ Params: { id: string }; Body: { content: Content; uuid?: string; priority?: "now" | "next" | "later"; compact?: boolean } }>("/sessions/:id/send", async (req) => {
  const s = find(req.params.id), now = req.body.priority === "now" && s.working;
  if (now) s.cut = true;
  queue(s, userMessage(req.body.content, req.body.uuid, req.body.priority), req.body.compact);
  s.wake?.();
  if (now) await s.q.backgroundTasks().catch(() => {}); // it throws when background tasks are turned off: then it waits
  return row(s);
});

// Take back a message Claude has not read yet, as ↑ does to the queue in its terminal: from the inbox, or from Claude
// Code's own queue, where it waits for the turn's next step. False once Claude has read it.
app.post<{ Params: { id: string }; Body: { uuid: string } }>("/sessions/:id/withdraw", async (req) => {
  const s = find(req.params.id);
  for (const waiting of [s.inbox, s.held]) {
    const at = waiting.findIndex((m) => m.uuid === req.body.uuid);
    if (at < 0) continue;
    waiting.splice(at, 1);
    return { withdrawn: true };
  }
  // The SDK's Query has it (the control request cancel_async_message, which sdk.d.ts documents) but types it not.
  const q = s.q as Query & { cancelAsyncMessage(uuid: string): Promise<boolean> };
  return { withdrawn: Boolean(await q.cancelAsyncMessage(req.body.uuid)) };
});

app.post<{ Params: { id: string } }>("/sessions/:id/interrupt", async (req) => {
  const s = find(req.params.id);
  s.inbox.length = 0; // Esc in the terminal drops what waits too
  s.held.length = 0;
  s.failed = null;
  s.compact = null;
  s.compacting = false;
  s.cut = false;
  await s.q.interrupt();
  return row(s);
});

// Claude Code loads a project's instructions only from the folder its process starts in, so a move ends the process
// once its turn ends, and the next message resumes the same conversation in the new folder. A task running in the
// background would end with the process.
app.post<{ Params: { id: string }; Body: { cwd: string } }>("/sessions/:id/move", async (req) => {
  const s = find(req.params.id), cwd = req.body.cwd;
  if (!cwd || !existsSync(cwd)) throw Object.assign(new Error(`No folder ${cwd}`), { statusCode: 400 });
  if (s.tasks.size) throw Object.assign(new Error(`Still running: ${tasksOf(s).map((t) => t.description).join("; ")}.`), { statusCode: 409 });
  s.moving = cwd;
  if (!s.working) close(s);
  return row(s);
});

// A session cannot run /compact itself: Claude Code reads it as a message, between turns. So the session asks during a
// turn, /compact goes in as that turn ends, and the note once the compaction has, which carries the session on, saying
// why when it failed. The note waits for that end: read during the compaction, the host would say the turn ended with
// the note still to answer.
app.post<{ Params: { id: string }; Body: { focus: string; note: string; failed?: string } }>("/sessions/:id/compact", async (req) => {
  const s = find(req.params.id);
  s.compact = `/compact ${req.body.focus}`;
  s.held = [userMessage(req.body.note)];
  s.failed = req.body.failed ?? null;
  return row(s);
});

// Answered once its process has exited, so that it can start again at once on another host, as when desk moves it to
// the newest (hosted.ts).
app.post<{ Params: { id: string } }>("/sessions/:id/close", async (req) => {
  const s = find(req.params.id);
  close(s);
  await Promise.race([s.ended, new Promise((r) => setTimeout(r, 15_000))]);
  return {};
});

// The model and effort for the session's next request, the turn running now included, as /model and /effort do. An
// effort is also saved for the model in the user's settings.json, as /effort saves it, so that Claude Code gives it to
// the next session on that model; max is for this session alone, and a Claude Code too old to save leaves it so.
app.post<{ Params: { id: string }; Body: { model?: string; effort?: StartOptions["effort"] } }>("/sessions/:id/settings", async (req) => {
  const s = find(req.params.id), { model, effort } = req.body;
  if (model) await s.q.setModel(model);
  if (effort) {
    await s.q.applyFlagSettings({ effortLevel: effort });
    if (effort !== "max") await s.q.updateSettings("userSettings", { effortLevel: effort }).catch((e: Error) => console.error(`desk host: ${s.id} did not save its effort: ${e.message}`));
  }
  send(s, { type: "runs" });
  return row(s);
});

// The model and effort Claude Code sends with its next request; effort null when it sends none. The SDK's Query has the
// call but types it not.
app.get<{ Params: { id: string } }>("/sessions/:id/runs", async (req) => {
  const q = find(req.params.id).q as Query & { getSettings(): Promise<{ applied: { model: string; effort: string | null } }> };
  return { runs: (await q.getSettings()).applied };
});

app.get<{ Params: { id: string } }>("/sessions/:id/commands", async (req) => {
  const s = find(req.params.id);
  return await s.q.supportedCommands();
});

// How full the session's context is, as /context counts it.
app.get<{ Params: { id: string } }>("/sessions/:id/context", async (req) => {
  const s = find(req.params.id);
  const { totalTokens, maxTokens, rawMaxTokens, percentage, categories, autoCompactThreshold, isAutoCompactEnabled, model } =
    await s.q.getContextUsage();
  const parts = categories.filter((c) => c.kind === "used" && c.tokens > 0).map(({ name, tokens }) => ({ name, tokens }))
    .sort((a, b) => b.tokens - a.tokens);
  const buffer = categories.filter((c) => c.kind === "buffer").reduce((n, c) => n + c.tokens, 0);
  const compactsAt = isAutoCompactEnabled ? autoCompactThreshold : undefined;
  return { tokens: totalTokens, max: maxTokens, percent: percentage, parts, buffer, window: s.windows[model] ?? rawMaxTokens, compactsAt };
});

app.get<{ Params: { id: string } }>("/sessions/:id/events", { websocket: true }, (ws, req) => {
  const s = sessions.get(req.params.id);
  if (!s) {
    ws.send(JSON.stringify({ type: "closed", error: "" }));
    ws.close();
    return;
  }
  s.watchers.add(ws);
  ws.send(JSON.stringify({ type: "hello", working: s.working, since: s.since, partial: [...s.partial.values()], tasks: tasksOf(s), status: s.status }));
  ws.on("close", () => s.watchers.delete(ws));
});

// desk asks a host of older code to quit once it lists no session (hosted.ts). It refuses while one still works or runs
// something in the background, whose process would end with it.
app.post("/quit", async (_req, reply) => {
  if ([...sessions.values()].some((s) => s.working || s.tasks.size)) return reply.code(409).send({ detail: "A session is working" });
  setTimeout(stop, 50);
  return {};
});

function stop() {
  stopping = true;
  for (const s of sessions.values()) close(s);
  setTimeout(() => process.exit(0), 1500);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

if (existsSync(SOCKET)) unlinkSync(SOCKET); // a host that died left it behind; hosted.ts checks no host answers first
await app.listen({ path: SOCKET });
console.log(`desk host ${VERSION} on ${SOCKET}`);
reach();
