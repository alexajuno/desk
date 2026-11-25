// desk's session host: it holds the Claude Code sessions desk's panel talks to, each one Claude Code run through the
// Agent SDK (one `claude` process per session, fed messages as they come and read as data), so that desk can draw a
// session as a chat. It runs on its own, apart from desk's server: desk restarts on every landing, and a turn running inside
// it would be cut off. desk starts it (hosted.ts) in a systemd scope of its own, which desk.service's restart leaves alone,
// and talks to it over a unix socket. Run: node apps/server/src/host.ts --socket <path>.
//
// The session's transcript (~/.claude/projects/<folder>/<id>.jsonl) stays the record, written by Claude Code as always:
// desk reads the finished messages there. What only the host knows it sends over each session's event stream: the words
// as they stream, whether a turn runs, and the questions waiting on the user.
//
//     {"type": "hello", "working": true, "since": <ms>, "partial": [<block>, ...], "asks": [...], "tasks": [...], "status": …}
//                                                                                             first, on connect
//     {"type": "stream", "msg": "msg_…", "index": 0, "kind": "text", "text": "…"}            a piece of a block
//     {"type": "message", "entry": <the SDK's assistant or user message>}                    a block done
//     {"type": "working", "working": false, "since": <ms>}                                    a turn began or ended
//     {"type": "asks", "asks": [<ask>, ...]}                                                  the questions changed
//     {"type": "tasks", "tasks": [<task>, ...]}                                               what runs now changed
//     {"type": "status", "status": <status> | null}                                           a retry, a compaction, a limit
//     {"type": "closed", "error": "…"}                                                        the process ended
//
// An <ask> is {id, tool, input}: a tool call Claude Code wants the user's yes to, or AskUserQuestion's questions.
// A <task> is something Claude Code runs beside the conversation: a subagent, a background command, a watch (Task).
// A <status> is what holds the turn up, which the panel's working line says: {kind: "retry" | "compacting" | "limit" |
// "memory", …}.
//
// Each session's process starts through pool's bin/pool-run (~/projects/pool), which waits for the pool to lease it room
// on the machine by the labels desk gives it (hosted.ts, leaseOf), then runs Claude Code in a memory-capped systemd scope of
// its kind's slice, and with no pool runs at most a few at once: since 12 Nov, when about 46 sessions started within
// twelve minutes and froze the laptop. While its lease waits in line, the session's working line says why ("memory");
// while the pool's brake is on (memory pressure, or a line waiting on memory), the host closes an idle session every
// BRAKE_EVERY, in the pool's order.
//
// desk itself hears what each session does from the host, which keeps a WebSocket open to desk's /api/host (turns.ts
// there says what goes over it): whether its process runs, whether a turn runs, the questions waiting, when the user
// last wrote to it and it last replied, and what it has spent so far.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { query, type HookJSONOutput, type PermissionResult, type Query, type SDKMessage, type SDKResultMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import { WebSocket } from "ws";
import { guard } from "./guard.ts";
import * as streamed from "./streamed.ts";
import { tasksOf, type Status, type Streamed } from "./streamed.ts";

const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] ?? "" : "");
const SOCKET = option("--socket");
if (!SOCKET) throw new Error("usage: node host.ts --socket <path> [--desk <desk's address>]");
const DESK = option("--desk"); // desk, which the host tells what each session does: http://127.0.0.1:<port>
// desk compares this with its own copy of the files, and starts a host of the new code beside this one when they differ;
// this one then drains, taking no new session, and desk asks it to quit once it holds none (hosted.ts, whose CODE lists
// the same files).
const VERSION = ["./host.ts", "./guard.ts", "./streamed.ts"].reduce((h, f) => h.update(readFileSync(fileURLToPath(new URL(f, import.meta.url)))), createHash("sha1"))
  .digest("hex").slice(0, 12);
