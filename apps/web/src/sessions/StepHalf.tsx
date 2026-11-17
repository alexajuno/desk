// What a step with no parts holds, under its row in the chat's steps (StepsHalf.tsx): its diagram and its decisions; a
// step written as parts shows them all there, as an issue's page does (issues/Steps.tsx, StepOpen). Until 5 Nov it was a
// view of its own that took the list's place ("click into a step shows the diagram, but there is no button back. and i
// don't think it's a good choice either", the user).
import { useLayoutEffect, useRef, useState } from "react";
import { type PlanStep } from "../issues/Steps";

// A step with no parts: its diagram, then its decisions.
export function StepHeld({ s }: { s: PlanStep }) {
  return (
    <div className="step-half">
      {s.diagram_html && <Pictures all={[s.diagram_html]} now={0} />}
      {s.said_html && <div className="body plan-step-said step-half-said" dangerouslySetInnerHTML={{ __html: s.said_html }} />}
    </div>
  );
}

// A part's pictures, fitted to the list's width, side by side while their words still read, else one under the other, and
// never past the size d2 drew them: a picture larger than the room ran off the list, and each came at its own scale ("the
// diagram was immediately hard to be seen. the sizes are varied", the user, 3 Nov). Only the width fits, as a tall picture
// scrolls with the list: a cap on its height took the words of 878 real pictures from 12px to 9px ("it's genuinely small",
// the user, 5 Nov). The parts of a step share one scale, the smallest any of them needs, so that their words keep one size
// from part to part as you read on, down to SHARED; a part that needs less than that shrinks alone. A click opens a picture
// full size, as any picture does (ui/viewer.ts).
const GAP = 16, EDGE = 2, SHARED = 0.75, READS = 13 / 16;
type Size = { w: number };
type Fit = { scale: number; dir: "row" | "column" };

const Pictures = function Pictures({ all, now }: { all: (string | undefined)[]; now: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const look = () => setRoom(el.clientWidth);
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const html = all[now]!;
  const fits = room ? all.map((p) => (p ? fit(measure(p), room) : null)) : [];
  const own = fits[now];
  const shared = Math.max(SHARED, Math.min(1, ...fits.flatMap((f) => (f ? [f.scale] : []))));
  const scale = own ? Math.min(own.scale, shared) : 1;
  useLayoutEffect(() => {
    const { pics } = measure(html);
    box.current!.querySelectorAll<HTMLElement>(".d2").forEach((d, n) => {
      const pic = pics[n];
      if (pic) d.style.width = `${Math.floor(pic.w * scale) + EDGE}px`;
    });
  }, [html, scale]);
  return <div ref={box} className="step-half-pic body" data-dir={own?.dir ?? "column"} dangerouslySetInnerHTML={{ __html: html }} />;
};

// The size d2 drew each picture of a part at, from its outer svg's viewBox.
const measured = new Map<string, { pics: Size[] }>();
function measure(html: string) {
  let known = measured.get(html);
  if (!known) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const pics = [...doc.querySelectorAll(".d2")].map((d) => {
      const [, , w] = (d.querySelector("svg")?.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
      return { w: w || 1 };
    });
    known = { pics };
    if (measured.size > 200) measured.clear();
    measured.set(html, known);
  }
  return known;
}

// The scale at which a part's pictures fit the room's width, up to the size d2 drew them: side by side while that reads
// at 13px, or draws them no smaller than one under the other, as one picture does, else one under the other.
function fit({ pics }: { pics: Size[] }, room: number): Fit {
  if (!pics.length) return { scale: 1, dir: "column" };
  const n = pics.length;
  const row = (room - GAP * (n - 1) - EDGE * n) / pics.reduce((a, p) => a + p.w, 0);
  const column = (room - EDGE) / Math.max(...pics.map((p) => p.w));
  const best = row >= Math.min(READS, column) ? { scale: row, dir: "row" as const } : { scale: column, dir: "column" as const };
  return { ...best, scale: Math.max(0.05, Math.min(1, best.scale)) };
}
