// A team's or a project's brief, as the company handbook has it: Why, Now and the rest of its sections, each text
// editable where it shows, with a plain "Draft" mark while the user has not confirmed it and a Confirm button that
// removes the draft line. What follows the brief in the description (a team's Notes) stays one editable document under
// it. The page holds one description; this cuts it (brief.ts) and saves the whole again, from the body as it stands.
import { useRef } from "react";
import { Description } from "../editor/Description";
import { joinBrief, splitBrief, type Brief as Parts } from "./brief";

const NOT_SET = "Not set.";

export function Brief({ body, html, drafter, save }: {
  body: string;
  html: string;
  drafter: string; // who writes the brief when there is none: "The chief of staff", "The PO"
  save: (text: string) => Promise<unknown>;
}) {
  const latest = useRef(body);
  latest.current = body;
  const parts = splitBrief(body);
  // A change goes into the body as it stands now, so that a section saved a moment ago is not written back as it was.
  const change = (edit: (b: Parts) => void) => {
    const b = splitBrief(latest.current);
    edit(b);
    return save(joinBrief(b));
  };
  const confirm = () => change((b) => { b.status = null; });

  if (!parts.sections.length)
    return (
      <div className="brief">
        <div className="brief-head"><h3>Brief</h3></div>
        <p className="brief-none">{drafter} has not written a brief yet.</p>
        <h3>Description</h3>
        <Description body={body} html={html} save={(t) => save(t)} />
      </div>
    );
  return (
    <div className="brief">
      <div className="brief-head">
        <h3>Brief</h3>
        {parts.draft && <span className="brief-draft" title={parts.status ?? undefined}>Draft</span>}
        {parts.draft && <button type="button" className="small" title="You have read it: remove the draft line" onClick={confirm}>Confirm</button>}
        {!parts.draft && parts.status && <span className="muted brief-status">{parts.status.replace(/\.$/, "")}</span>}
      </div>
      {parts.draft && parts.status && <p className="brief-status muted">{parts.status}</p>}
      {parts.sections.map((s) => (
        <section key={s.title} className={`brief-sec${s.text === NOT_SET || !s.text ? " unset" : ""}`}>
          <h4>{s.title}</h4>
          <Description body={s.text} html="" save={(t) => change((b) => {
            const at = b.sections.find((x) => x.title === s.title);
            if (at) at.text = t.trim() || NOT_SET;
          })} />
        </section>
      ))}
      {!/^\s*### /.test(parts.rest) && <h3>Notes</h3>}
      <Description body={parts.rest} html={html} save={(t) => change((b) => { b.rest = t; })} />
    </div>
  );
}
