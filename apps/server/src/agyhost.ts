// desk's Antigravity (`agy`) session host: holds `agy --input-format stream-json --output-format stream-json`
// subprocesses so desk's chats can run on agy's quota with full streaming, tool steps, resume, model switching, and
// desk restarts leaving active turns running. Speaks the exact same unix-socket HTTP+WS protocol as host.ts and reports
// state to desk's /api/host WebSocket (turns.ts).
//
// Transcripts are written in Claude Code's JSONL shape inside <dataDir>/agy/projects/<encoded-cwd>/<sessionId>.jsonl so
// desk's transcript.ts, sessions.ts, sessiontext.ts, and live.ts read and search agy chats without polluting
// ~/.claude/projects/.
//
// Run: node apps/server/src/agyhost.ts --socket <path> --data <dataDir> [--desk <desk's address>]
import { createHash, randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import { WebSocket } from "ws";
import { encodeProjectDir, fetchModels, knownModels, mapToolCall, resolveCliModel, splitCliModel } from "./agy.ts";

const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] ?? "" : "");
const SOCKET = option("--socket");
const DATA_DIR = option("--data");
const DESK = option("--desk");
if (!SOCKET || !DATA_DIR) throw new Error("usage: node agyhost.ts --socket <path> --data <dataDir> [--desk <desk's address>]");

const EXT = extname(fileURLToPath(import.meta.url));
const VERSION = ["./agyhost", "./agy"].reduce((h, f) => h.update(readFileSync(fileURLToPath(new URL(f + EXT, import.meta.url)))), createHash("sha1"))
  .digest("hex").slice(0, 12);
const AGY_PROJECTS = join(DATA_DIR, "agy", "projects");
const UPLOADS_DIR = join(DATA_DIR, "uploads");
const IDLE_CLOSE = 2 * 60_000;
const CONTEXT_WINDOW = 1_000_000;

function findAgy(): string {
  const dirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...dirs, join(process.env.HOME ?? "", ".local", "bin")]) {
    const candidate = join(dir, "agy");
    if (existsSync(candidate)) return candidate;
  }
  return "agy";
}
const AGY = findAgy();

type Content = string | Record<string, unknown>[];

interface StartOptions {
  id?: string;
  resume?: boolean;
  cwd: string;
  model?: string;
  effort?: string;
  additionalDirectories?: string[];
  agent?: string;
  settings?: Record<string, unknown>;
  env?: Record<string, string>;
  message?: Content;
  uuid?: string;
}

interface Block {
  msg: string;
  index: number;
  kind: string;
  text: string;
  name?: string;
}

interface QueuedMessage {
  content: Content;
  uuid?: string;
}

interface ActiveStep {
  msgId: string;
  text: string;
  thinking: string;
  textStarted: boolean;
  thinkingStarted: boolean;
  textDone: boolean;
  thinkingDone: boolean;
  textUuid: string;
  thinkingUuid: string;
}

interface Session {
  id: string;
  cwd: string;
  model: string; // desk model value (e.g. "agy:gemini-helium")
  effort: string; // desk effort (e.g. "high")
  cliModel: string; // resolved agy CLI model id (e.g. "gemini-helium-high")
  conversationId: string | null; // agy's own conversation UUID
  additionalDirectories: string[];
  env?: Record<string, string>;
  transcriptPath: string;
  proc: ChildProcessWithoutNullStreams | null;
  inbox: QueuedMessage[];
  working: boolean;
  since: number;
  heard: number;
  prompted: number | null;
  replied: number | null;
  finished: number | null;
  tokens: number;
  contextTokens: number;
  hasTitled: boolean;
  activeMsg: ActiveStep | null;
  toolIds: Map<number, string>; // step_index -> tool_use id
  toolDone: Set<number>;
  partial: Map<string, Block>;
  status: { kind: "retry"; error: string; attempt: number; of: number; until: number } | { kind: "limit"; window?: string; resets?: number } | null;
  watchers: Set<WebSocket>;
  closing: boolean; // session asked to close completely
  restarting: boolean; // subprocess closing to restart with new model/cwd
  interrupted: boolean;
  moving: string | null;
  closed: boolean;
  ended: Promise<void>;
  endResolve: (() => void) | null;
  procDone: Promise<void> | null;
}