// The user's own Claude Code, the one their terminal runs, rather than the copy the SDK's package carries.
const CLAUDE = execFileSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).trim();
// ms an idle session keeps its process, shown in a tab or not; its next message resumes it, in about 3 s and with the
// prompt cache kept (measured 31 Oct: each process holds 250 MB or more, and one reply in five comes after 5 minutes).
const IDLE_CLOSE = 5 * 60_000;
// pool's wrapper and daemon (above). Without the wrapper, as on a machine with no pool checked out, sessions start as before.
const POOL_RUN = process.env.DESK_POOL_RUN ?? `${process.env.HOME}/projects/pool/bin/pool-run`;
const POOL = process.env.POOL_URL ?? "http://127.0.0.1:7790";
const BRAKE_EVERY = 15_000;
// The longest Claude may ask a background command to run: a day. Claude Code counts an SDK session as unattended and
// stops its background commands after 30 minutes, or the timeout Claude asks for up to 2 hours, unless this raises the
// ceiling; it leaves the 30-minute default and the foreground timeouts as they are
// (https://code.claude.com/docs/en/tools-reference#time-limit-for-background-commands).
const LONGEST_COMMAND = String(24 * 3600_000);

interface Ask {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  answer: (result: PermissionResult) => void;
}

interface Session extends Streamed {
  id: string;
  cwd: string;
  title: string;
  q: Query;
  inbox: SDKUserMessage[]; // messages not yet read by Claude Code
  wake: (() => void) | null;
  compacting: boolean; // a /compact runs, and the inbox keeps the next message until it ends
  working: boolean;
  since: number; // when it last started or finished a turn
  prompted: number | null; // when the user last wrote to it, or desk for them, in ms
  list: string; // its task list's id, which Claude Code names its folder by (tasksChanged)
  replied: number | null; // when its last turn ended with its reply
  finished: number | null; // when its last turn ended, however: its reply, Stop, an error, or its process going
  spent: Spent | null; // what it has spent so far, from its last turn's result (spentOf)
  asks: Map<string, Ask>;
  watchers: Set<WebSocket>;
  closed: boolean;
  ended: Promise<void>; // once its process has exited
}

const sessions = new Map<string, Session>();

export interface StartOptions {
  id?: string;
  resume?: boolean;
  cwd: string;
  title?: string;
  append?: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  permissionMode?: "default" | "acceptEdits" | "bypassPermissions" | "plan" | "auto" | "dontAsk";
  disallowedTools?: string[];
  additionalDirectories?: string[];
  agent?: string; // one of the user's agents (~/.claude/agents), as `claude --agent` runs it: its prompt, tools and model
  settings?: Record<string, unknown>;
  message?: Content;
  // The labels the pool leases its room by (bin/pool-run, hosted.ts leaseOf); the host adds chat, the session's id.
  lease?: Record<string, string>;
  // On a test desk, the id the session runs as in Claude Code (transcript.ts, forkOf), resumed, or with fork, forked
  // from the session's own transcript, which stays as it was.
  as?: string;
  fork?: boolean;
}

type Content = string | Record<string, unknown>[];

function send(s: Session, event: Record<string, unknown>) {
  const text = JSON.stringify(event);
  for (const ws of s.watchers) ws.send(text);
}

