// An issue's row, and a tree of them (templates/macros.html, row and tree). The row's two icons open the priority and
// status menus; right-click opens its actions; the mouse or J and K put it in focus, as in Linear. A row in a list is
// selected with X, Shift-click or the checkbox its left edge shows under the mouse (selection.tsx); a selected row's
// right-click acts on the whole selection.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { Go } from "../app/nav";
import { CLOSED, type IssueRow, type TreeRow } from "../lib/desk";
import { DueChip, LabelChip, Pill } from "../ui/Chip";
import { PrioIcon, StateIcon } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { space } from "../ui/tokens.stylex";
import { toggled } from "../ui/menu";
import { ui } from "../store/ui";
import { painted } from "./painted";
import { actionsMenu, fieldMenu } from "./menus";
import { SelectBox, selectionMenu, selectTo } from "./selection";
import { hue, labelMenu } from "./labels";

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

// Linear's labels on a row: a pill each, a coloured dot (labels.ts, hue) and the value, project:desk showing as desk with
// its key in the tooltip, so that issues tell apart at a glance ("tags are necessary on issue display, allowing me to
// quickly separate issues to each other", the user, 17 Nov). A click opens the label menu, as Linear's does.
export function LabelChips({ slug, labels }: { slug: string; labels: Record<string, string> }) {
  const all = Object.entries(labels);
  if (!all.length) return null;
  return (
    <span {...stylex.props(s.rowLabels)}>
      {all.map(([k, v]) => (
        <LabelChip key={k} hue={hue(`${k}:${v}`)} title={`${k}:${v}`}
          onClick={(e) => {
            e.preventDefault(); // the row is a link
            if (!toggled(e.currentTarget)) labelMenu([slug], { anchor: e.currentTarget });
          }}>
          {v}
        </LabelChip>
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
            {p.open > 0 && <Pill>{`${p.open} open`}</Pill>}
            {p.due && <DueChip due={p.due} closed={CLOSED.includes(p.state)} at="row" />}
            <span className="spacer" /><LabelChips slug={p.slug} labels={p.labels} /><span className="date">{p.created_short}</span>
          </Row>
          {p.kids.length > 0 && <Tree items={p.kids} context={context} here={here} />}
        </li>
      ))}
    </ul>
  );
}

const s = stylex.create({
  rowLabels: { display: { default: "inline-flex", [media.phone]: "none" }, gap: space["--space-6"], flex: "none" },
});

export const isOpen = (state: string) => !CLOSED.includes(state as never);
