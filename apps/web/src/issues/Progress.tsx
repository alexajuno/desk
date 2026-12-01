// A chat's task list drawn as claude.ai draws a Claude Code session's plan, cloned from its bundle: "just clone claude
// web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it" (the user, 21 Nov). The
// list is the session's own, which the chat builds from its task calls (stepsOf): a row a task, each with its mark, a
// check once done, a spinner while it is worked on and a dashed ring until then, the step in front brightest.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "../sessions/live";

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

const frontOf = (list: PlanStep[]) => {
  const running = list.findIndex((s) => s.state === "running");
  return running < 0 ? list.findIndex((s) => !isDone(s)) : running;
};

export function Progress({ steps: list, live }: { steps: PlanStep[]; live: boolean }) {
  const front = frontOf(list);
  const from = Math.max(0, Math.min((front < 0 ? list.length : front) - 1, list.length - SHOWN));
  const left = list.slice(from + SHOWN).filter((s) => !isDone(s)).length;
  return (
    <div className="progress">
      {from > 0 && <p className="progress-more">{from} earlier {from === 1 ? "step" : "steps"}</p>}
      <ul className="progress-list">
        {list.slice(from, from + SHOWN).map((s, n) => (
          <Step key={`${from + n}:${s.title}`} s={s} front={s.state === "running" || from + n === front} live={live} />
        ))}
      </ul>
      {left > 0 && <p className="progress-more">{left} more to go</p>}
    </div>
  );
}

function Step({ s, front, live, tip }: { s: PlanStep; front: boolean; live: boolean; tip?: string }) {
  return (
    <li className="progress-step" data-state={s.state} data-front={front || undefined} title={tip}>
      <Mark s={s} live={live} />
      <span className="progress-words">{s.title}</span>
      <span className="sr-only">, {isDone(s) ? "done" : s.state === "running" ? "in progress" : "not done"}</span>
    </li>
  );
}

const TOUCH_IDLE = 3000;

export function ProgressFoot({ steps, live }: { steps: PlanStep[]; live: boolean }) {
  const view = useRef<HTMLUListElement>(null);
  const [reading, setReading] = useState(false);
  const idle = useRef(0);
  const drawn = useRef(false);
  const front = frontOf(steps);
  const from = Math.max(0, front - 1);
  const place = useRef((_: ScrollBehavior) => {});
  place.current = (behavior) => {
    const list = view.current!;
    if (!reading) list.scrollTo({ top: (list.children[from] as HTMLElement | undefined)?.offsetTop ?? 0, behavior });
  };
  useLayoutEffect(() => {
    place.current(drawn.current ? "auto" : "instant");
    drawn.current = true;
  }, [from, steps.length, reading]);
  useEffect(() => {
    const list = view.current!;
    let hidden = false;
    const shown = new ResizeObserver(() => {
      if (hidden && list.clientHeight) place.current("instant");
      hidden = !list.clientHeight;
    });
    shown.observe(list);
    return () => {
      shown.disconnect();
      clearTimeout(idle.current);
    };
  }, []);
  const read = () => {
    clearTimeout(idle.current);
    setReading(true);
  };
  const touch = () => {
    read();
    idle.current = window.setTimeout(() => setReading(false), TOUCH_IDLE);
  };
  return (
    <section className="progress-foot" aria-label="Progress">
      <ul className="progress-list" ref={view} tabIndex={-1} data-reading={reading || undefined} onWheel={read} onTouchMove={touch}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setReading(false); }}>
        {steps.map((s, n) => (
          <Step key={`${n}:${s.title}`} s={s} front={s.state === "running" || n === front} live={live} tip={s.title} />
        ))}
      </ul>
    </section>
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
