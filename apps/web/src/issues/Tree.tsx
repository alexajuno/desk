// An issue's row, and a tree of them (templates/macros.html, row and tree). The row's two icons open the priority and
// status menus; right-click opens its actions; the mouse or J and K put it in focus, as in Linear. A row in a list is
// selected with X, Shift-click or the checkbox its left edge shows under the mouse (selection.tsx); a selected row's
// right-click acts on the whole selection.
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { Go } from "../app/nav";
import { CLOSED, type IssueRow, type TreeRow } from "../lib/desk";
import { GLYPH, PrioIcon, StateIcon } from "../ui/icons";
import { label, period } from "../lib/periods";
import { toggled } from "../ui/menu";
import { ui } from "../store/ui";
import { painted } from "./painted";
import { actionsMenu, fieldMenu } from "./menus";
import { SelectBox, selectionMenu, selectTo } from "./selection";
import { tagMenu } from "./tags";

export const Row = observer(function Row({ issue, context = false, here = null, children }: { issue: IssueRow; context?: boolean; here?: string | null; children?: ReactNode }) {
  const p = painted(issue);
  const icon = (field: "priority" | "state") => (e: React.MouseEvent) => {
    e.preventDefault(); // the row is a link
    if (!toggled(e.currentTarget)) fieldMenu(p.slug, field, p[field], { anchor: e.currentTarget });
  };
  const selected = ui.selected.has(p.slug);
  return (
    <Go to={`/issue/${p.slug}`} className={`item${context ? " context" : ""}${ui.focused === p.slug ? " focus" : ""}${selected ? " selected" : ""}`}
      data-slug={p.slug} data-state={p.state} data-priority={p.priority} data-parent={p.parent ?? ""}
      onMouseMove={() => { if (ui.focused !== p.slug) ui.focus(p.slug, true); }}
      onClick={(e) => {
        if (!e.shiftKey) return;
        e.preventDefault(); // Linear's Shift-click selects, where a browser opens the link in a window
        selectTo(p.slug);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        ui.focus(p.slug);
        if (selected) selectionMenu({ x: e.clientX, y: e.clientY });
        else actionsMenu(p, { x: e.clientX, y: e.clientY }, here);
      }}>
      <SelectBox id={p.slug} selected={selected} />
      <span className="icon" data-field="priority" title="Change priority  P" onClick={icon("priority")}><PrioIcon level={p.priority} /></span>
      <span className="icon" data-field="state" title="Change status  S" onClick={icon("state")}><StateIcon state={p.state} /></span>
      <span className="title">{p.title}</span>
      {p.state === "waiting" && (
        <>
          <span className="waiting-on" title={`${p.waiting_on || "Waiting"}, since ${p.waiting_since_short}`}>{p.waiting_on || "Waiting"}</span>
          <span className="waiting-for">{p.waited}</span>
        </>
      )}
      {children}
    </Go>
  );
});

// Linear's due date on a row: a calendar icon "red when the issue is due today or overdue, orange when due within a week,
// and gray otherwise" (linear.app/docs/issue-property#due-dates), and on hover how many days are left or have passed.
export function DueChip({ due, closed }: { due: string; closed: boolean }) {
  const d = period(due)?.start;
  if (!d) return null;
  const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
  const tone = closed ? "" : days <= 0 ? " late" : days <= 7 ? " soon" : "";
  const tip = days === 0 ? "Due today" : days > 0 ? `Due in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} overdue`;
  return <span className={`due-chip${tone}`} title={`Due ${label(due)}: ${tip}`}>{GLYPH.calendar}<span>{label(due)}</span></span>;
}

// Linear's labels on a row: a pill each, a coloured dot and the value, project:muse showing as muse with its key in the
// tooltip, so that issues tell apart at a glance ("tags are necessary on issue display, allowing me to quickly separate
// issues to each other", the user, 17 Nov). The dot's colour is one of Linear's label colours, picked by the label's text,
// so a label keeps its colour everywhere. A click opens the label menu, as Linear's does.
const HUES = 8;
function hue(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % HUES;
}

export function LabelChips({ slug, tags }: { slug: string; tags: Record<string, string> }) {
  const all = Object.entries(tags);
  if (!all.length) return null;
  return (
    <span className="row-labels">
      {all.map(([k, v]) => (
        <span key={k} className="label-chip" title={`${k}:${v}`}
          onClick={(e) => {
            e.preventDefault(); // the row is a link
            if (!toggled(e.currentTarget)) tagMenu([slug], { anchor: e.currentTarget });
          }}>
          <span className={`label-dot hue-${hue(`${k}:${v}`)}`} /><span>{v}</span>
        </span>
      ))}
    </span>
  );
}

export function Tree({ items, context = [], here = null }: { items: (TreeRow & { context?: boolean })[]; context?: string[]; here?: string | null }) {
  return (
    <ul className="tree">
      {items.map((p) => (
        <li key={p.slug}>
          <Row issue={p} context={p.context || context.includes(p.slug)} here={here}>
            {p.open > 0 && <span className="pill">{`${p.open} open`}</span>}
            {p.due && <DueChip due={p.due} closed={CLOSED.includes(p.state)} />}
            <span className="spacer" /><LabelChips slug={p.slug} tags={p.tags} /><span className="date">{p.created_short}</span>
          </Row>
          {p.kids.length > 0 && <Tree items={p.kids} context={context} here={here} />}
        </li>
      ))}
    </ul>
  );
}

export const isOpen = (state: string) => !CLOSED.includes(state as never);
