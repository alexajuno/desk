import * as stylex from "@stylexjs/stylex";
import { cloneElement, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { Go } from "../app/nav";
import { IconButton } from "./IconButton";
import { PLUS, TRIANGLE } from "./icons";
import { join, sx } from "./sx";
import { color, motion, part, radius, shadow, space, type } from "./tokens.stylex";

export type RowProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  hook?: string;
  focus?: boolean;
  selected?: boolean;
  context?: boolean;
  inTree?: boolean;
  nested?: boolean;
  sub?: boolean;
  card?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function Row({ hook, focus, selected, context, inTree, nested, sub, card, xstyle, ...rest }: RowProps) {
  const look = card
    ? [r.row, r.card, focus && r.cardFocus, selected && r.cardSelected]
    : [r.row, inTree && r.inTree, nested && r.nested, sub && r.sub, sub && nested && r.subNested, focus && r.focus,
      selected && (focus ? r.selectedFocus : r.selected), context && r.context];
  return <Go {...rest} {...sx(join("item", hook, focus && "focus", selected && "selected", context && "context"), ...look, stylex.defaultMarker(), xstyle)} />;
}

export function RowIcon({ field, title, dim, blank, onClick, xstyle, children }: { field?: string; title?: string; dim?: boolean; blank?: boolean; onClick?: (e: MouseEvent<HTMLSpanElement>) => void; xstyle?: stylex.StyleXStyles; children?: ReactNode }) {
  return <span {...sx(join("icon", blank && "blank"), r.icon, blank && r.blank, dim && r.dim, xstyle)} data-field={field} title={title} onClick={onClick}>{children}</span>;
}

export function RowTitle({ xstyle, children }: { xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...sx("title", r.title, xstyle)}>{children}</span>;
}

export function RowDate({ dim, xstyle, children }: { dim?: boolean; xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...stylex.props(r.date, dim && r.dim, xstyle)}>{children}</span>;
}

export function Spacer() {
  return <span {...stylex.props(r.spacer)} />;
}

export function TreeList({ nested, folded, children }: { nested?: boolean; folded?: boolean; children: ReactNode }) {
  return <ul {...sx("tree", r.tree, nested && r.treeNested, folded && r.folded)}>{children}</ul>;
}

export function GroupHead({ value, folded, toggle, icon, label, count, add }: {
  value: string; folded: boolean; toggle: (all: boolean, el: Element) => void; icon: ReactNode; label: ReactNode; count: number; add?: () => void;
}) {
  return (
    <div {...sx(join("group", folded && "collapsed"), r.group)} data-group={value}>
      <button {...sx("group-toggle", r.toggle)} type="button" aria-label="Collapse group" aria-expanded={!folded}
        onClick={(e) => toggle(e.altKey, e.currentTarget)}>{cloneElement(TRIANGLE, stylex.props(r.triangle, folded && r.triangleFolded))}</button>
      {icon}{label}<span {...stylex.props(r.count)}>{count}</span>
      {add && <IconButton size="sm" xstyle={r.add} type="button" label="New issue" onClick={add} icon={PLUS} />}
    </div>
  );
}

const r = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    height: part["--row-height"],
    paddingTop: 0,
    paddingRight: space["--space-16"],
    paddingBottom: 0,
    paddingLeft: space["--space-24"],
    textDecorationLine: "none",
    color: color["--text-1"],
    borderRadius: part["--row-radius"],
    fontWeight: part["--row-weight"],
    backgroundColor: { default: null, ":hover": color["--row-hover"] },
  },
  inTree: { position: "relative" },
  nested: { paddingLeft: space["--space-16"] },
  sub: { paddingLeft: space["--space-8"], height: 36 },
  subNested: { paddingLeft: space["--space-10"] },
  focus: { backgroundColor: color["--row-hover"] },
  selected: { backgroundColor: { default: color["--bg-selected"], ":hover": color["--bg-selected-hover"] } },
  selectedFocus: { backgroundColor: color["--bg-selected-hover"] },
  context: { color: color["--text-3"] },
  card: {
    flex: "none",
    flexDirection: "column",
    alignItems: "stretch",
    gap: space["--space-8"],
    height: "auto",
    paddingTop: space["--space-10"],
    paddingRight: space["--space-12"],
    paddingBottom: space["--space-10"],
    paddingLeft: space["--space-12"],
    borderRadius: radius["--radius-field"],
    backgroundColor: { default: color["--bg-card"], ":hover": color["--bg-hover"] },
    boxShadow: shadow["--shadow-card"],
    cursor: { default: "default", ":active": "grabbing" },
  },
  cardFocus: { backgroundColor: color["--bg-hover"] },
  cardSelected: { boxShadow: `inset 0 0 0 1px ${color["--accent"]}, ${shadow["--shadow-card"]}` },
  icon: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
    width: 22,
    height: 22,
    marginBlock: 0,
    marginInline: -3,
    borderRadius: part["--row-icon-radius"],
    cursor: "pointer",
    backgroundColor: { default: null, ":hover": color["--bg-active"] },
  },
  blank: { cursor: "default", backgroundColor: { default: null, ":hover": "transparent" } },
  dim: { opacity: 0.5 },
  title: { fontWeight: type["--weight-medium"], overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  date: { flex: "none", whiteSpace: "nowrap", fontSize: type["--font-size-xs"], color: color["--text-3"], minWidth: 44, textAlign: "right" },
  spacer: { flex: 1 },
  tree: { listStyle: "none", margin: 0, padding: 0 },
  treeNested: { marginLeft: 30, borderLeftWidth: 1, borderLeftStyle: "solid", borderLeftColor: color["--border-3"] },
  folded: { display: "none" },
  group: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: part["--group-height"],
    paddingTop: 0,
    paddingRight: space["--space-12"],
    paddingBottom: 0,
    paddingLeft: space["--space-8"],
    marginTop: part["--group-margin-top"],
    marginInline: 0,
    marginBottom: 0,
    borderRadius: part["--group-radius"],
    backgroundColor: color["--group-bg"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
  },
  count: { color: color["--text-3"], fontWeight: type["--weight-regular"] },
  toggle: {
    boxSizing: "border-box",
    width: 20,
    height: 20,
    padding: 2,
    marginRight: -2,
    justifyContent: "center",
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": "transparent" },
    backgroundPosition: "0px 0px",
    color: { default: color["--group-toggle"], ":hover": color["--text-2"] },
  },
  triangle: { fill: "currentColor", transform: "rotate(90deg)", transitionProperty: "transform", transitionDuration: motion["--duration-state"] },
  triangleFolded: { transform: "none" },
  add: { marginLeft: "auto" },
});
