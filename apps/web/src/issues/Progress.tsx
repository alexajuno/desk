// A chat's task list drawn as claude.ai draws a Claude Code session's plan, cloned from its bundle: "just clone claude
// web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it" (the user, 21 Nov). A row a
// task, each with its mark, a check once done, a spinner while it is worked on and a dashed ring until then, the step
// in front brightest.
import * as stylex from "@stylexjs/stylex";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "../sessions/live";
import { media } from "../ui/media.stylex";
import { color, motion, type } from "../ui/tokens.stylex";

export type PlanStep = { title: string; state: "todo" | "running" | "done"; owner?: string | null; blockedBy?: string[] };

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

const isDone = (s: PlanStep) => s.state === "done";
const isBlocked = (s: PlanStep) => s.state === "todo" && Boolean(s.blockedBy?.length);

export const frontOf = (list: PlanStep[]) => {
  const running = list.findIndex((s) => s.state === "running");
  return running < 0 ? list.findIndex((s) => !isDone(s)) : running;
};

function Step({ s, front, dim, live, tip }: { s: PlanStep; front: boolean; dim: boolean; live: boolean; tip: string }) {
  return (
    <li {...stylex.props(p.step, front && p.front, dim && p.dim)} data-state={s.state} data-front={front || undefined} title={tip}>
      <Mark s={s} live={live} xstyle={s.state === "running" && p.inherit} />
      <span {...stylex.props(p.words)}>{s.title}</span>
      {isBlocked(s) ? <span {...stylex.props(p.owner, front && p.ownerFront)}>blocked by {s.blockedBy!.join(", ")}</span> : s.owner ? <span {...stylex.props(p.owner, front && p.ownerFront)}>{s.owner}</span> : null}
      <span {...stylex.props(p.unseen)}>, {isDone(s) ? "done" : s.state === "running" ? "in progress" : isBlocked(s) ? "blocked" : "not done"}</span>
    </li>
  );
}

const TOUCH_IDLE = 3000;

export function TaskList({ steps, live }: { steps: PlanStep[]; live: boolean }) {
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
    <ul {...stylex.props(p.list)} aria-label="Tasks" ref={view} tabIndex={-1} data-reading={reading || undefined} onWheel={read} onTouchMove={touch}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setReading(false); }}>
      {steps.map((s, n) => {
        const lit = s.state === "running" || n === front;
        return <Step key={`${n}:${s.title}`} s={s} front={lit} dim={!reading && !lit} live={live} tip={s.title} />;
      })}
    </ul>
  );
}

export function Mark({ s, live, xstyle }: { s: PlanStep; live: boolean; xstyle?: stylex.StyleXStyles }) {
  return (
    <span {...stylex.props(p.icon, xstyle)}>
      {isDone(s) ? <DoneMark /> : s.state === "running" ? live ? <span {...stylex.props(p.spin)} /> : <HeldMark /> : isBlocked(s) ? <HeldMark /> : <TodoMark />}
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

const spin = stylex.keyframes({ to: { transform: "rotate(1turn)" } });

const p = stylex.create({
  list: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: 10,
    maxHeight: 80,
    overflowY: "auto",
    overscrollBehavior: "contain",
    scrollSnapType: "y mandatory",
    scrollBehavior: { default: "smooth", [media.still]: "auto" },
    scrollbarWidth: "none",
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
    fontVariantNumeric: "normal",
  },
  step: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    color: color["--text-3"],
    scrollSnapAlign: "start",
    transitionProperty: { default: "opacity", [media.still]: "none" },
    transitionDuration: { default: motion["--duration-state"], [media.still]: "0s" },
  },
  front: { color: color["--text-1"] },
  dim: { opacity: 0.45 },
  icon: { flex: "none", display: "flex", alignItems: "center", justifyContent: "center", width: 16, height: 20, color: color["--text-3"] },
  inherit: { color: "inherit" },
  words: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", overflowWrap: "anywhere" },
  owner: {
    flex: "0 1 auto",
    minWidth: 0,
    maxWidth: "55%",
    marginLeft: 12,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: color["--text-3"],
  },
  ownerFront: { color: color["--text-2"] },
  unseen: { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" },
  spin: {
    position: "relative",
    width: 12,
    height: 12,
    borderRadius: "50%",
    boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${color["--text-1"]} 8%, transparent)`,
    "::after": {
      content: "\"\"",
      position: "absolute",
      inset: 0,
      borderRadius: "50%",
      backgroundImage: `conic-gradient(transparent 40%, ${color["--text-4"]})`,
      maskImage: "radial-gradient(farthest-side, transparent calc(100% - 1.5px), currentColor calc(100% - 1px))",
      animationName: { default: spin, [media.still]: "none" },
      animationDuration: { default: "1.6s", [media.still]: "0s" },
      animationTimingFunction: { default: "linear", [media.still]: "ease" },
      animationIterationCount: { default: "infinite", [media.still]: 1 },
    },
  },
});
