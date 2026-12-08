// One line on the composer's top edge for what runs beside the chat: its task list, its teammates and the subagents and
// shells running now, each a part shown only when it has something, whose list opens over the conversation only on a
// click. "the tasks and the teammates view are blocking the view of the main chat. it takes even half of the screen",
// then "on top of the composer is best, because composer itself doesn't have space anymore" (the user, 8 Dec).
import { observer } from "mobx-react-lite";
import { useEffect, useRef, type ReactNode } from "react";
import { frontOf, Mark, TaskList, type PlanStep } from "../issues/Progress";
import { keyOf } from "../lib/keys";
import { counted, RunningList } from "./Dock";
import type { LiveSession } from "./live";
import type { Teammates } from "./mates";
import { TeammatesList } from "./Teammates";

export type Part = "tasks" | "mates" | "running";

interface Props {
  s: LiveSession;
  steps: PlanStep[];
  live: boolean;
  mates: Teammates | null;
  open: Part | null;
  setOpen: (part: Part | null) => void;
}

export const Strip = observer(function Strip({ s, steps, live, mates, open, setOpen }: Props) {
  const has = { tasks: steps.length > 0, mates: Boolean(mates?.list.length), running: s.tasks.length > 0 };
  const on = open && has[open] ? open : null;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && !on) setOpen(null); }, [open, on]);
  useEffect(() => (on === "mates" ? () => mates?.leave() : undefined), [on, mates]);
  useEffect(() => {
    if (!on) return;
    const escape = (e: KeyboardEvent) => {
      if (keyOf(e) !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(null);
    };
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    addEventListener("keydown", escape, true);
    addEventListener("pointerdown", outside, true);
    return () => {
      removeEventListener("keydown", escape, true);
      removeEventListener("pointerdown", outside, true);
    };
  }, [on]);
  if (!has.tasks && !has.mates && !has.running) return null;

  const part = (name: Part, title: string, body: ReactNode) => (
    <button className={`strip-part strip-${name}${on === name ? " on" : ""}`} type="button" title={title} aria-expanded={on === name}
      onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(on === name ? null : name)}>{body}</button>
  );

  const tasks = () => {
    const front = frontOf(steps), step = steps[front] ?? steps[steps.length - 1];
    return part("tasks", "Tasks", <>
      <Mark s={step} live={live} />
      <span className="strip-count">{steps.filter((x) => x.state === "done").length}/{steps.length}</span>
      {front >= 0 && <span className="strip-title">{step.title}</span>}
    </>);
  };

  const teammates = () => {
    const working = mates!.working, idle = mates!.list.length - working;
    return part("mates", "Teammates", <>
      <span className="strip-dots" aria-hidden="true">
        {mates!.list.map((m) => <span key={m.name} className={`mate-dot ${m.working ? "working" : "idle"}`} />)}
      </span>
      <span>{working || idle}<span className="strip-word">{working ? " working" : " idle"}</span></span>
    </>);
  };

  const running = () => part("running", "Running", <>
    <span className="running-dot" aria-hidden="true" />
    <span className="strip-word">{counted(s)}</span>
    <span className="strip-total">{s.tasks.length}</span>
  </>);

  return (
    <div className="strip" ref={root}>
      {has.tasks && tasks()}
      {has.mates && teammates()}
      {has.running && running()}
      {on && (
        <div className={`strip-pop strip-pop-${on}`}>
          {on === "tasks" ? <TaskList steps={steps} live={live} />
            : on === "mates" ? <TeammatesList mates={mates!} />
            : <RunningList s={s} picked={() => setOpen(null)} />}
        </div>
      )}
    </div>
  );
});