const asksOf = (s: Session) => [...s.asks.values()].map(({ id, tool, input }) => ({ id, tool, input }));
const setStatus = (s: Session, status: Status | null) => streamed.setStatus(s, status, (event) => send(s, event));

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
// it in, as Enter does in its terminal. A /compact's next waits here until the compaction ends: read during it, it
// waited in Claude Code's own queue, where the compaction's end looked like the turn's with nothing to follow (take),
// and its issue went to In review while the chat worked on (30 Oct, "A long chat tries to compact again on every
// message after I cancel it").
async function* inbox(s: Session): AsyncGenerator<SDKUserMessage> {
  while (!s.closed) {
    const next = s.compacting ? undefined : s.inbox.shift();
    if (next) {
      const content = next.message.content as Content;
      if (said(content)) {
        s.prompted = Date.now();
        tell(s);
      }
      s.compacting = /^\/compact(\s|$)/.test(textOf(content));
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

// The session's task list, which Claude Code keeps itself, a JSON file a task in a folder named by the list's id
// (CLAUDE_CODE_TASK_LIST_ID, which the host sets): the host sends it whole to desk as each TaskCreate or TaskUpdate
// changes it, and the issue the session's chat works takes it as its steps (api.ts, /api/sessions/:id/tasks).
const TASKS = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "tasks");

async function tasksChanged(s: Session): Promise<HookJSONOutput> {
  if (!DESK) return {};
  try {
    const dir = join(TASKS, s.list);
    const tasks = readdirSync(dir).filter((f) => /^[^.].*\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as { id: string; subject: string; activeForm?: string; status: string })
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map(({ subject, activeForm, status }) => ({ subject, activeForm, status }));
    await fetch(`${DESK}/api/sessions/${s.id}/tasks`, { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ tasks }), signal: AbortSignal.timeout(2000) });
  } catch (e) {
    console.error(`desk host: ${s.id}: tasks: ${(e as Error).message}`);
  }
  return {};
}

function start(o: StartOptions): Session {
  const id = o.id ?? randomUUID();
  // A resumed or forked session runs as o.as, and keeps that session's list.
  const s: Session = { id, cwd: o.cwd, title: o.title ?? "", q: null as unknown as Query, inbox: [], wake: null, compacting: false, working: false, since: Date.now(),
    prompted: null, list: o.as ?? id, replied: null, finished: null, spent: null, asks: new Map(), watchers: new Set(), closed: false, ended: Promise.resolve(), ...streamed.nothing() };
  // The first message waits in the inbox before the SDK first reads it, which it does as query() starts.
  if (o.message) s.inbox.push(userMessage(o.message));
  s.q = query({
    prompt: inbox(s),
    options: {
      cwd: o.cwd,
      ...(o.as ? (o.fork ? { resume: id, forkSession: true, sessionId: o.as } : o.resume ? { resume: o.as } : { sessionId: o.as })
        : o.resume ? { resume: id } : { sessionId: id }),
      ...(o.title && !o.resume && !o.fork ? { title: o.title } : {}),
      systemPrompt: { type: "preset", preset: "claude_code", ...(o.append ? { append: o.append } : {}) },
      tools: { type: "preset", preset: "claude_code" },
      ...(o.model ? { model: o.model } : {}),
      ...(o.effort ? { effort: o.effort } : {}),
      ...(o.permissionMode ? { permissionMode: o.permissionMode } : {}),
      ...(o.disallowedTools?.length ? { disallowedTools: o.disallowedTools } : {}),
      ...(o.additionalDirectories?.length ? { additionalDirectories: o.additionalDirectories } : {}),
      ...(o.agent ? { agent: o.agent } : {}),
      ...(o.settings ? { settings: o.settings } : {}),
      includePartialMessages: true,
      hooks: {
        PostToolUse: [{ matcher: "TaskCreate|TaskUpdate", hooks: [async () => tasksChanged(s)] }],
        PreToolUse: [{ matcher: "Bash|Edit|Write|NotebookEdit", hooks: [async (input) => guard(input, DESK)] }],
      },
      pathToClaudeCodeExecutable: existsSync(POOL_RUN) ? POOL_RUN : CLAUDE,
      // DESK_SESSION: the session's own id, by which its agent labels its chat (the desk skill, "Labels").
      // Claude Code gives Claude 5 models its task tools only when asked (CLAUDE_CODE_ENABLE_TODO_TOOLS); desk draws their
      // list as the issue's steps.
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "desk", BASH_MAX_TIMEOUT_MS: LONGEST_COMMAND, POOL_CMD: CLAUDE, POOL_URL: POOL,
        CLAUDE_CODE_ENABLE_TODO_TOOLS: "1", CLAUDE_CODE_TASK_LIST_ID: s.list,
        POOL_LABELS: JSON.stringify({ kind: "session", ...o.lease, chat: id }), DESK_SESSION: id },
      // A tool call Claude Code wants a yes for, and every AskUserQuestion, waits here for the user's answer in the panel.
      canUseTool: (tool, input, { signal, toolUseID }) => new Promise<PermissionResult>((resolve) => {
        const askId = toolUseID ?? randomUUID();
        const done = (result: PermissionResult) => {
          if (!s.asks.delete(askId)) return;
          send(s, { type: "asks", asks: asksOf(s) });
          tell(s);
          resolve(result);
        };
        s.asks.set(askId, { id: askId, tool, input, answer: done });
        send(s, { type: "asks", asks: asksOf(s) });
        tell(s);
        signal.addEventListener("abort", () => done({ behavior: "deny", message: "The user stopped the turn." }));
      }),
    },
  });
  sessions.set(id, s);
  s.ended = read(s);
  tell(s);
  return s;
}

