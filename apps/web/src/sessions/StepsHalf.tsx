// An issue's steps in its chat: the list, a tab of the chat (Half.tsx), and one line above the composer saying
// what is being worked on while the list is closed. The list outgrew a card above the composer ("this gonna expand the
// plan card a lot, so the card can't be above the composer anymore", the user, 5 Nov, taking back "i want the steps to be
// displayed right within the chat tab while it's doing, above the composer", 31 Oct). It is where the issue stands at a
// glance, not its story, which the chat tells: a row is a step's status circle and its title alone, with no number, its
// own steps under it as a tree, the part being worked on open and every other folded to its row ("i don't read all the
// steps either", "it's not `calm` at all", "maybe we shouldn't numbering the steps. but instead, can i have a tree like
// structure?", the user, 17 Nov; until then each row carried its number, its note on a line of its own, wrapped, and its
// commit). What a step holds, its note, its commit and what it drew, opens under its row with a click; a part's opens with
// the part, above its steps. A commit opens the Changes. The line only says, since what opens the tab is in the chat's
// head ("having these icons in composer doesn't sound valid", 1 Nov).
import { observer } from "mobx-react-lite";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { dock } from "../store/dock";
import { CHEVRON, StateIcon } from "../ui/icons";
import { isDrawn, isHere, StepOpen, stepNow, stepOpenNow, type PlanStep } from "../issues/Steps";
import { StepHeld } from "./StepHalf";

// Folded or open as its default says, until a click says otherwise; a new default, such as the part now being worked
// on, takes the click back.
function useFold(fallback: boolean): [boolean, () => void] {
  const [mine, setMine] = useState<{ fallback: boolean; open: boolean } | null>(null);
  const open = mine && mine.fallback === fallback ? mine.open : fallback;
  return [open, () => setMine({ fallback, open: !open })];
}

// What is being worked on, or else what comes next, above the composer. Nothing once every step is done.
export function StepsLine({ steps }: { steps: PlanStep[] }) {
  const now = stepNow(steps);
  if (!now) return null;
  return (
    <div className="steps-line">
      <span className="steps-row-icon"><StateIcon state={now.step.state} /></span>
      <span className="steps-line-now">{now.step.title}</span>
      {now.part && <span className="steps-line-at">{now.part} · {now.n} of {now.of}</span>}
    </div>
  );
}

export const StepsHalf = observer(function StepsHalf({ session, steps }: { session: string; steps: PlanStep[] }) {
  const now = stepOpenNow(steps);
  return <div className="steps-half"><StepsRows session={session} steps={steps} now={now} open={dock.rowOpen(session, now)} /></div>;
});

// now: the step being worked on that holds something to read; open: the row open under its title.
type Rows = { session: string; now: string | null; open: string | null };

// lead: what the part these steps are under holds, first in the tree, so that its line runs on from the part's circle.
function StepsRows({ steps, lead, ...rows }: Rows & { steps: PlanStep[]; lead?: ReactNode }) {
  return <ul className="steps-rows">{lead && <li className="steps-lead">{lead}</li>}{steps.map((s, n) => <StepsRow key={n} s={s} {...rows} />)}</ul>;
}

const holds = (s: PlanStep, title: string | null): boolean => (s.kids ?? []).some((k) => k.title === title || holds(k, title));
const hasAny = (s: PlanStep) => Boolean(s.note || s.commit || isDrawn(s));

// A row: a part folds and opens with a click, what it holds showing while it is open; any other step opens what it holds.
function StepsRow({ s, ...rows }: Rows & { s: PlanStep }) {
  const { session, now } = rows;
  const kids = s.kids ?? [];
  const [open, fold] = useFold(s.state === "running" || holds(s, rows.open));
  const held = kids.length ? open && hasAny(s) : rows.open === s.title && hasAny(s);
  const opened = useRef<HTMLDivElement>(null);
  useEffect(() => { if (held && !kids.length) opened.current?.scrollIntoView({ block: "nearest" }); }, [held, kids.length]);
  const pickRow = () => dock.pickRow(session, held ? null : s.title, now);
  const words = (
    <>
      <span className="steps-row-icon"><StateIcon state={s.state} /></span>
      <span className="steps-row-title">{s.title}</span>
    </>
  );
  const foldTitle = open ? "Fold its steps" : "Show its steps";
  const pick = kids.length ? { title: foldTitle, run: fold } : hasAny(s) ? { title: held ? "Hide what it holds" : "Show what it holds", run: pickRow } : null;
  return (
    <li>
      <div className={`steps-row${kids.length ? " part" : ""}${isHere(s) ? " here" : ""}${held ? " open" : ""}${pick ? " can" : ""}`} data-state={s.state}>
        {pick ? <button type="button" className="steps-row-main" title={pick.title} onClick={pick.run}>{words}</button>
          : <div className="steps-row-main">{words}</div>}
        {kids.length > 0 && (
          <span className="steps-row-end">
            {!open && s.state !== "done" && `${kids.filter((k) => k.state === "done").length} of ${kids.length}`}
            <button type="button" className={`steps-row-fold${open ? " open" : ""}`} title={foldTitle} aria-expanded={open} onClick={fold}>{CHEVRON}</button>
          </span>
        )}
      </div>
      {held && !kids.length && <div ref={opened}><Held s={s} session={session} /></div>}
      {kids.length > 0 && open && <StepsRows steps={kids} lead={held && <Held s={s} session={session} />} {...rows} />}
    </li>
  );
}

// What a step holds, under its row: what it drew, its note, and its commit, which opens its diff in Changes.
function Held({ s, session }: { s: PlanStep; session: string }) {
  return (
    <div className="steps-held">
      {isDrawn(s) && (s.parts?.length ? <StepOpen s={s} /> : <StepHeld s={s} />)}
      {s.note && <p className="steps-held-note">{s.note}</p>}
      {s.commit && (
        <p className="steps-held-commit">Its diff
          <button type="button" className="steps-row-commit" title="Its diff, in Changes" onClick={() => dock.setTab(session, "changes")}>{s.commit.slice(0, 7)}</button>
        </p>
      )}
    </div>
  );
}
