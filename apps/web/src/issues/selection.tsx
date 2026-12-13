// Selecting many issues at once, as Linear's lists do (linear.app/docs/select-issues): X selects the row in focus,
// Shift-click a range from the row last selected, Shift ↑ ↓ grows it a row at a time, Ctrl A takes the whole list, Esc
// clears it. S, P, Ctrl Delete, a selected row's right-click and the bar at the bottom then act on every selected issue.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { setFields, removeMany } from "./actions";
import { parentPicker, valueMenu } from "./menus";
import { labelMenu } from "./labels";
import { ui } from "../store/ui";
import { fieldIcon, GLYPH } from "../ui/icons";
import { openMenu, toggled, type MenuItem, type MenuOptions } from "../ui/menu";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { sx } from "../ui/sx";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";

type Where = Pick<MenuOptions, "anchor" | "x" | "y" | "onClose">;

// The rows a selection takes: issue rows in a list, on screen, but not a parent greyed out only to place a match.
const rows = () => [...document.querySelectorAll<HTMLElement>(".tree .item[data-slug]:not(.context)")].filter((row) => row.checkVisibility());
const keyOf = (row: HTMLElement) => row.dataset.slug!;
const slugsOf = (list: HTMLElement[]) => list.map(keyOf);

export const selectable = (slug: string | null) => Boolean(slug && rows().some((row) => keyOf(row) === slug));

// The selection as it stands on screen, in the list's order; a selected issue the list no longer shows is let go.
export function selection(): string[] {
  const shown = slugsOf(rows()).filter((slug) => ui.selected.has(slug));
  if (shown.length !== ui.selected.size) {
    ui.clearSelection();
    ui.select(shown);
  }
  return shown;
}

// Shift-click: every row from the one last selected to this one; with none selected yet, this one.
export function selectTo(slug: string) {
  const all = slugsOf(rows()), from = ui.anchor ? all.indexOf(ui.anchor) : -1, to = all.indexOf(slug);
  if (from < 0 || to < 0) return ui.toggleSelect(slug);
  ui.select(from < to ? all.slice(from, to + 1) : all.slice(to, from + 1).reverse());
}

export const selectAll = () => ui.select(slugsOf(rows()));

// A row's checkbox, in its left gutter under the mouse, and on every row once one is selected.
export const SelectBox = observer(function SelectBox({ id, selected, nested, sub }: { id: string; selected: boolean; nested?: boolean; sub?: boolean }) {
  return (
    <span {...stylex.props(b.box, nested && b.nested, sub && b.sub, ui.selected.size > 0 && b.shown, selected && b.on)} role="checkbox" aria-checked={selected} aria-label="Select" title="Select  X"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) selectTo(id); else ui.toggleSelect(id); }}>
      <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
    </span>
  );
});

