// What a chat draws of a running session beyond its finished messages, worked out from the SDK's messages as they come:
// the reply's blocks streaming now, what Claude Code runs beside the conversation, and what holds the turn up. The
// session host (host.ts) keeps one a session, and tells the chat each change.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

export interface Block {
  msg: string;
  index: number;
  kind: string; // text, thinking or tool_use
  text: string;
  name?: string; // a tool's
}

// Something Claude Code runs beside the conversation, as its task_* events tell: a subagent (local_agent), a background
// command (local_bash), a watch or a workflow.
export interface Task {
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
export type Status = { kind: "retry"; error: string; attempt: number; of: number; until: number } | { kind: "compacting" } | { kind: "limit"; window?: string; resets?: number };

export interface Streamed {
  partial: Map<string, Block>; // the blocks streaming now, by message and index
  streaming: string; // the id of the reply streaming now, which its blocks' events leave out
  tasks: Map<string, Task>; // what runs now, by task id
  status: Status | null;
}

export type Tell = (event: Record<string, unknown>) => void;

// ms an idle session keeps its process; its next message resumes it.
export const IDLE_CLOSE = 2 * 60_000;

export const nothing = (): Streamed => ({ partial: new Map(), streaming: "", tasks: new Map(), status: null });

export const tasksOf = (s: Streamed) => [...s.tasks.values()];

// How many agents work beside the conversation: subagents and workflows, not a shell command or a monitor, which may
// run for as long as the session lives, such as a dev server.
export const agentsOf = (s: Streamed) => tasksOf(s).filter((t) => t.kind !== "local_bash" && t.kind !== "monitor").length;

export function setStatus(s: Streamed, status: Status | null, tell: Tell) {
  if (!status && !s.status) return;
  s.status = status;
  tell({ type: "status", status });
}

// What Claude Code runs beside the conversation, kept from its task events (tried on 19 Oct: a background command and
// a background subagent each sent task_started, background_tasks_changed, then task_updated and task_notification as
// they ended; the subagent sent task_progress at each of its tool calls). Housekeeping tasks Claude Code marks ambient
// stay out, and so do those a subagent started (parent_task_id, or owned_by_subagent for its commands): the panel
// shows what the conversation started. A foreground command that runs past a few seconds is a task too, which stays
// out until it moves to the background: the turn's step shows it.
function track(s: Streamed, e: Record<string, any>, tell: Tell) {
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
  if (JSON.stringify(tasksOf(s)) !== before) tell({ type: "tasks", tasks: tasksOf(s) });
}

// Take one SDK message in, and tell what it changed.
export function take(s: Streamed, m: SDKMessage, tell: Tell) {
  // The reply came: no longer retrying or held by a limit.
  if ((m.type === "stream_event" || m.type === "assistant") && !m.parent_tool_use_id && s.status?.kind !== "compacting") setStatus(s, null, tell);
  if (m.type === "system") {
    const e = m as Record<string, any>;
    // A plan's limit comes as a rejected rate_limit_event, then a retry that waits until it resets, maybe for hours:
    // the limit says more than the retry's countdown, so the retry leaves it. One with no event before it and a wait
    // of a minute or more is a limit too, which the line names without its window.
    if (e.subtype === "api_retry" && e.error === "rate_limit" && s.status?.kind === "limit") return;
    if (e.subtype === "api_retry" && e.error === "rate_limit" && e.retry_delay_ms >= 60_000)
      setStatus(s, { kind: "limit", resets: Math.round((Date.now() + e.retry_delay_ms) / 1000) }, tell);
    else if (e.subtype === "api_retry") setStatus(s, { kind: "retry", error: e.error, attempt: e.attempt, of: e.max_retries, until: Date.now() + e.retry_delay_ms }, tell);
    else if (e.subtype === "status") {
      if (e.status === "compacting") setStatus(s, { kind: "compacting" }, tell);
      else if (s.status?.kind === "compacting") setStatus(s, null, tell);
    }
    else track(s, e, tell);
  } else if (m.type === "rate_limit_event") {
    const info = m.rate_limit_info;
    if (info.status === "rejected") setStatus(s, { kind: "limit", window: info.rateLimitType, resets: info.resetsAt }, tell);
  } else if (m.type === "stream_event") {
    if (m.parent_tool_use_id) return; // a subagent's: the panel shows only its Agent step
    const e = m.event as { type: string; index?: number; message?: { id: string }; content_block?: { type: string; name?: string }; delta?: Record<string, string> };
    if (e.type === "message_start") s.streaming = e.message!.id;
    else if (e.type === "content_block_start") {
      const b: Block = { msg: s.streaming, index: e.index!, kind: e.content_block!.type, text: "", name: e.content_block!.name };
      s.partial.set(`${b.msg}:${b.index}`, b);
      tell({ type: "stream", msg: b.msg, index: b.index, kind: b.kind, name: b.name, text: "" });
    } else if (e.type === "content_block_delta") {
      const b = s.partial.get(`${s.streaming}:${e.index}`);
      const piece = e.delta?.text ?? e.delta?.thinking ?? e.delta?.partial_json ?? "";
      if (!b || !piece) return;
      b.text += piece;
      tell({ type: "stream", msg: b.msg, index: b.index, kind: b.kind, name: b.name, text: piece });
    }
  } else if (m.type === "assistant" && !m.parent_tool_use_id) {
    // Claude Code records each block of a reply as one message, in order: this block is done streaming, and so are
    // the reply's blocks before it.
    const kind = (m.message.content as { type: string }[])[0]?.type;
    const done = [...s.partial.values()].find((b) => b.msg === m.message.id && b.kind === kind);
    if (done) for (const [key, b] of s.partial) if (b.msg === done.msg && b.index <= done.index) s.partial.delete(key);
  } else if (m.type === "result") {
    s.partial.clear();
    setStatus(s, null, tell);
    // A subagent the turn waited on ends with it; one the user stopped may send no event of its own to say so.
    const was = s.tasks.size;
    for (const t of s.tasks.values()) if (!t.background) s.tasks.delete(t.id);
    if (s.tasks.size !== was) tell({ type: "tasks", tasks: tasksOf(s) });
  }
}