// Read what Claude Code says until its process ends.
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
    for (const ask of s.asks.values()) ask.answer({ behavior: "deny", message: "The session ended." });
    if (sessions.get(s.id) === s) sessions.delete(s.id);
    if (s.working) s.finished = Date.now(); // cut short
    tell(s);
    send(s, { type: "closed", error });
    for (const ws of s.watchers) ws.close();
  }
}

function take(s: Session, m: SDKMessage) {
  // A turn Claude starts on its own, such as when a task it left running in the background finishes, works too.
  if ((m.type === "stream_event" || m.type === "assistant") && !m.parent_tool_use_id) setWorking(s, true);
  streamed.take(s, m, (event) => send(s, event));
  if ((m.type === "assistant" || m.type === "user") && !m.parent_tool_use_id) send(s, { type: "message", entry: m });
  else if (m.type === "result") {
    s.finished = Date.now();
    if (m.subtype === "success") s.replied = s.finished;
    s.spent = spentOf(m) ?? s.spent;
    tell(s);
    if (s.compacting) {
      s.compacting = false;
      s.wake?.(); // the message it kept, which keeps the session working
    }
    if (!s.inbox.length) setWorking(s, false);
  }
}

// --- telling desk ------------------------------------------------------------------------------------------------------
// Each session's state goes to desk the moment it changes, several changes at once as one. While desk is away, as it
// restarts on every landing, the host tries again each second, and says every session anew once it is back: one that
// ended meanwhile is left out, which tells desk so.

let desk: WebSocket | null = null; // open
const changed = new Set<Session>();

const stateOf = (s: Session) => ({ id: s.id, open: !s.closed, working: s.working && !s.closed, asks: s.closed ? 0 : s.asks.size, prompted: s.prompted, replied: s.replied,
  ended: s.finished, cost: s.spent?.cost ?? null, tokens: s.spent?.tokens ?? null });

// What the session has spent so far, as Claude Code counts it on each turn's result: its dollars, and the tokens its
// model calls read, fresh or from the cache, subagents' and compactions' included. Both are running totals, which a
// resumed session carries on from the total its transcript saved as its last process ended, so desk takes a turn's own
// as the difference (wakes.ts). A crash's result, zeroed, says nothing. Probed on 3 Nov with Claude Code's SDK 0.3.301:
// three turns of one process gave 0.00011, 0.00109 and 0.00115 dollars; a resume's first, 0.00013 then 0.00025.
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

// Close a session's process; its transcript stays, and its next message resumes it.
function close(s: Session) {
  s.closed = true;
  s.wake?.();
  try {
    s.q.close();
  } catch {
    // already ended
  }
}

setInterval(() => {
  // One with a task still running keeps its process, which the task would end with.
  for (const s of sessions.values()) if (!s.working && !s.asks.size && !s.tasks.size && Date.now() - s.since > IDLE_CLOSE) close(s);
}, 60_000);

