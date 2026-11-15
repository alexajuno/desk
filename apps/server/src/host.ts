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
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { query, type HookInput, type HookJSONOutput, type PermissionResult, type Query, type SDKMessage, type SDKResultMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import { WebSocket } from "ws";
import { guard } from "./guard.ts";

const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] ?? "" : "");
const SOCKET = option("--socket");
if (!SOCKET) throw new Error("usage: node host.ts --socket <path> [--desk <desk's address>]");
const DESK = option("--desk"); // desk, which the host tells what each session does: http://127.0.0.1:<port>
// desk compares this with its own copy of the files, and starts a host of the new code beside this one when they differ;
// this one then drains, taking no new session, and desk asks it to quit once it holds none (hosted.ts, whose CODE lists
// the same files).
const VERSION = ["./host.ts", "./guard.ts"].reduce((h, f) => h.update(readFileSync(fileURLToPath(new URL(f, import.meta.url)))), createHash("sha1"))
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

interface Block {
  msg: string;
  index: number;
  kind: string; // text, thinking or tool_use
  text: string;
  name?: string; // a tool's
}

// Something Claude Code runs beside the conversation, as its task_* events tell: a subagent (local_agent), a background
// command (local_bash), a watch or a workflow.
interface Task {
  id: string;
  tool?: string; // the tool call that started it, whose step the conversation shows
  kind: string;
  description: string;
  agent?: string; // a subagent's type
  background: boolean; // false for a subagent the turn waits on
  since: number;
  doing?: string; // its latest step, as "Running Count entries"
  steps?: number; // a subagent's tool calls so far
}

// A limit's window is the plan's limit that was hit, rate_limit_info's rateLimitType, such as "five_hour".
type Status = { kind: "retry"; error: string; attempt: number; of: number; until: number } | { kind: "compacting" } | { kind: "limit"; window?: string; resets?: number }
  | { kind: "memory"; why: string };

