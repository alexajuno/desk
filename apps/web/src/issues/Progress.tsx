// An issue's steps drawn as claude.ai draws a Claude Code session's Progress, cloned from its bundle: "just clone claude
// web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it" (the user, 21 Nov). The
// steps are the session's own task list (api.ts, /api/sessions/:id/tasks): a row a task down one rail, filled as far as
// the step being worked on, the only one with a knob, which pulses while the chat works and says what the step does
// (its activeForm). Done steps before the last two fold into one line. An older issue's tree of steps reads top down as
// one list.
import { useState } from "react";
import type { PlanStep } from "./Steps";

// The done steps that stay in sight above the rest, as claude.ai keeps.
const KEPT = 2;

const flat = (steps: PlanStep[]): PlanStep[] => steps.flatMap((s) => [s, ...flat(s.kids ?? [])]);
const isDone = (s: PlanStep) => s.state === "done";
export const doneOf = (steps: PlanStep[]) => flat(steps).filter(isDone).length;
export const countOf = (steps: PlanStep[]) => flat(steps).length;

// The step being worked on, else the first not done; -1 once all are.
function currentOf(list: PlanStep[]): number {
  const running = list.findIndex((s) => s.state === "running");
  return running >= 0 ? running : list.findIndex((s) => !isDone(s));
}

// What a step says: what it does while it runs, its title otherwise.
const labelOf = (s: PlanStep) => (s.state === "running" && s.active) || s.title;

// How far the rail is filled through each row: whole, to the knob of the step being worked on, or not at all, past the
// last step started. A list all done is filled nowhere: the check at its end says so.
type Walked = "whole" | "toKnob" | "none";
function walkedOf(list: PlanStep[]): Walked[] {
  let last = -1;
  if (!list.every(isDone)) list.forEach((s, n) => { if (s.state !== "todo") last = n; });
  return list.map((s, n) => (n > last ? "none" : n === last && s.state === "running" ? "toKnob" : "whole"));
}

export function Progress({ steps, live }: { steps: PlanStep[]; live: boolean }) {
  const list = flat(steps);
  const [open, setOpen] = useState(false);
  const allDone = list.every(isDone);
  const walked = walkedOf(list);
  const current = currentOf(list);
  let leading = 0;
  while (leading < list.length && isDone(list[leading])) leading++;
  const folded = Math.max(0, leading - KEPT);
  const row = (s: PlanStep, n: number) => (
    <ProgressRow key={`${n}:${s.title}`} s={s} first={n === 0} last={n === list.length - 1} allDone={allDone}
      current={n === current && s.state === "running"} walked={walked[n]} live={live} />
  );
  return (
    <div className="progress">
      {folded > 0 && (
        <button type="button" className="progress-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="progress-rail" aria-hidden="true">{!open && <span className="progress-ticks" />}</span>
          <span className="progress-fold-words">{open ? "Hide earlier steps" : `${folded} earlier ${folded === 1 ? "step" : "steps"}`}</span>
        </button>
      )}
      {folded > 0 && open && <div role="list">{list.slice(0, folded).map(row)}</div>}
      <div role="list">{list.slice(folded).map((s, n) => row(s, folded + n))}</div>
    </div>
  );
}

function ProgressRow({ s, first, last, allDone, current, walked, live }: { s: PlanStep; first: boolean; last: boolean; allDone: boolean;
  current: boolean; walked: Walked; live: boolean }) {
  const finished = allDone && last;
  const tone = isDone(s) && !allDone ? "done" : current ? "current" : "rest";
  return (
    <div role="listitem" className="progress-row" data-tone={tone}>
      <span className="progress-rail" aria-hidden="true">
        <span className={`progress-line${first ? " first" : ""}${last ? " last" : ""}${finished ? " finished" : ""}`}>
          {walked === "whole" && <span className="progress-walked" />}
          {walked === "toKnob" && <span className="progress-walked to-knob" />}
        </span>
        {current && <span className={`progress-knob${live ? " live" : ""}`} />}
        {finished && <span className="progress-check"><CheckFilled /></span>}
      </span>
      <span className={`progress-label${current && live ? " live" : ""}`}>{labelOf(s)}</span>
      <span className="sr-only">, {isDone(s) ? "Done" : s.state === "running" ? (live ? "In progress" : "Stopped") : "Not started"}</span>
    </div>
  );
}

// A step's state as its knob and colour say it, for the line above the composer: what is being worked on, else what
// comes next. None once every step is done.
export function ProgressLine({ steps, live }: { steps: PlanStep[]; live: boolean }) {
  const list = flat(steps);
  const now = list[currentOf(list)];
  if (!now) return null;
  const running = now.state === "running";
  return (
    <div className="progress-now">
      <span className="progress-now-knob" aria-hidden="true"><span className={`progress-knob${running && live ? " live" : ""}`} /></span>
      <span className={`progress-now-label${running && live ? " live" : ""}`}>{running ? labelOf(now) : `Next: ${now.title}`}</span>
      <span className="progress-now-count">{doneOf(steps)} of {countOf(steps)}</span>
    </div>
  );
}

function CheckFilled() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M5 8.2l2 2 4-4.4" fill="none" style={{ stroke: "var(--bg-panel)" }} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