const sessions = new Map<string, Session>();
let stopping = false;

// --- transcript helpers -------------------------------------------------------------------------------------------

function findTranscript(id: string): string | null {
  if (!existsSync(AGY_PROJECTS)) return null;
  let best: { path: string; mtime: number } | null = null;
  for (const dir of readdirSync(AGY_PROJECTS)) {
    const candidate = join(AGY_PROJECTS, dir, `${id}.jsonl`);
    if (!existsSync(candidate)) continue;
    const mtime = statSync(candidate).mtimeMs;
    if (!best || mtime >= best.mtime) best = { path: candidate, mtime };
  }
  return best?.path ?? null;
}

function readAgyMeta(path: string | null): { conversationId: string | null; hasTitled: boolean; tokens: number; contextTokens: number } {
  if (!path || !existsSync(path)) return { conversationId: null, hasTitled: false, tokens: 0, contextTokens: 0 };
  let conversationId: string | null = null;
  let hasTitled = false;
  let tokens = 0;
  let contextTokens = 0;
  const lines = readFileSync(path, "utf8").split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Record<string, any>;
      if (e.type === "agy-session" && typeof e.conversationId === "string") conversationId = e.conversationId;
      else if (e.type === "ai-title" && e.aiTitle) hasTitled = true;
      else if (e.type === "cost-state" && typeof e.tokens === "number") tokens = Math.max(tokens, e.tokens);
      else if (e.type === "agy-context" && typeof e.tokens === "number") contextTokens = e.tokens;
    } catch {
      // ignore truncated line
    }
  }
  return { conversationId, hasTitled, tokens, contextTokens };
}

function ensureTranscriptPath(cwd: string, id: string): string {
  const dir = join(AGY_PROJECTS, encodeProjectDir(cwd));
  mkdirSync(dir, { recursive: true });
  return join(dir, `${id}.jsonl`);
}

function appendEntry(s: Session, entry: Record<string, unknown>) {
  try {
    mkdirSync(join(AGY_PROJECTS, encodeProjectDir(s.cwd)), { recursive: true });
    appendFileSync(s.transcriptPath, `${JSON.stringify(entry)}\n`, "utf8");
  } catch (error) {
    console.error(`desk agyhost: ${s.id}: failed to write transcript: ${(error as Error).message}`);
  }
}

// --- broadcasting & telling desk ----------------------------------------------------------------------------------

function send(s: Session, event: Record<string, unknown>) {
  const text = JSON.stringify(event);
  for (const ws of s.watchers) ws.send(text);
}

function setStatus(s: Session, status: Session["status"]) {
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

let desk: WebSocket | null = null;
const changed = new Set<Session>();

const stateOf = (s: Session) => ({
  id: s.id,
  open: !s.closed,
  working: s.working && !s.closed,
  asks: 0,
  prompted: s.prompted,
  replied: s.replied,
  ended: s.finished,
  cost: null,
  tokens: s.tokens || null,
  tasks: 0,
  compacting: false,
});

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
  const ws = new WebSocket(`${DESK.replace(/^http/, "ws")}/api/host`, { origin: DESK });
  ws.on("open", () => {
    desk = ws;
    ws.send(JSON.stringify({ type: "hello", version: VERSION, sessions: [...sessions.values()].filter((s) => !s.closed).map(stateOf) }));
  });
  ws.on("close", () => {
    if (desk === ws) desk = null;
    setTimeout(reach, 1000);
  });
  ws.on("error", () => {});
}

// --- content helpers ----------------------------------------------------------------------------------------------

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