interface Session {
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
  asked: boolean; // the turn running now answers such a message, not a thread's or a background task's (listBehind)
  replied: number | null; // when its last turn ended with its reply
  finished: number | null; // when its last turn ended, however: its reply, Stop, an error, or its process going
  spent: Spent | null; // what it has spent so far, from its last turn's result (spentOf)
  asks: Map<string, Ask>;
  tasks: Map<string, Task>; // what runs now, by task id
  status: Status | null;
  partial: Map<string, Block>; // the blocks streaming now, by message and index
  watchers: Set<WebSocket>;
  closed: boolean;
  ended: Promise<void>; // once its process has exited
  streaming: string; // the id of the reply streaming now, which its blocks' events leave out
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
const tasksOf = (s: Session) => [...s.tasks.values()];

function setStatus(s: Session, status: Status | null) {
  if (!status && !s.status) return;
  s.status = status;
  send(s, { type: "status", status });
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
        s.asked = true;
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

// What keeps a chat's list of steps true, which words in its prompt alone did not: on 5 Nov the list moved on 8 of the
// user's 15 turns in 5 chats, and the 7 misses were questions or talk before any work ("given a question of mine, i need
// it to show what were steps it took", the user, 5 Nov). So as a turn on the user's message ends, the host asks desk (listed.ts), and
// a list behind holds the turn's end once: Claude Code's second stop comes with stop_hook_active, and passes. Its answer
// costs a model call or two on that turn. It ends on a line of words because a chat told to end with none repeats its
// reply, as Claude Code asks it for something visible (tried on 5 Nov). When desk doesn't answer, the turn just ends.
const LIST_BEHIND = "desk: the user wrote, and your issue's list of steps did not change on this turn. What they asked or raised is a step, what you did for it under it, its answer on its note. Send the list whole now, with plan_steps alone, which leaves the issue's state as it is, then end with one short line saying what you added: your reply above stands, so say none of it again. If this turn adds nothing to the list, such as their thanks, send nothing and end with just: List unchanged.";

async function listBehind(s: Session, input: HookInput): Promise<HookJSONOutput> {
  if (!DESK || !s.asked || input.hook_event_name !== "Stop" || input.stop_hook_active) return {};
  try {
    const answer = await fetch(`${DESK}/api/sessions/${s.id}/behind?since=${s.prompted}`, { signal: AbortSignal.timeout(2000) });
    const { behind } = (await answer.json()) as { behind?: boolean };
    return behind ? { decision: "block", reason: LIST_BEHIND } : {};
  } catch {
    return {};
  }
}

function start(o: StartOptions): Session {
  const id = o.id ?? randomUUID();
  const s: Session = { id, cwd: o.cwd, title: o.title ?? "", q: null as unknown as Query, inbox: [], wake: null, compacting: false, working: false, since: Date.now(),
    prompted: null, asked: false, replied: null, finished: null, spent: null, asks: new Map(), tasks: new Map(), status: null, partial: new Map(), watchers: new Set(), closed: false, ended: Promise.resolve(), streaming: "" };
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
        Stop: [{ hooks: [(input) => listBehind(s, input)] }],
        PreToolUse: [{ matcher: "Bash|Edit|Write|NotebookEdit", hooks: [async (input) => guard(input, DESK)] }],
      },
      pathToClaudeCodeExecutable: existsSync(POOL_RUN) ? POOL_RUN : CLAUDE,
      // DESK_SESSION: the session's own id, by which its agent labels its chat (the desk skill, "Labels").
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "desk", BASH_MAX_TIMEOUT_MS: LONGEST_COMMAND, POOL_CMD: CLAUDE, POOL_URL: POOL,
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

// What Claude Code runs beside the conversation, kept from its task events (tried on 19 Oct: a background command and
// a background subagent each sent task_started, background_tasks_changed, then task_updated and task_notification as
// they ended; the subagent sent task_progress at each of its tool calls). Housekeeping tasks Claude Code marks ambient
// stay out, and so do those a subagent started (parent_task_id, or owned_by_subagent for its commands): the panel
// shows what the conversation started. A foreground command that runs past a few seconds is a task too, which stays
// out until it moves to the background: the turn's step shows it.
function track(s: Session, e: Record<string, any>) {
  const before = JSON.stringify(tasksOf(s));
  if (e.subtype === "task_started" && !e.ambient && !e.parent_task_id && !e.owned_by_subagent && (e.is_backgrounded || e.task_type !== "local_bash")) {
    s.tasks.set(e.task_id, { id: e.task_id, tool: e.tool_use_id, kind: e.task_type ?? "", description: e.description, agent: e.subagent_type,
      background: Boolean(e.is_backgrounded), since: Date.now() });
  } else if (e.subtype === "task_progress") {
    const t = s.tasks.get(e.task_id);
    if (t) Object.assign(t, { doing: e.description, steps: e.usage?.tool_uses });
  } else if (e.subtype === "task_updated") {
    const t = s.tasks.get(e.task_id);
    if (["completed", "failed", "killed"].includes(e.patch?.status)) s.tasks.delete(e.task_id);
    else if (t && e.patch?.is_backgrounded !== undefined) t.background = e.patch.is_backgrounded;
  } else if (e.subtype === "task_notification") s.tasks.delete(e.task_id);
  else if (e.subtype === "background_tasks_changed") {
    // Every background task there is now: one the turn waited on and that moved to the background is in it too.
    const now = new Map((e.tasks as Record<string, any>[]).filter((t) => !t.ambient && !t.parent_task_id && !t.owned_by_subagent).map((t) => [t.task_id, t]));
    for (const t of s.tasks.values()) if (t.background && !now.has(t.id)) s.tasks.delete(t.id);
    for (const [id, t] of now) {
      const known = s.tasks.get(id);
      if (known) known.background = true;
      else s.tasks.set(id, { id, kind: t.task_type, description: t.description, agent: t.subagent_type, background: true, since: Date.now() });
    }
  } else return;
  if (JSON.stringify(tasksOf(s)) !== before) send(s, { type: "tasks", tasks: tasksOf(s) });
}

function take(s: Session, m: SDKMessage) {
  // A turn Claude starts on its own, such as when a task it left running in the background finishes, works too.
  if ((m.type === "stream_event" || m.type === "assistant") && !m.parent_tool_use_id) {
    setWorking(s, true);
    if (s.status?.kind !== "compacting") setStatus(s, null); // the reply came: no longer retrying or held by a limit
  }
  if (m.type === "system") {
    const e = m as Record<string, any>;
    // A plan's limit comes as a rejected rate_limit_event, then a retry that waits until it resets, maybe for hours:
    // the limit says more than the retry's countdown, so the retry leaves it. One with no event before it and a wait
    // of a minute or more is a limit too, which the line names without its window.
    if (e.subtype === "api_retry" && e.error === "rate_limit" && s.status?.kind === "limit") return;
    if (e.subtype === "api_retry" && e.error === "rate_limit" && e.retry_delay_ms >= 60_000)
      setStatus(s, { kind: "limit", resets: Math.round((Date.now() + e.retry_delay_ms) / 1000) });
    else if (e.subtype === "api_retry") setStatus(s, { kind: "retry", error: e.error, attempt: e.attempt, of: e.max_retries, until: Date.now() + e.retry_delay_ms });
    else if (e.subtype === "status") {
      if (e.status === "compacting") setStatus(s, { kind: "compacting" });
      else if (s.status?.kind === "compacting") setStatus(s, null);
    }
    else track(s, e);
    return;
  }
  if (m.type === "rate_limit_event") {
    const info = m.rate_limit_info;
    if (info.status === "rejected") setStatus(s, { kind: "limit", window: info.rateLimitType, resets: info.resetsAt });
  }
  if (m.type === "stream_event") {
    if (m.parent_tool_use_id) return; // a subagent's: the panel shows only its Agent step
    const e = m.event as { type: string; index?: number; message?: { id: string }; content_block?: { type: string; name?: string }; delta?: Record<string, string> };
    if (e.type === "message_start") s.streaming = e.message!.id;
    else if (e.type === "content_block_start") {
      const b: Block = { msg: s.streaming, index: e.index!, kind: e.content_block!.type, text: "", name: e.content_block!.name };
      s.partial.set(`${b.msg}:${b.index}`, b);
      send(s, { type: "stream", msg: b.msg, index: b.index, kind: b.kind, name: b.name, text: "" });
    } else if (e.type === "content_block_delta") {
      const b = s.partial.get(`${s.streaming}:${e.index}`);
      const piece = e.delta?.text ?? e.delta?.thinking ?? e.delta?.partial_json ?? "";
      if (!b || !piece) return;
      b.text += piece;
      send(s, { type: "stream", msg: b.msg, index: b.index, kind: b.kind, name: b.name, text: piece });
    }
    return;
  }
  if ((m.type === "assistant" || m.type === "user") && !m.parent_tool_use_id) {
    if (m.type === "assistant") {
      // Claude Code records each block of a reply as one message, in order: this block is done streaming, and so are
      // the reply's blocks before it.
      const kind = (m.message.content as { type: string }[])[0]?.type;
      const done = [...s.partial.values()].find((b) => b.msg === m.message.id && b.kind === kind);
      if (done) for (const [key, b] of s.partial) if (b.msg === done.msg && b.index <= done.index) s.partial.delete(key);
    }
    send(s, { type: "message", entry: m });
  } else if (m.type === "result") {
    s.finished = Date.now();
    s.asked = false;
    if (m.subtype === "success") s.replied = s.finished;
    s.spent = spentOf(m) ?? s.spent;
    tell(s);
    s.partial.clear();
    setStatus(s, null);
    // A subagent the turn waited on ends with it; one the user stopped may send no event of its own to say so.
    const was = s.tasks.size;
    for (const t of s.tasks.values()) if (!t.background) s.tasks.delete(t.id);
    if (s.tasks.size !== was) send(s, { type: "tasks", tasks: tasksOf(s) });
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
