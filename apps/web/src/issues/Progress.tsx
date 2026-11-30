// A chat's task list drawn as claude.ai draws a Claude Code session's plan, cloned from its bundle: "just clone claude
// web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it" (the user, 21 Nov). The
// list is the session's own, which the chat builds from its task calls (stepsOf): a row a task, each with its mark, a
// check once done, a spinner while it is worked on and a dashed ring until then, the step in front brightest. A long list
// shows a window of it, from the step before the one in front, with how many are above and how many are left. Over the
// composer it folds to that step (ProgressFoot).
import { useState } from "react";
import type { Item } from "../sessions/live";
import { CHEVRON } from "../ui/icons";

export type PlanStep = { title: string; state: "todo" | "running" | "done" };

// A session's task list, built from its own task calls as claude.ai builds it: TodoWrite sends the whole list,
// TaskCreate adds a task under the id its result names ("Task #3 created…"), and TaskUpdate changes or deletes one by that
// id. A TaskCreate whose result has not come yet joins once it comes.
export function stepsOf(items: Item[], results: Map<string, Item>): PlanStep[] {
  const list = new Map<string, PlanStep>();
  for (const item of items) {
    if (item.t !== "tool" || !item.name || !TASK_WRITES.has(item.name)) continue;
    let input: Record<string, unknown>;
    try { input = JSON.parse(item.input ?? ""); } catch { continue; }
    if (item.name === "TodoWrite") {
      list.clear();
      const todos = Array.isArray(input.todos) ? (input.todos as Record<string, unknown>[]) : [];
      todos.forEach((t, n) => {
        if (typeof t.content === "string") list.set(String(n), { title: t.content, state: stateOf(t.status) });
      });
    } else if (item.name === "TaskCreate") {
      const id = /#(\d+)/.exec(results.get(item.id!)?.text ?? "")?.[1];
      if (id && typeof input.subject === "string") list.set(id, { title: input.subject, state: "todo" });
    } else {
      const id = String(input.taskId ?? ""), was = list.get(id);
      if (!was) continue;
      if (input.status === "deleted") list.delete(id);
      else list.set(id, { title: typeof input.subject === "string" ? input.subject : was.title, state: input.status ? stateOf(input.status) : was.state });
    }
  }
  return [...list.values()];
}

const TASK_WRITES = new Set(["TodoWrite", "TaskCreate", "TaskUpdate"]);
const stateOf = (status: unknown): PlanStep["state"] => (status === "completed" ? "done" : status === "in_progress" ? "running" : "todo");

// The rows in sight at once, as claude.ai keeps.
const SHOWN = 12;

const isDone = (s: PlanStep) => s.state === "done";
export const doneOf = (steps: PlanStep[]) => steps.filter(isDone).length;

export function Progress({ steps: list, live }: { steps: PlanStep[]; live: boolean }) {
  const running = list.some((s) => s.state === "running");
  // The step in front: the one being worked on, else the first not done; past the end once all are.
  const front = running ? list.findIndex((s) => s.state === "running") : list.findIndex((s) => !isDone(s));
  const from = Math.max(0, Math.min((front < 0 ? list.length : front) - 1, list.length - SHOWN));
  const left = list.slice(from + SHOWN).filter((s) => !isDone(s)).length;
  return (
    <div className="progress">
      {from > 0 && <p className="progress-more">{from} earlier {from === 1 ? "step" : "steps"}</p>}
      <ul className="progress-list">
        {list.slice(from, from + SHOWN).map((s, n) => (
          <li key={`${from + n}:${s.title}`} className="progress-step" data-state={s.state}
            data-front={(running ? s.state === "running" : from + n === front) || undefined}>
            <Mark s={s} live={live} />
            <span className="progress-words">{s.title}</span>
            <span className="sr-only">, {isDone(s) ? "done" : s.state === "running" ? "in progress" : "not done"}</span>
          </li>
        ))}
      </ul>
      {left > 0 && <p className="progress-more">{left} more to go</p>}
    </div>
  );
}

// What this browser keeps of the card over the composer: each chat's own open or folded, and your last choice in any.
const keptOpen = (): { last?: boolean; chats?: Record<string, boolean> } => JSON.parse(localStorage.progressOpen ?? "{}");

// The list over the composer, under a line that folds it to the step in front. The count and the chevron keep their
// place in both. A chat opens it as you left it there, else as you last had it anywhere, as claude.ai does with its
// session panel's sections; before any click it starts folded on a phone, where the list "blocks the view" (the user,
// 29 Nov), and open wider.
export function ProgressFoot({ session, steps, live }: { session: string; steps: PlanStep[]; live: boolean }) {
  const [open, setOpen] = useState<boolean>(() => {
    const kept = keptOpen();
    return kept.chats?.[session] ?? kept.last ?? !matchMedia("(max-width: 640px)").matches;
  });
  const toggle = () => {
    localStorage.progressOpen = JSON.stringify({ last: !open, chats: { ...keptOpen().chats, [session]: !open } });
    setOpen(!open);
  };
  const front = steps.find((s) => s.state === "running") ?? steps.find((s) => !isDone(s));
  return (
    <div className={`progress-foot${open ? " open" : ""}`}>
      <button type="button" className="progress-fold" aria-expanded={open} title={open ? "Fold to the step in front" : "Show every step"}
        onClick={toggle}>
        {open || !front
          ? <span className="progress-words">Progress</span>
          : <><Mark s={front} live={live} /><span className="progress-words">{front.title}</span></>}
        <span className="progress-count">{doneOf(steps)} of {steps.length}</span>
        <span className="progress-chevron">{CHEVRON}</span>
      </button>
      {open && <Progress steps={steps} live={live} />}
    </div>
  );
}

function Mark({ s, live }: { s: PlanStep; live: boolean }) {
  return (
    <span className="progress-icon">
      {isDone(s) ? <DoneMark /> : s.state === "running" ? live ? <span className="progress-spin" /> : <HeldMark /> : <TodoMark />}
    </span>
  );
}

// claude.ai's marks, drawn at their sizes: a disc with its check cut out, a dashed ring, and the ring with three
// dots of a step in progress whose chat has stopped.
function DoneMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M1.6 8a6.4 6.4 0 1 0 12.8 0a6.4 6.4 0 1 0-12.8 0ZM5.824 7.876l1.545 1.545 2.79-3.966a.6.6 0 0 1 .982.69l-3.2 4.55a.6.6 0 0 1-.915.08l-2.05-2.05a.6.6 0 0 1 .848-.849Z" />
    </svg>
  );
}

function TodoMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="5.9" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" pathLength="360" strokeDasharray="16.2 28.8" strokeDashoffset="8.1" />
    </svg>
  );
}

function HeldMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="8" cy="8" r="5.9" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="5.6" cy="8" r="0.9" /><circle cx="8" cy="8" r="0.9" /><circle cx="10.4" cy="8" r="0.9" />
    </svg>
  );
}