function saveImage(sessionId: string, mediaType: string, data: string): string {
  const dir = join(UPLOADS_DIR, sessionId);
  mkdirSync(dir, { recursive: true });
  const ext = IMAGE_EXT[mediaType] ?? "png";
  for (let n = 1; ; n++) {
    const path = join(dir, `image-${n}.${ext}`);
    if (!existsSync(path)) {
      writeFileSync(path, Buffer.from(data, "base64"));
      return path;
    }
  }
}

// Turn desk's content (plain text or image+text blocks) into text for agy's stream-json input.
function materializePrompt(s: Session, content: Content): { prompt: string; displayText: string; images: number } {
  if (typeof content === "string") return { prompt: content, displayText: content, images: 0 };
  const texts: string[] = [];
  const attached: string[] = [];
  let images = 0;
  for (const b of content) {
    if (b.type === "text" && typeof b.text === "string" && b.text) texts.push(b.text);
    else if (b.type === "image") {
      const src = b.source as { media_type?: string; data?: string } | undefined;
      if (src?.data) {
        const filePath = saveImage(s.id, String(src.media_type ?? "image/png"), String(src.data));
        attached.push(`Attached file: ${filePath}`);
        images++;
      }
    }
  }
  const displayText = texts.join("\n\n");
  const prompt = [displayText, attached.join("\n")].filter(Boolean).join("\n\n");
  return { prompt, displayText, images };
}

function said(text: string): boolean {
  const trimmed = text.trim();
  return Boolean(trimmed) && !trimmed.startsWith("<") && !/^\/[\w:-]+(\s|$)/.test(trimmed);
}

// --- agy subprocess lifecycle -------------------------------------------------------------------------------------

function resolveModel(model?: string, effort?: string): { model: string; effort: string; cliModel: string } {
  const known = knownModels();
  const fallback = known[0];
  const baseModel = model || fallback?.value || "agy:gemini-helium";
  const split = splitCliModel(baseModel);
  const chosenModel = split.model;
  const chosenEffort = effort || split.effort || known.find((m) => m.value === chosenModel)?.effort || "high";
  const cliModel = resolveCliModel(chosenModel, chosenEffort, known) || (chosenEffort ? `${chosenModel.replace(/^agy:/, "")}-${chosenEffort}` : chosenModel.replace(/^agy:/, ""));
  return { model: chosenModel, effort: chosenEffort, cliModel };
}

function ensureProcess(s: Session): ChildProcessWithoutNullStreams {
  if (s.proc && !s.proc.killed && s.proc.exitCode === null) return s.proc;
  const args = ["--input-format", "stream-json", "--output-format", "stream-json"];
  if (s.cliModel) args.push("--model", s.cliModel);
  if (s.conversationId) args.push("--conversation", s.conversationId);
  for (const dir of s.additionalDirectories) {
    if (existsSync(dir)) args.push("--add-dir", dir);
  }
  const env = { ...process.env, ...(s.env ?? {}) };
  const proc = spawn(AGY, args, { cwd: s.cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  s.proc = proc;
  s.heard = Date.now();
  s.toolIds.clear();
  s.toolDone.clear();
  s.activeMsg = null;

  const rl = createInterface({ input: proc.stdout });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event: Record<string, any>;
    try {
      event = JSON.parse(trimmed);
    } catch {
      console.error(`desk agyhost: ${s.id}: non-json stdout: ${trimmed.slice(0, 200)}`);
      return;
    }
    handleEvent(s, event);
  });

  proc.stderr.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim();
    if (text) console.error(`desk agyhost: ${s.id}: stderr: ${text.slice(0, 500)}`);
  });

  s.procDone = new Promise<void>((resolve) => {
    proc.on("close", (code, signal) => {
      rl.close();
      if (s.proc === proc) s.proc = null;
      handleProcExit(s, code, signal);
      resolve();
    });
    proc.on("error", (err) => {
      console.error(`desk agyhost: ${s.id}: spawn error: ${err.message}`);
      if (s.proc === proc) s.proc = null;
      appendNote(s, `Failed to start agy: ${err.message}`);
      handleProcExit(s, 1, null);
      resolve();
    });
  });

  return proc;
}

