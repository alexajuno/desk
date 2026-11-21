// An issue's steps as the issue's page gives them (pages.ts, drawnSteps): its session's task list, which
// Progress.tsx draws; an older issue's steps may still hold what its session drew on them, which the chat shows where
// it was sent (Dock.tsx, StepSent).

// diagram_html and said_html: the step's diagram and decisions, drawn (pages.ts, drawnSteps).
// parts: a step written as parts instead (render.ts, takeParts), each its title, its text and its diagram, drawn.
// commit: the one that ends a build step, from which its diff in Changes is drawn (changes.ts).
export type StepPart = { title: string; text_html?: string; diagram_html?: string };
export type PlanStep = { title: string; state: "todo" | "running" | "waiting" | "done"; note?: string; active?: string; kids?: PlanStep[]; diagram_html?: string; said_html?: string; parts?: StepPart[];
  commit?: string };

export const isDrawn = (s: PlanStep) => Boolean(s.diagram_html || s.said_html || s.parts?.length);
// The step whose diagram the chat's list keeps open by itself: the deepest one running that holds something to read.
export function stepOpenNow(steps: PlanStep[]): string | null {
  const s = steps.find((k) => k.state === "running");
  return s ? stepOpenNow(s.kids ?? []) ?? (isDrawn(s) ? s.title : null) : null;
}
// A part's title as shown, after its number: any number its session wrote before it goes, as "1. The basics" would read
// "1 1. The basics".
export const partTitle = (p: StepPart) => p.title.replace(/^\d+[.):]\s+/, "");

// A step written as parts, read from the top down, as the user reads an explainer: each part its number and title,
// its text, and its diagram under it. Its decisions come last. body: the class its text takes where it is drawn.
export function StepParts({ parts, said, body = "body" }: { parts: StepPart[]; said?: string; body?: string }) {
  return (
    <div className="step-parts">
      {parts.map((p, n) => (
        <section key={n} className="step-part" data-part={n}>
          <h3 className="step-part-title"><span className="step-part-n">{n + 1}</span>{partTitle(p)}</h3>
          {p.text_html && <div className={body} dangerouslySetInnerHTML={{ __html: p.text_html }} />}
          {p.diagram_html && <div className={`${body} step-part-pic`} dangerouslySetInnerHTML={{ __html: p.diagram_html }} />}
        </section>
      ))}
      {said && (
        <section className="step-part step-part-said">
          <h3 className="step-part-title">Decisions</h3>
          <div className={body} dangerouslySetInnerHTML={{ __html: said }} />
        </section>
      )}
    </div>
  );
}