const b = stylex.create({
  box: {
    position: "absolute",
    left: 5,
    top: "50%",
    translate: "0 -50%",
    display: "grid",
    placeItems: "center",
    boxSizing: "border-box",
    width: 14,
    height: 14,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-mark"],
    backgroundColor: color["--bg-panel"],
    color: "transparent",
    cursor: "pointer",
    opacity: { default: 0, [stylex.when.ancestor(":hover")]: 1 },
  },
  nested: { left: 1 },
  sub: { display: "none" },
  shown: { opacity: 1 },
  on: { opacity: 1, borderColor: color["--accent"], backgroundColor: color["--accent"], color: color["--on-accent"] },
  bar: {
    position: "fixed",
    bottom: "calc(var(--status-bar-h) + 16px)",
    left: { default: "calc(var(--side-w) + (100vw - var(--side-w) - 8px) / 2)", "@media (max-width: 900px)": "50%" },
    translate: "-50% 0",
    zIndex: 30,
    display: "flex",
    alignItems: "center",
    gap: space["--space-4"],
    height: 40,
    paddingTop: 0,
    paddingRight: space["--space-6"],
    paddingBottom: 0,
    paddingLeft: 14,
    boxSizing: "border-box",
    backgroundColor: color["--bg-pop"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-card"],
    boxShadow: shadow["--shadow-pop"],
    whiteSpace: "nowrap",
  },
  count: { fontWeight: type["--weight-medium"], color: color["--text-1"] },
  sep: { width: "0.5px", height: 20, marginBlock: 0, marginInline: space["--space-4"], backgroundColor: color["--border-pop"] },
});

// What the selected issues share of a field, or "" when they differ.
function shared(slugs: string[], field: "state" | "priority"): string {
  const values = new Set(slugs.map((slug) => {
    const row = document.querySelector<HTMLElement>(`.tree .item[data-slug="${CSS.escape(slug)}"]`);
    return row?.dataset[field] ?? "";
  }));
  return values.size === 1 ? [...values][0] : "";
}

export function selectionField(field: "state" | "priority", where: Where) {
  const slugs = selection();
  if (slugs.length) valueMenu(field, shared(slugs, field), where, (v) => setFields(slugs, field, v));
}

// A selected row's right-click: the row actions that make sense for many.
export function selectionMenu(where: Where) {
  const slugs = selection();
  if (!slugs.length) return;
  const items: MenuItem[] = [
    { group: 0, icon: fieldIcon("state", shared(slugs, "state") || "backlog"), label: "Status", hint: "S", key: "s", more: true, run: () => selectionField("state", where) },
    { group: 0, icon: fieldIcon("priority", shared(slugs, "priority") || "none"), label: "Priority", hint: "P", key: "p", more: true, run: () => selectionField("priority", where) },
    { group: 0, icon: GLYPH.parent, label: "Set parent…", more: true, run: () => parentPicker(null, "", where, (to) => setFields(slugs, "parent", to)) },
    { group: 0, icon: GLYPH.label, label: "Labels…", more: true, run: () => labelMenu(slugs, where) },
    { group: 1, icon: GLYPH.close, label: "Clear selection", hint: "Esc", run: () => ui.clearSelection() },
    { group: 2, icon: GLYPH.trash, label: `Delete ${slugs.length} issues`, hint: "Ctrl ⌫", run: () => removeMany(slugs) },
  ];
  openMenu({ ...where, className: "actions", items: () => items });
}

// Linear's bulk bar: how many are selected, a way out, and the common changes, floating over the list's foot.
export const SelectionBar = observer(function SelectionBar() {
  const n = ui.selected.size;
  if (!n) return null;
  const open = (run: (where: Where) => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!toggled(e.currentTarget)) run({ anchor: e.currentTarget });
  };
  return (
    <div {...sx("select-bar", b.bar)} role="toolbar" aria-label="Selected issues">
      <span {...stylex.props(b.count)}>{n} selected</span>
      <IconButton type="button" size="sm" round className="select-clear" label="Clear selection" title="Clear selection  Esc" icon={GLYPH.close} onClick={() => ui.clearSelection()} />
      <span {...stylex.props(b.sep)} />
      <Button type="button" size="sm" title="Change status  S" onClick={open((w) => selectionField("state", w))}>{fieldIcon("state", "backlog")}Status</Button>
      <Button type="button" size="sm" title="Change priority  P" onClick={open((w) => selectionField("priority", w))}>{fieldIcon("priority", "none")}Priority</Button>
      <Button type="button" size="sm" title="Set parent" onClick={open((w) => parentPicker(null, "", w, (to) => setFields(selection(), "parent", to)))}>{GLYPH.parent}Parent</Button>
      <Button type="button" size="sm" title="Labels" onClick={open((w) => labelMenu(selection(), w))}>{GLYPH.label}Labels</Button>
      <Button type="button" size="sm" title="Delete  Ctrl ⌫" onClick={() => removeMany(selection())}>{GLYPH.trash}Delete</Button>
    </div>
  );
});