function appendNote(s: Session, text: string) {
  const entry = {
    type: "assistant",
    uuid: randomUUID(),
    timestamp: new Date().toISOString(),
    cwd: s.cwd,
    message: {
      id: `msg_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      model: s.cliModel,
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
    },
  };
  appendEntry(s, entry);
  send(s, { type: "message", entry });
}

function newStep(s: Session): ActiveStep {
  if (s.activeMsg) return s.activeMsg;
  const step: ActiveStep = {
    msgId: `msg_${randomUUID().slice(0, 12)}`,
    text: "",
    thinking: "",
    textStarted: false,
    thinkingStarted: false,
    textDone: false,
    thinkingDone: false,
    textUuid: randomUUID(),
    thinkingUuid: randomUUID(),
  };
  s.activeMsg = step;
  return step;
}

function flushThinking(s: Session, step: ActiveStep) {
  if (step.thinkingDone || !step.thinking.trim()) return;
  step.thinkingDone = true;
  s.partial.delete(`${step.msgId}:0`);
  const entry = {
    type: "assistant",
    uuid: step.thinkingUuid,
    timestamp: new Date().toISOString(),
    cwd: s.cwd,
    message: {
      id: step.msgId,
      role: "assistant",
      model: s.cliModel,
      content: [{ type: "thinking", thinking: step.thinking }],
    },
  };
  appendEntry(s, entry);
  send(s, { type: "message", entry });
}

function flushText(s: Session, step: ActiveStep, endTurn = false) {
  if (step.textDone || !step.text.trim()) return;
  step.textDone = true;
  s.partial.delete(`${step.msgId}:1`);
  const entry = {
    type: "assistant",
    uuid: step.textUuid,
    timestamp: new Date().toISOString(),
    cwd: s.cwd,
    message: {
      id: step.msgId,
      role: "assistant",
      model: s.cliModel,
      content: [{ type: "text", text: step.text }],
      ...(endTurn ? { stop_reason: "end_turn" } : {}),
    },
  };
  appendEntry(s, entry);
  send(s, { type: "message", entry });
}

function flushStep(s: Session, endTurn = false) {
  const step = s.activeMsg;
  if (!step) return;
  flushThinking(s, step);
  flushText(s, step, endTurn);
  s.activeMsg = null;
}

function updateUsage(s: Session, usage: Record<string, any> | undefined, cumulative = false) {
  if (!usage) return;
  const input = Number(usage.input_tokens ?? 0);
  const cacheRead = Number(usage.cache_read_tokens ?? 0);
  const output = Number(usage.output_tokens ?? 0);
  const context = input + cacheRead;
  if (context > 0) {
    s.contextTokens = context;
    appendEntry(s, { type: "agy-context", tokens: context, timestamp: new Date().toISOString() });
  }
  const total = input + cacheRead + output;
  if (cumulative && total > s.tokens) {
    s.tokens = total;
    appendEntry(s, { type: "cost-state", totalCostUSD: 0, tokens: s.tokens, timestamp: new Date().toISOString() });
  }
}

function handleEvent(s: Session, event: Record<string, any>) {
  s.heard = Date.now();
  const kind = event.event;

  if (kind === "init") {
    const cid = typeof event.conversation_id === "string" ? event.conversation_id : null;
    if (cid && cid !== s.conversationId) {
      s.conversationId = cid;
      appendEntry(s, {
        type: "agy-session",
        conversationId: cid,
        model: s.cliModel,
        cwd: s.cwd,
        timestamp: new Date().toISOString(),
      });
    }
    send(s, { type: "runs" });
    return;
  }

  if (kind === "step_update") {
    const u = event.step_update as Record<string, any> | undefined;
    if (!u) return;
    setStatus(s, null);
    const stepType = String(u.step_type ?? "");
    const state = String(u.state ?? "");
    const stepIndex = Number(u.step_index ?? -1);

    if (stepType === "agent_response") {
      const step = newStep(s);
      if (typeof u.thinking_delta === "string" && u.thinking_delta) {
        if (!step.thinkingStarted) {
          step.thinkingStarted = true;
          const b: Block = { msg: step.msgId, index: 0, kind: "thinking", text: "" };
          s.partial.set(`${step.msgId}:0`, b);
          send(s, { type: "stream", msg: step.msgId, index: 0, kind: "thinking", text: "" });
        }
        step.thinking += u.thinking_delta;
        const b = s.partial.get(`${step.msgId}:0`);
        if (b) b.text += u.thinking_delta;
        send(s, { type: "stream", msg: step.msgId, index: 0, kind: "thinking", text: u.thinking_delta });
      }
      if (typeof u.text_delta === "string" && u.text_delta) {
        if (!step.textStarted) {
          flushThinking(s, step);
          step.textStarted = true;
          const b: Block = { msg: step.msgId, index: 1, kind: "text", text: "" };
          s.partial.set(`${step.msgId}:1`, b);
          send(s, { type: "stream", msg: step.msgId, index: 1, kind: "text", text: "" });
        }
        step.text += u.text_delta;
        const b = s.partial.get(`${step.msgId}:1`);
        if (b) b.text += u.text_delta;
        send(s, { type: "stream", msg: step.msgId, index: 1, kind: "text", text: u.text_delta });
      }
      if (state === "DONE") {
        updateUsage(s, u.usage, false);
        flushStep(s, false);
      }
      return;
    }

    if (stepType === "tool") {
      flushStep(s, false);
      const info = (u.tool_info ?? {}) as Record<string, any>;
      const rawName = String(u.tool_name ?? info.name ?? "tool");
      const rawParams = (info.parameters ?? {}) as Record<string, unknown>;
      const mapped = mapToolCall(rawName, rawParams);

      let toolId = s.toolIds.get(stepIndex);
      if (!toolId) {
        toolId = `toolu_agy_${stepIndex}_${randomUUID().slice(0, 8)}`;
        s.toolIds.set(stepIndex, toolId);
        const toolEntry = {
          type: "assistant",
          uuid: randomUUID(),
          timestamp: new Date().toISOString(),
          cwd: s.cwd,
          message: {
            id: `msg_${randomUUID().slice(0, 12)}`,
            role: "assistant",
            model: s.cliModel,
            content: [{ type: "tool_use", id: toolId, name: mapped.name, input: mapped.input }],
          },
        };
        appendEntry(s, toolEntry);
        send(s, { type: "message", entry: toolEntry });
      }

      if (state === "DONE" && !s.toolDone.has(stepIndex)) {
        s.toolDone.add(stepIndex);
        const output = typeof info.output === "string" ? info.output : info.output !== undefined ? JSON.stringify(info.output, null, 2) : "";
        const errText = typeof info.error === "string" ? info.error : "";
        const isError = Boolean(errText || /Command exited with code [1-9]\d*/.test(output));
        const text = errText && !output ? errText : output;
        const resultEntry = {
          type: "user",
          uuid: randomUUID(),
          timestamp: new Date().toISOString(),
          cwd: s.cwd,
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: toolId, content: text, is_error: isError }],
          },
        };
        appendEntry(s, resultEntry);
        send(s, { type: "message", entry: resultEntry });
      }
      return;
    }

    return;
  }

  if (kind === "result") {
    const r = (event.result ?? {}) as Record<string, any>;
    flushStep(s, true);
    s.partial.clear();
    const status = String(r.status ?? "");
    const error = typeof r.error === "string" ? r.error : "";
    s.finished = Date.now();
    if (status === "SUCCESS") {
      s.replied = s.finished;
      setStatus(s, null);
    } else if (error) {
      if (/quota|rate.?limit|exhaust/i.test(error)) setStatus(s, { kind: "limit" });
      appendNote(s, `agy error: ${error}`);
    }
    updateUsage(s, r.usage, true);
    send(s, { type: "runs" });

    if (s.moving || s.restarting || s.closing) {
      setWorking(s, false);
      if (s.proc && s.proc.exitCode === null) {
        s.proc.stdin.end();
        const p = s.proc;
        setTimeout(() => {
          if (p.exitCode === null) p.kill("SIGTERM");
        }, 1500).unref();
      }
      return;
    }

    tell(s);
    if (s.inbox.length) {
      void sendNext(s);
    } else {
      setWorking(s, false);
    }
  }
}

function handleProcExit(s: Session, _code: number | null, _signal: NodeJS.Signals | null) {
  flushStep(s, false);
  s.partial.clear();
  if (s.interrupted) {
    s.interrupted = false;
    const stopEntry = {
      type: "user",
      uuid: randomUUID(),
      timestamp: new Date().toISOString(),
      cwd: s.cwd,
      message: { role: "user", content: "[Request interrupted by user]" },
    };
    appendEntry(s, stopEntry);
    send(s, { type: "message", entry: stopEntry });
  }

  // If closing due to a folder move or model change, switch and keep the session open (and drain any queued messages).
  if ((s.moving || s.restarting) && !s.closing && !stopping) {
    if (s.moving) {
      s.cwd = s.moving;
      s.transcriptPath = ensureTranscriptPath(s.cwd, s.id);
      s.moving = null;
    }
    s.restarting = false;
    if (s.inbox.length) {
      void sendNext(s);
    } else {
      setWorking(s, false);
    }
    return;
  }

  // If user queued messages while idle-closed or crashed, restart automatically.
  if (s.inbox.length && !s.closing && !stopping) {
    void sendNext(s);
    return;
  }

  s.closed = true;
  if (s.working) s.finished = Date.now();
  s.working = false;
  if (sessions.get(s.id) === s) sessions.delete(s.id);
  tell(s);
  send(s, { type: "closed", error: "" });
  for (const ws of s.watchers) ws.close();
  s.endResolve?.();
}

function sendNext(s: Session) {
  const next = s.inbox.shift();
  if (!next || s.closing || stopping) return;
  const { prompt, displayText, images } = materializePrompt(s, next.content);
  const uuid = next.uuid ?? randomUUID();
  const timestamp = new Date().toISOString();

  // Write the user message to the transcript BEFORE emitting working/stream events so live.ts orders it cleanly.
  const entry: Record<string, unknown> = {
    type: "user",
    uuid,
    timestamp,
    cwd: s.cwd,
    origin: { kind: "human" },
    message: {
      role: "user",
      content: typeof next.content === "string"
        ? next.content
        : [
            ...Array.from({ length: images }, () => ({ type: "image", source: { type: "base64", media_type: "image/png", data: "" } })),
            ...(displayText ? [{ type: "text", text: displayText }] : []),
          ],
    },
  };
  appendEntry(s, entry);

  if (!s.hasTitled) {
    const firstLine = displayText.trim().split("\n")[0]?.trim().slice(0, 120);
    if (firstLine && !firstLine.startsWith("<")) {
      s.hasTitled = true;
      appendEntry(s, { type: "ai-title", aiTitle: firstLine, timestamp });
    }
  }
  appendEntry(s, { type: "last-prompt", lastPrompt: displayText.slice(0, 300), timestamp });

  if (said(displayText) || images > 0) {
    s.prompted = Date.now();
    tell(s);
  }

  setWorking(s, true);
  const proc = ensureProcess(s);
  const payload = `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`;
  proc.stdin.write(payload);
}

function start(o: StartOptions): Session {
  const id = o.id ?? randomUUID();
  const existingPath = o.resume ? findTranscript(id) : null;
  const meta = readAgyMeta(existingPath);
  const transcriptPath = ensureTranscriptPath(o.cwd, id);
  const resolved = resolveModel(o.model, o.effort);

  let endResolve: (() => void) | null = null;
  const ended = new Promise<void>((r) => (endResolve = r));

  const s: Session = {
    id,
    cwd: o.cwd,
    model: resolved.model,
    effort: resolved.effort,
    cliModel: resolved.cliModel,
    conversationId: meta.conversationId,
    additionalDirectories: o.additionalDirectories ?? [],
    env: o.env,
    transcriptPath,
    proc: null,
    inbox: [],
    working: false,
    since: Date.now(),
    heard: Date.now(),
    prompted: null,
    replied: null,
    finished: null,
    tokens: meta.tokens,
    contextTokens: meta.contextTokens,
    hasTitled: meta.hasTitled,
    activeMsg: null,
    toolIds: new Map(),
    toolDone: new Set(),
    partial: new Map(),
    status: null,
    watchers: new Set(),
    closing: false,
    restarting: false,
    interrupted: false,
    moving: null,
    closed: false,
    ended,
    endResolve,
    procDone: null,
  };

  sessions.set(id, s);
  tell(s);
  if (o.message) {
    s.inbox.push({ content: o.message, uuid: o.uuid });
    sendNext(s);
  }
  return s;
}

function close(s: Session) {
  s.closing = true;
  if (!s.proc || s.proc.exitCode !== null) {
    handleProcExit(s, 0, null);
    return;
  }
  const p = s.proc;
  try {
    p.stdin.end();
  } catch {
    // ignore
  }
  setTimeout(() => {
    if (p.exitCode === null) p.kill("SIGTERM");
  }, 1500).unref();
}

function interrupt(s: Session) {
  s.inbox.length = 0;
  s.interrupted = true;
  s.restarting = false;
  if (!s.proc || s.proc.exitCode !== null) {
    s.interrupted = false;
    setWorking(s, false);
    return;
  }
  const p = s.proc;
  try {
    p.kill("SIGINT");
  } catch {
    // ignore
  }
  setTimeout(() => {
    if (p.exitCode === null && s.interrupted) p.kill("SIGTERM");
  }, 3000).unref();
}

setInterval(() => {
  for (const s of sessions.values()) {
    if (!s.closing && !s.moving && !s.working && Date.now() - s.heard > IDLE_CLOSE) close(s);
  }
}, 10_000);

// --- the socket (same API as host.ts) -----------------------------------------------------------------------------

const row = (s: Session) => ({
  id: s.id,
  cwd: s.cwd,
  working: s.working,
  since: s.since,
  tasks: 0,
  watchers: s.watchers.size,
});

function find(id: string): Session {
  const s = sessions.get(id);
  if (!s) throw Object.assign(new Error("No such session in the agy host"), { statusCode: 404 });
  return s;
}

const app = Fastify();
await app.register(websocket);

app.get("/version", async () => ({ version: VERSION, pid: process.pid }));
app.get("/sessions", async () => [...sessions.values()].map(row));

app.post<{ Body: StartOptions }>("/sessions", async (req) => {
  const o = req.body;
  const before = o.id ? sessions.get(o.id) : undefined;
  if (before?.closing) await Promise.race([before.ended, new Promise((r) => setTimeout(r, 15_000))]);
  if (o.id && sessions.has(o.id)) throw Object.assign(new Error("The agy host already holds this session"), { statusCode: 409 });
  if (!o.cwd || !existsSync(o.cwd)) throw Object.assign(new Error(`No folder ${o.cwd}`), { statusCode: 400 });
  return row(start(o));
});

app.post<{ Params: { id: string }; Body: { content: Content; uuid?: string } }>("/sessions/:id/send", async (req) => {
  const s = find(req.params.id);
  s.inbox.push({ content: req.body.content, uuid: req.body.uuid });
  if (!s.working && !s.restarting && !s.moving) sendNext(s);
  return row(s);
});

app.post<{ Params: { id: string }; Body: { uuid: string } }>("/sessions/:id/withdraw", async (req) => {
  const s = find(req.params.id);
  const at = s.inbox.findIndex((m) => m.uuid === req.body.uuid);
  if (at < 0) return { withdrawn: false };
  s.inbox.splice(at, 1);
  return { withdrawn: true };
});

app.post<{ Params: { id: string } }>("/sessions/:id/interrupt", async (req) => {
  const s = find(req.params.id);
  interrupt(s);
  return row(s);
});

app.post<{ Params: { id: string }; Body: { cwd: string } }>("/sessions/:id/move", async (req) => {
  const s = find(req.params.id);
  const cwd = req.body.cwd;
  if (!cwd || !existsSync(cwd)) throw Object.assign(new Error(`No folder ${cwd}`), { statusCode: 400 });
  s.moving = cwd;
  if (!s.working && s.proc && s.proc.exitCode === null) {
    s.proc.stdin.end();
  } else if (!s.working) {
    s.cwd = cwd;
    s.transcriptPath = ensureTranscriptPath(cwd, s.id);
    s.moving = null;
  }
  return row(s);
});

app.post<{ Params: { id: string } }>("/sessions/:id/compact", async (req) => {
  return row(find(req.params.id));
});

app.post<{ Params: { id: string } }>("/sessions/:id/close", async (req) => {
  const s = find(req.params.id);
  close(s);
  await Promise.race([s.ended, new Promise((r) => setTimeout(r, 15_000))]);
  return {};
});

app.post<{ Params: { id: string }; Body: { model?: string; effort?: string } }>("/sessions/:id/settings", async (req) => {
  const s = find(req.params.id);
  const resolved = resolveModel(req.body.model ?? s.model, req.body.effort ?? s.effort);
  const changedModel = resolved.cliModel !== s.cliModel;
  s.model = resolved.model;
  s.effort = resolved.effort;
  s.cliModel = resolved.cliModel;
  if (changedModel && s.proc && s.proc.exitCode === null) {
    s.restarting = true;
    if (!s.working) s.proc.stdin.end();
  }
  send(s, { type: "runs" });
  return row(s);
});

app.get<{ Params: { id: string } }>("/sessions/:id/runs", async (req) => {
  const s = find(req.params.id);
  return { runs: { model: s.model, effort: s.effort || null } };
});

app.get<{ Params: { id: string } }>("/sessions/:id/commands", async () => [
  { name: "model", description: "Set the AI model for agy", argumentHint: "<model>" },
  { name: "effort", description: "Set effort level for model usage", argumentHint: "<low|medium|high|xhigh>" },
]);

app.get<{ Params: { id: string } }>("/sessions/:id/context", async (req) => {
  const s = find(req.params.id);
  const tokens = s.contextTokens;
  const max = CONTEXT_WINDOW;
  const percent = max ? Math.round((tokens / max) * 100) : 0;
  return {
    tokens,
    max,
    percent,
    parts: tokens ? [{ name: "Messages", tokens }] : [],
    buffer: 0,
    window: max,
  };
});

app.get<{ Params: { id: string } }>("/sessions/:id/events", { websocket: true }, (ws, req) => {
  const s = sessions.get(req.params.id);
  if (!s) {
    ws.send(JSON.stringify({ type: "closed", error: "" }));
    ws.close();
    return;
  }
  s.watchers.add(ws);
  ws.send(JSON.stringify({ type: "hello", working: s.working, since: s.since, partial: [...s.partial.values()], tasks: [], status: s.status }));
  ws.on("close", () => s.watchers.delete(ws));
});

app.post("/quit", async (_req, reply) => {
  if ([...sessions.values()].some((s) => s.working)) return reply.code(409).send({ detail: "A session is working" });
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

// Warm the agy models list in the background so model resolution is accurate right away.
void fetchModels();

if (existsSync(SOCKET)) unlinkSync(SOCKET);
await app.listen({ path: SOCKET });
console.log(`desk agyhost ${VERSION} on ${SOCKET}`);
reach();