// The pool's line and brake: each session whose lease waits says why in its working line, and while the brake is on one
// idle session closes each BRAKE_EVERY, as IDLE_CLOSE would close it later: the first in the pool's order (GET /leases,
// evict: over its cost and low priority first, the user's own chats last), else the longest idle of those the pool did
// not lease. Its next message resumes it. The pool finds a session's lease by its chat label (start, POOL_LABELS).
let braked = 0;
setInterval(async () => {
  const open = [...sessions.values()].filter((x) => !x.closed);
  if (!open.length) return;
  type Lease = { id: string; labels?: Record<string, string>; why?: string | null };
  let pool: { brake: string | null; evict?: string[]; running: Lease[]; line: Lease[] };
  try {
    const r = await fetch(`${POOL}/leases`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return;
    pool = (await r.json()) as typeof pool;
  } catch {
    return; // no pool: bin/pool-run keeps its fixed slots
  }
  for (const s of open) {
    const waits = pool.line.find((l) => l.labels?.chat === s.id);
    if (waits) setStatus(s, { kind: "memory", why: waits.why ?? "in line" });
    else if (s.status?.kind === "memory") setStatus(s, null);
  }
  if (!pool.brake || Date.now() - braked < BRAKE_EVERY) return;
  const idle = open.filter((x) => !x.working && !x.asks.size && !x.tasks.size);
  const chatOf = new Map(pool.running.map((l) => [l.id, l.labels?.chat]));
  const leased = new Set(pool.running.map((l) => l.labels?.chat));
  const victim = (pool.evict ?? []).map((id) => idle.find((x) => x.id === chatOf.get(id))).find(Boolean)
    ?? idle.filter((x) => !leased.has(x.id)).sort((a, b) => a.since - b.since)[0];
  if (!victim) return;
  console.log(`desk host: closing ${victim.id}, idle since ${new Date(victim.since).toISOString()}: ${pool.brake}`);
  braked = Date.now();
  close(victim);
}, 5_000);

const row = (s: Session) => ({ id: s.id, cwd: s.cwd, title: s.title, working: s.working, since: s.since, asks: s.asks.size, tasks: s.tasks.size,
  watchers: s.watchers.size });

function find(id: string): Session {
  const s = sessions.get(id);
  if (!s || s.closed) throw Object.assign(new Error("No such session in the host"), { statusCode: 404 });
  return s;
}

const app = Fastify();
await app.register(websocket);

app.get("/version", async () => ({ version: VERSION, pid: process.pid }));
app.get("/sessions", async () => [...sessions.values()].filter((s) => !s.closed).map(row));

app.post<{ Body: StartOptions }>("/sessions", async (req) => {
  const o = req.body;
  const before = o.id ? sessions.get(o.id) : undefined;
  // One closing, as when desk moves a chat to another folder, is started again once its process has exited.
  if (before?.closed) await Promise.race([before.ended, new Promise((r) => setTimeout(r, 15_000))]);
  if (o.id && sessions.has(o.id)) throw Object.assign(new Error("The host already holds this session"), { statusCode: 409 });
  if (!o.cwd || !existsSync(o.cwd)) throw Object.assign(new Error(`No folder ${o.cwd}`), { statusCode: 400 });
  return row(start(o));
});

// Priority "now" is Claude Code's send now (Ctrl+Enter in its terminal). The priority alone waits for a running command
// or subagent to finish, so it goes to the background, as Ctrl+B does, and the turn reads the message on.
app.post<{ Params: { id: string }; Body: { content: Content; uuid?: string; priority?: "now" | "next" | "later" } }>("/sessions/:id/send", async (req) => {
  const s = find(req.params.id), now = req.body.priority === "now" && s.working;
  s.inbox.push(userMessage(req.body.content, req.body.uuid, req.body.priority));
  s.wake?.();
  if (now) await s.q.backgroundTasks().catch(() => {}); // it throws when background tasks are turned off: then it waits
  return row(s);
});

// Take back a message Claude has not read yet, as ↑ does to the queue in its terminal: from the inbox, or from Claude
// Code's own queue, where it waits for the turn's next step. False once Claude has read it.
app.post<{ Params: { id: string }; Body: { uuid: string } }>("/sessions/:id/withdraw", async (req) => {
  const s = find(req.params.id);
  const at = s.inbox.findIndex((m) => m.uuid === req.body.uuid);
  if (at >= 0) {
    s.inbox.splice(at, 1);
    return { withdrawn: true };
  }
  // The SDK's Query has it (the control request cancel_async_message, which sdk.d.ts documents) but types it not.
  const q = s.q as Query & { cancelAsyncMessage(uuid: string): Promise<boolean> };
  return { withdrawn: Boolean(await q.cancelAsyncMessage(req.body.uuid)) };
});

app.post<{ Params: { id: string } }>("/sessions/:id/interrupt", async (req) => {
  const s = find(req.params.id);
  s.inbox.length = 0; // Esc in the terminal drops what waits too
  s.compacting = false; // and the next message is read at once, whether or not a cut-short compaction says it ended
  await s.q.interrupt();
  return row(s);
});

app.post<{ Params: { id: string }; Body: { ask: string; result: PermissionResult } }>("/sessions/:id/answer", async (req) => {
  const s = find(req.params.id), ask = s.asks.get(req.body.ask);
  if (!ask) throw Object.assign(new Error("That question was already answered"), { statusCode: 409 });
  const r = req.body.result;
  ask.answer(r.behavior === "allow" ? { behavior: "allow", updatedInput: r.updatedInput ?? ask.input } : r);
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

// The model and effort for the session's next request, the turn running now included, as /model and /effort do.
app.post<{ Params: { id: string }; Body: { model?: string; effort?: StartOptions["effort"] } }>("/sessions/:id/settings", async (req) => {
  const s = find(req.params.id), { model, effort } = req.body;
  if (model) await s.q.setModel(model);
  if (effort) await s.q.applyFlagSettings({ effortLevel: effort });
  return row(s);
});

app.get<{ Params: { id: string } }>("/sessions/:id/commands", async (req) => {
  const s = find(req.params.id);
  return await s.q.supportedCommands();
});

// How full the session's context is, as /context counts it.
app.get<{ Params: { id: string } }>("/sessions/:id/context", async (req) => {
  const { totalTokens, maxTokens, percentage } = await find(req.params.id).q.getContextUsage();
  return { tokens: totalTokens, max: maxTokens, percent: percentage };
});

app.get<{ Params: { id: string } }>("/sessions/:id/events", { websocket: true }, (ws, req) => {
  const s = sessions.get(req.params.id);
  if (!s || s.closed) {
    ws.send(JSON.stringify({ type: "closed", error: "" }));
    ws.close();
    return;
  }
  s.watchers.add(ws);
  ws.send(JSON.stringify({ type: "hello", working: s.working, since: s.since, partial: [...s.partial.values()], asks: asksOf(s), tasks: tasksOf(s), status: s.status }));
  ws.on("close", () => s.watchers.delete(ws));
});

// desk asks a host of older code to quit once it lists no session (hosted.ts). It refuses while one still works, waits on
// the user or runs something in the background, whose process would end with it.
app.post("/quit", async (_req, reply) => {
  if ([...sessions.values()].some((s) => s.working || s.asks.size || s.tasks.size))
    return reply.code(409).send({ detail: "A session is working" });
  setTimeout(stop, 50);
  return {};
});

function stop() {
  for (const s of sessions.values()) close(s);
  setTimeout(() => process.exit(0), 1500);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

if (existsSync(SOCKET)) unlinkSync(SOCKET); // a host that died left it behind; hosted.ts checks no host answers first
await app.listen({ path: SOCKET });
console.log(`desk host ${VERSION} on ${SOCKET}`);
reach();
