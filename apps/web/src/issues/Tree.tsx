// An issue's row, and a tree of them (templates/macros.html, row and tree). The row's two icons open the priority and
// status menus; right-click opens its actions; the mouse or J and K put it in focus, as in Linear. A row in a list is
// selected with X, Shift-click or the checkbox its left edge shows under the mouse (selection.tsx); a selected row's
// right-click acts on the whole selection.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { CLOSED, type IssueRow, type TreeRow } from "../lib/desk";
import { DueChip, LabelChip, Pill } from "../ui/Chip";
import { PrioIcon, StateIcon } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { Row as ListRow, RowDate, RowIcon, RowTitle, Spacer, TreeList } from "../ui/Row";
import { color, space, type } from "../ui/tokens.stylex";
import { toggled } from "../ui/menu";
import { ui } from "../store/ui";
import { painted } from "./painted";
import { actionsMenu, fieldMenu } from "./menus";
import { SelectBox, selectionMenu, selectTo } from "./selection";
import { hue, labelMenu } from "./labels";

export const Row = observer(function Row({ issue, context = false, here = null, nested = false, sub = false, children }: { issue: IssueRow; context?: boolean; here?: string | null; nested?: boolean; sub?: boolean; children?: ReactNode }) {
  const p = painted(issue);
  const icon = (field: "priority" | "state") => (e: React.MouseEvent) => {
    e.preventDefault(); // the row is a link
    if (!toggled(e.currentTarget)) fieldMenu(p.slug, field, p[field], { anchor: e.currentTarget });
  };
  const selected = ui.selected.has(p.slug);
  return (
    <ListRow to={`/issue/${p.slug}`} inTree nested={nested} sub={sub} context={context} focus={ui.focused === p.slug} selected={selected}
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
      <SelectBox id={p.slug} selected={selected} nested={nested} sub={sub} />
      <RowIcon field="priority" title="Change priority  P" dim={context} onClick={icon("priority")}><PrioIcon level={p.priority} /></RowIcon>
      <RowIcon field="state" title="Change status  S" dim={context} onClick={icon("state")}><StateIcon state={p.state} /></RowIcon>
      <RowTitle>{p.title}</RowTitle>
      {p.state === "waiting" && (
        <>
          <span {...stylex.props(s.waitingOn)} title={`${p.waiting_on || "Waiting"}, since ${p.waiting_since_short}`}>{p.waiting_on || "Waiting"}</span>
          <span {...stylex.props(s.waitingFor)}>{p.waited}</span>
        </>
      )}
      {children}
    </ListRow>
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

export function Tree({ items, context = [], here = null, nested = false, sub = false, folded = false }: { items: (TreeRow & { context?: boolean })[]; context?: string[]; here?: string | null; nested?: boolean; sub?: boolean; folded?: boolean }) {
  return (
    <TreeList nested={nested} folded={folded}>
      {items.map((p) => {
        const dim = p.context || context.includes(p.slug);
        return (
          <li key={p.slug}>
            <Row issue={p} context={dim} here={here} nested={nested} sub={sub}>
              {p.open > 0 && <Pill xstyle={dim && s.dim}>{`${p.open} open`}</Pill>}
              {p.due && <DueChip due={p.due} closed={CLOSED.includes(p.state)} at="row" />}
              <Spacer /><LabelChips slug={p.slug} labels={p.labels} /><RowDate dim={dim}>{p.created_short}</RowDate>
            </Row>
            {p.kids.length > 0 && <Tree items={p.kids} context={context} here={here} nested sub={sub} />}
          </li>
        );
      })}
    </TreeList>
  );
}

const s = stylex.create({
  rowLabels: { display: { default: "inline-flex", [media.phone]: "none" }, gap: space["--space-6"], flex: "none" },
  waitingOn: {
    flex: "0 1 auto", minWidth: 0, maxWidth: "40%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontSize: type["--font-size-xs"], color: color["--row-waiting"],
  },
  waitingFor: {
    flex: "none", marginLeft: -4, fontSize: type["--font-size-xs"], color: color["--row-waiting"],
    "::before": { content: "\"· \"" },
  },
  dim: { opacity: 0.5 },
});

export const isOpen = (state: string) => !CLOSED.includes(state as never);
