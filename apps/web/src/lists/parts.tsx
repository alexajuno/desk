// The parts of a list with Linear's Filter and Display options (templates/list.html, desk.js): the top bar's two
// buttons, the filter bar, the groups with their triangles and +, the count the filters hide, the Filter menus and
// the Display options panel. The buttons' icons and the dot on Display, which says the list's display differs from its
// default, are Linear's (measured on linear.app on 16 Oct).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fold, type Priority, type State, type TreeRow } from "../lib/desk";
import { Tree } from "../issues/Tree";
import { GLYPH, PLUS, PrioIcon, StateIcon } from "../ui/icons";
import { closeMenu, menus, openMenu, toggled, type MenuOptions } from "../ui/menu";
import { showTip, tipShownFor } from "../ui/tooltip";
import { ui, type CreatorPreset } from "../store/ui";
import { Board } from "./Board";
import { listView, setFilter, setView, toggleValue } from "./current";
import type { ViewData } from "./view";
import { LiveDot, type Live } from "../ui/LiveDot";
import { Page } from "../ui/Page";
import { GroupHead } from "../ui/Row";
import { Switch } from "../ui/Switch";
import { color, motion, radius, shadow, space, type } from "../ui/tokens.stylex";
import { sx } from "../ui/sx";
import { ViewButton } from "../ui/ViewButton";
import { ViewDot } from "../ui/ViewDot";

const d = stylex.create({
  panel: {
    position: "fixed",
    zIndex: 10,
    width: 300,
    boxSizing: "border-box",
    paddingTop: space["--space-8"],
    paddingInline: space["--space-16"],
    paddingBottom: 0,
    borderRadius: 12,
    backgroundColor: color["--bg-tip"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-tip"],
    boxShadow: shadow["--shadow-keys"],
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-4"],
    height: 32,
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-tip-key"],
  },
  label: { flex: 1 },
  switchRow: { justifyContent: "space-between", cursor: "pointer", userSelect: "none" },
  select: {
    position: "relative",
    minWidth: 116,
    height: 24,
    paddingBlock: 1,
    paddingLeft: space["--space-8"],
    paddingRight: 18,
    borderRadius: radius["--radius-field"],
    justifyContent: "flex-start",
    backgroundColor: { default: color["--bg-dp-select"], ":hover": color["--bg-dp-select-hover"] },
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-dp"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-dp-strong"]}, ${shadow["--shadow-panel"]}`,
    },
    color: { default: color["--text-tip"], ":hover": color["--text-dp-on"] },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: 400,
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-state"]}, ${motion["--duration-state"]}`,
  },
  chev: { position: "absolute", right: 6, top: 9.5 },
  dir: {
    width: 24,
    height: 24,
    padding: 0,
    justifyContent: "center",
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] },
    backgroundPosition: "0px 0px",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  reversed: { transform: "scaleY(-1)" },
  rule: {
    height: "0.5px",
    marginBlock: space["--space-8"],
    marginInline: -16,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    backgroundColor: color["--border-tip"],
  },
  foot: {
    display: "flex",
    justifyContent: "flex-end",
    marginTop: space["--space-8"],
    marginInline: -16,
    marginBottom: 0,
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-12"],
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-tip"],
  },
  reset: {
    height: 24,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] },
    backgroundPosition: "0px 0px",
    color: color["--text-1"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
  },
  layout: { display: "flex", gap: space["--space-6"], marginTop: space["--space-8"], marginInline: space["--space-2"], marginBottom: 18 },
  pick: {
    flex: 1,
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-8"],
    justifyContent: "center",
    backgroundColor: { default: color["--bg-dp-layout"], ":hover": color["--bg-dp-layout-hover"] },
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-dp"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-dp-strong"]}, ${shadow["--shadow-panel"]}`,
    },
    color: { default: color["--text-tip-key"], ":hover": color["--text-tip"] },
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-state"]}, ${motion["--duration-state"]}`,
  },
  picked: {
    backgroundColor: { default: color["--bg-dp-on"], ":hover": color["--bg-dp-on"] },
    boxShadow: { default: `0 0 0 0.5px ${color["--ring-dp-strong"]}`, ":hover": `0 0 0 0.5px ${color["--ring-dp-strong"]}` },
    color: { default: color["--text-dp-on"], ":hover": color["--text-dp-on"] },
  },
  layoutIcon: { width: 14, height: 14, flex: "none" },
});

const f = stylex.create({
  bar: {
    display: "flex", flexWrap: "wrap", alignItems: "center", gap: space["--space-6"], minHeight: 36,
    paddingBlock: space["--space-6"], paddingInline: space["--space-8"], marginTop: 0, marginInline: 0, marginBottom: space["--space-4"],
    borderRadius: radius["--radius-field"], backgroundColor: color["--bg-raised"], fontSize: type["--font-size-xs"],
  },
  boxed: {
    gap: space["--space-4"], minHeight: 0, marginBottom: 0, paddingBlock: space["--space-10"], paddingInline: space["--space-10"],
    borderWidth: "0.5px", borderStyle: "solid", borderColor: color["--border-filter-box"], backgroundColor: color["--bg-filter-box"],
  },
  chip: {
    boxSizing: "border-box", display: "inline-flex", alignItems: "stretch", height: 24,
    borderWidth: "0.5px", borderStyle: "solid", borderColor: color["--ring-btn"], borderRadius: radius["--radius-field"],
    overflow: "hidden", backgroundColor: color["--btn"],
  },
  part: {
    display: "inline-flex", alignItems: "center", gap: space["--space-4"], height: "auto", paddingBlock: 0, paddingInline: space["--space-6"],
    borderWidth: 0, borderStyle: "none", borderColor: "currentcolor", borderRadius: 0,
    backgroundColor: "transparent", backgroundPosition: "0px 0px",
    color: color["--text-2"], fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal",
    whiteSpace: "nowrap",
  },
  cut: { borderLeftWidth: "0.5px", borderLeftStyle: "solid", borderLeftColor: color["--ring-btn"] },
  press: {
    backgroundColor: { default: "transparent", ":hover": color["--btn-hover"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
  },
  quiet: { color: { default: color["--text-3"], ":hover": color["--text-1"] } },
  values: { maxWidth: 240 },
  add: {
    width: 24, height: 24, padding: 0, justifyContent: "center", borderWidth: 0, borderStyle: "none", borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--btn-hover"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
  },
  clear: {
    height: 24, paddingBlock: 0, paddingInline: space["--space-8"], borderWidth: 0, borderStyle: "none", borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "normal",
  },
  clearEnd: { marginLeft: "auto" },
  gone: { display: "none" },
  clearOut: { display: "inline-flex", alignItems: "center", gap: space["--space-6"], color: color["--text-1"], fontSize: type["--font-size-sm"] },
  out: {
    display: "flex", alignItems: "center", justifyContent: "center", gap: space["--space-8"], marginBlock: space["--space-24"], marginInline: 0,
    fontSize: type["--font-size-sm"], color: color["--text-3"],
  },
  outCount: { color: color["--text-1"], fontWeight: type["--weight-medium"] },
  empty: { padding: space["--space-16"], color: color["--text-3"] },
});

export interface Group {
  value: string;
  label: string;
  icon: string | null;
  count: number;
  preset: Record<string, string> | null;
  items: (TreeRow & { context: boolean })[];
}

export interface ListData {
  view: ViewData;
  grouped: boolean;
  groups: Group[];
  hidden: number;
  chips: { name: string; label: string; not: boolean; values: [string, string, string][] }[];
  collapse_key: string;
}

// list.html's glyph: a property's own icon, in a chip or a group header.
function ListGlyph({ name }: { name: string }) {
  if (name === "label") return <span style={{ color: "var(--text-3)", display: "contents" }}>{GLYPH.label}</span>;
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" style={{ color: "var(--text-3)" }}><path d="M2 4.5c0-.83.67-1.5 1.5-1.5h3l1.5 1.5h4.5c.83 0 1.5.67 1.5 1.5v5.5c0 .83-.67 1.5-1.5 1.5h-9C2.67 13 2 12.33 2 11.5v-7z" /></svg>
  );
}

// A chat's state as the dock's dot draws it (sessions/Dock.tsx, Dot): working, waiting for you, idle; closed in grey.
const CHAT_DOT: Record<string, Live> = { working: "working", waiting: "asks", open: "idle", closed: "" };

// An icon by the key the server's views.ts and fields.ts give it: state-running, priority-high,
// chat-working, glyph-folder. In a menu a property's glyph is desk.js's (menu = true);
// in the list it is list.html's.
export function iconOf(key: string | null | undefined, menu = false): ReactNode {
  if (!key) return null;
  const [kind, ...rest] = key.split("-"), v = rest.join("-");
  if (kind === "state") return <StateIcon state={v as State} />;
  if (kind === "priority") return <PrioIcon level={v as Priority} />;
  if (kind === "chat") return <LiveDot state={CHAT_DOT[v] ?? ""} />;
  return menu ? GLYPH[v as keyof typeof GLYPH] ?? null : <ListGlyph name={v} />;
}

export const CROSS = <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M2.97 2.97a.75.75 0 0 1 1.06 0L8 6.94l3.97-3.97a.75.75 0 1 1 1.06 1.06L9.06 8l3.97 3.97a.75.75 0 1 1-1.06 1.06L8 9.06l-3.97 3.97a.75.75 0 0 1-1.06-1.06L6.94 8 2.97 4.03a.75.75 0 0 1 0-1.06z" /></svg>;

type Where = Pick<MenuOptions, "anchor" | "x" | "y">;

// F: the properties, each opening its values. Typing finds values straight away too, as Linear's quick filters do:
// "high", "desk".
export function filterMenu(where: Where) {
  openMenu({
    ...where, filter: "keys", kbd: "F", placeholder: "Add filter…", className: "wide",
    items: (q) => {
      const v = listView.view;
      if (!v) return [];
      const words = fold(q).split(/\s+/).filter(Boolean), hit = (text: string) => words.every((w) => fold(text).includes(w));
      const props = v.fields.filter((f) => hit(f.label)).map((f) => ({ group: 0, icon: iconOf(f.icon, true), label: f.label,
        more: true, run: () => valuesMenu(f.name, where) }));
      if (!words.length) return props;
      const values = v.fields.flatMap((f) => f.values.filter((x) => hit(x.label)).map((x) => ({ group: 1,
        icon: iconOf(x.icon, true), label: x.label, hint: f.label, checked: v.filters[f.name]?.values.includes(x.value),
        run: () => toggleValue(f.name, x.value), toggle: () => toggleValue(f.name, x.value) })));
      return [...props, ...values];
    },
  });
}

// A property's values, each with how many of the list's rows have it; a pick adds it to the filter, or takes it out,
// and its checkbox does the same with the menu left open.
export function valuesMenu(name: string, where: Where) {
  const label = listView.view?.fields.find((x) => x.name === name)?.label ?? name;
  openMenu({
    ...where, filter: "keys", placeholder: `${label}…`, className: "wide",
    items: (q) => {
      const v = listView.view;
      if (!v) return [];
      const on = v.filters[name]?.values ?? [];
      return (v.fields.find((x) => x.name === name)?.values ?? []).filter((x) => fold(x.label).includes(fold(q))).map((x) => ({
        icon: iconOf(x.icon, true), label: x.label, hint: `${x.count} ${v.noun}${x.count === 1 ? "" : "s"}`,
        checked: on.includes(x.value), run: () => toggleValue(name, x.value), toggle: () => toggleValue(name, x.value),
      }));
    },
  });
}

// The top bar's two buttons.
export const Tools = observer(function Tools({ view }: { view: ViewData }) {
  return (
    <>
      <ViewButton hook="filter-open" title="Filter  F" onClick={(e) => { if (!toggled(e.currentTarget)) filterMenu({ anchor: e.currentTarget }); }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M14.25 3a.75.75 0 0 1 0 1.5H1.75a.75.75 0 0 1 0-1.5h12.5ZM4 8a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5A.75.75 0 0 1 4 8Zm2.75 3.5a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 0-1.5h-2.5Z" /></svg>
      </ViewButton>
      <ViewButton hook="display-open" title="Display options  Shift V" onClick={() => listView.setDisplay(!listView.displayOpen)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M7 2.5C8.11933 2.5 9.06613 3.23584 9.38477 4.25H14.75C15.1642 4.25 15.5 4.58579 15.5 5C15.5 5.41421 15.1642 5.75 14.75 5.75H9.38477C9.06613 6.76416 8.11933 7.5 7 7.5C5.88067 7.5 4.93387 6.76416 4.61523 5.75H2.25C1.83579 5.75 1.5 5.41421 1.5 5C1.5 4.58579 1.83579 4.25 2.25 4.25H4.61523C4.93387 3.23584 5.88067 2.5 7 2.5ZM7 4C6.44772 4 6 4.44772 6 5C6 5.55228 6.44772 6 7 6C7.55228 6 8 5.55228 8 5C8 4.44772 7.55228 4 7 4Z" /><path fillRule="evenodd" clipRule="evenodd" d="M10 13.5C8.88067 13.5 7.93387 12.7642 7.61523 11.75H2.25C1.83579 11.75 1.5 11.4142 1.5 11C1.5 10.5858 1.83579 10.25 2.25 10.25H7.61523C7.93387 9.23584 8.88067 8.5 10 8.5C11.1193 8.5 12.0661 9.23584 12.3848 10.25H14.75C15.1642 10.25 15.5 10.5858 15.5 11C15.5 11.4142 15.1642 11.75 14.75 11.75H12.3848C12.0661 12.7642 11.1193 13.5 10 13.5ZM10 12C10.5523 12 11 11.5523 11 11C11 10.4477 10.5523 10 10 10C9.44772 10 9 10.4477 9 11C9 11.5523 9.44772 12 10 12Z" /></svg>
        <ViewDot hidden={view.default} />
      </ViewButton>
      {listView.displayOpen && <DisplayPanel view={view} />}
    </>
  );
});

// Linear's filter bar: a chip per property, as "Priority is High ×", then + and Clear. The operator reads "is" for one
// value, "is either of" for several, and "is not" (linear.app/docs/filters).
export function FilterBar({ list, boxed = false }: { list: Pick<ListData, "chips">; boxed?: boolean }) {
  if (!list.chips.length) return null;
  return (
    <div {...stylex.props(f.bar, boxed && f.boxed)}>
      {list.chips.map((c) => {
        const n = c.values.length, icons = [...new Set(c.values.map((x) => x[2]))].slice(0, 3);
        const plural = ({ status: "statuses", priority: "priorities", from: "senders" } as Record<string, string>)[c.name] ?? `${c.name}s`;
        return (
          <span {...stylex.props(f.chip)} data-name={c.name} key={c.name}>
            <span {...stylex.props(f.part)}>{c.label}</span>
            <button {...stylex.props(f.part, f.cut, f.press, f.quiet)} type="button" title={c.not ? "Change to is" : "Change to is not"}
              onClick={() => setFilter(c.name, { not: !c.not, values: c.values.map((x) => x[0]) })}>{c.not ? "is not" : n > 1 ? "is either of" : "is"}</button>
            <button {...sx("chip-values", f.part, f.cut, f.press, f.values)} type="button" title="Change the values"
              onClick={(e) => { if (!toggled(e.currentTarget)) valuesMenu(c.name, { anchor: e.currentTarget }); }}>
              {icons.map((icon) => <Fragment key={icon}>{iconOf(icon)}</Fragment>)}
              <span>{n < 3 ? c.values.map((x) => x[1]).join(", ") : `${n} ${plural}`}</span>
            </button>
            <button {...stylex.props(f.part, f.cut, f.press, f.quiet)} type="button" title="Remove filter" onClick={() => setFilter(c.name, null)}>{CROSS}</button>
          </span>
        );
      })}
      <button {...stylex.props(f.add)} type="button" title="Add filter  F" onClick={(e) => { if (!toggled(e.currentTarget)) filterMenu({ anchor: e.currentTarget }); }}>{PLUS}</button>
      <button {...stylex.props(f.clear, f.clearEnd, boxed && f.gone)} type="button" onClick={() => clearFilters(list)}>Clear</button>
    </div>
  );
}

const clearFilters = (list: Pick<ListData, "chips">) => setView(Object.fromEntries(list.chips.map((c) => [c.name, null])));

export function FilteredOut({ list, count, noun }: { list: Pick<ListData, "chips">; count: number; noun: string }) {
  return (
    <p {...stylex.props(f.out)}><span {...stylex.props(f.outCount)}>{`${count} ${noun}${count !== 1 ? "s" : ""}`}</span> hidden by filters
      <button {...stylex.props(f.clear, f.clearOut)} type="button" onClick={() => clearFilters(list)}>Clear filters {CROSS}</button>
    </p>
  );
}

export function ListEmpty({ children }: { children: ReactNode }) {
  return <p {...stylex.props(f.empty)}>{children}</p>;
}

// Collapsed groups: the list groups folded on each page, remembered in this browser (localStorage.collapsed,
// { "/issues": ["low"], ... }).
const collapsedOf = (key: string): string[] => JSON.parse(localStorage.collapsed ?? "{}")[key] ?? [];

// A list's folded groups and the triangle's click: Alt folds or opens every group of the list, as Linear's does.
export function useFolded(key: string, values: string[]) {
  const [shut, setShut] = useState(() => collapsedOf(key));
  useEffect(() => setShut(collapsedOf(key)), [key]);
  function toggle(value: string, all: boolean, el: Element) {
    const closing = !shut.includes(value);
    const memory = JSON.parse(localStorage.collapsed ?? "{}"), now = new Set<string>(memory[key]);
    for (const g of all ? values : [value]) closing ? now.add(g) : now.delete(g);
    if (now.size) memory[key] = [...now];
    else delete memory[key];
    localStorage.collapsed = JSON.stringify(memory);
    setShut([...now]);
    const at = ui.focused ? CSS.escape(ui.focused) : null;
    if (at && !document.querySelector(`.item[data-slug="${at}"], .item[data-key="${at}"]`)?.checkVisibility()) ui.focus(null);
    // The key or click hid its tooltip: show the new verb.
    requestAnimationFrame(() => { if (tipShownFor() === el && el.matches(":hover")) showTip(el as HTMLElement); });
  }
  return { shut, toggle };
}

// A list's body: its filter bar, then its groups as rows, or as a board's columns when its Layout is Board.
export function Listing({ list, empty }: { list: ListData; empty: string }) {
  const board = list.view.layout === "board";
  return (
    <Page board={board}>
      <FilterBar list={list} />
      {board ? <Board list={list} empty={empty} /> : <Groups list={list} empty={empty} />}
    </Page>
  );
}

// The groups. On an Issues tab a group's + opens the new issue panel with what the group says (preset). The triangle
// folds a group, Alt+click every group; T does it to the group under the mouse, or the focused row's (Frame's keys
// click this triangle).
export function Groups({ list, empty, here = null }: { list: ListData; empty: string; here?: string | null }) {
  const key = list.collapse_key;
  const { shut, toggle } = useFolded(key, list.groups.map((x) => x.value));
  return (
    <div className="issue-list" data-collapse-key={key}>
      {list.groups.map((g) => {
        const folded = shut.includes(g.value);
        return (
          <Fragment key={g.value}>
            {list.grouped && (
              <GroupHead value={g.value} folded={folded} toggle={(all, el) => toggle(g.value, all, el)} icon={iconOf(g.icon)} label={g.label} count={g.count}
                add={g.preset ? () => ui.openCreator(g.preset as CreatorPreset) : undefined} />
            )}
            <Tree items={g.items} here={here} folded={list.grouped && folded} />
          </Fragment>
        );
      })}
      {!list.groups.length && !list.hidden && <ListEmpty>{empty}</ListEmpty>}
      {list.hidden > 0 && <FilteredOut list={list} count={list.hidden} noun="issue" />}
    </div>
  );
}

// Shift+V: Linear's Display options panel, its rows measured on linear.app (16 Oct): a 300px panel, 12px labels on the
// left, 24px selects on the right, the direction button beside Ordering, a 22x14 switch, and Reset at its foot. Its
// choices are the page's own (views.ts, PAGES): Grouping and Ordering first, the rest under a line. A select's chevron is
// Linear's, copied on 19 Oct.
const SELECT_CHEV = <svg {...stylex.props(d.chev)} width="9" height="5" viewBox="0 0 9 5" fill="currentColor"><path d="M1.915.557a.667.667 0 0 0-.943.943l2.862 2.862a.942.942 0 0 0 1.333 0L8.028 1.5a.667.667 0 0 0-.943-.943L4.5 3.14 1.915.557Z" /></svg>;
// Linear's Direction icon: an arrow beside bars that shorten. Reversed, it flips.
const direction = (reversed: boolean) => (
  <svg {...stylex.props(reversed && d.reversed)} width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M8.23 3.674a.75.75 0 0 1-.961 1.152l-1.77-1.475V14.25a.75.75 0 0 1-1.5 0V3.351L2.23 4.826a.75.75 0 1 1-.96-1.152l3-2.5a.75.75 0 0 1 .96 0z" /><path fillRule="evenodd" clipRule="evenodd" d="M6.999 7.25a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1-.75-.75M6.999 10.25a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75M6.999 13.25a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 0 1.5h-1.5a.75.75 0 0 1-.75-.75" /></svg>
);

// Linear's List and Board icons, on the two buttons at the top of Display options, copied from linear.app (19 Oct):
// four bars, and six blocks in two columns.
const LAYOUT_ICON: Record<string, ReactNode> = {
  list: <svg {...stylex.props(d.layoutIcon)} width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 1.8c0-.28 0-.42.054-.527a.5.5 0 0 1 .219-.218C1.38 1 1.52 1 1.8 1h12.4c.28 0 .42 0 .527.054a.5.5 0 0 1 .218.219C15 1.38 15 1.52 15 1.8v.4c0 .28 0 .42-.055.527a.5.5 0 0 1-.218.219C14.62 3 14.48 3 14.2 3H1.8c-.28 0-.42 0-.527-.054a.5.5 0 0 1-.218-.219C1 2.62 1 2.48 1 2.2v-.4ZM1 13.8c0-.28 0-.42.054-.527a.5.5 0 0 1 .219-.218C1.38 13 1.52 13 1.8 13h12.4c.28 0 .42 0 .527.055a.5.5 0 0 1 .218.218c.055.107.055.247.055.527v.4c0 .28 0 .42-.055.527a.5.5 0 0 1-.218.218C14.62 15 14.48 15 14.2 15H1.8c-.28 0-.42 0-.527-.055a.5.5 0 0 1-.218-.218C1 14.62 1 14.48 1 14.2v-.4ZM1 9.8c0-.28 0-.42.054-.527a.5.5 0 0 1 .219-.218C1.38 9 1.52 9 1.8 9h12.4c.28 0 .42 0 .527.055a.5.5 0 0 1 .218.218C15 9.38 15 9.52 15 9.8v.4c0 .28 0 .42-.055.527a.5.5 0 0 1-.218.218C14.62 11 14.48 11 14.2 11H1.8c-.28 0-.42 0-.527-.055a.5.5 0 0 1-.218-.218C1 10.62 1 10.48 1 10.2v-.4ZM1 5.8c0-.28 0-.42.054-.527a.5.5 0 0 1 .219-.218C1.38 5 1.52 5 1.8 5h12.4c.28 0 .42 0 .527.054a.5.5 0 0 1 .218.219C15 5.38 15 5.52 15 5.8v.4c0 .28 0 .42-.055.527a.5.5 0 0 1-.218.218C14.62 7 14.48 7 14.2 7H1.8c-.28 0-.42 0-.527-.054a.5.5 0 0 1-.218-.219C1 6.62 1 6.48 1 6.2v-.4Z" /></svg>,
  board: <svg {...stylex.props(d.layoutIcon)} width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 2.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C1.76 1 2.04 1 2.6 1h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C7 1.76 7 2.04 7 2.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C6.24 5 5.96 5 5.4 5H2.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C1 4.24 1 3.96 1 3.4v-.8ZM9 2.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C9.76 1 10.04 1 10.6 1h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C15 1.76 15 2.04 15 2.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C14.24 5 13.96 5 13.4 5h-2.8c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C9 4.24 9 3.96 9 3.4v-.8ZM1 7.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C1.76 6 2.04 6 2.6 6h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C7 6.76 7 7.04 7 7.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C6.24 10 5.96 10 5.4 10H2.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C1 9.24 1 8.96 1 8.4v-.8ZM9 7.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C9.76 6 10.04 6 10.6 6h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C15 6.76 15 7.04 15 7.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C14.24 10 13.96 10 13.4 10h-2.8c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C9 9.24 9 8.96 9 8.4v-.8ZM1 12.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C1.76 11 2.04 11 2.6 11h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C7 11.76 7 12.04 7 12.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C6.24 15 5.96 15 5.4 15H2.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C1 14.24 1 13.96 1 13.4v-.8ZM9 12.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C9.76 11 10.04 11 10.6 11h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C15 11.76 15 12.04 15 12.6v.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C14.24 15 13.96 15 13.4 15h-2.8c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C9 14.24 9 13.96 9 13.4v-.8Z" /></svg>,
};

export const DisplayPanel = observer(function DisplayPanel({ view }: { view: ViewData }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const anchor = document.querySelector(".display-open"), box = el.current;
    if (!anchor || !box) return;
    const at = anchor.getBoundingClientRect();
    box.style.top = `${at.bottom + 6}px`;
    box.style.left = `${Math.max(8, at.right - box.offsetWidth)}px`;
  });
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!el.current?.contains(t) && !t.closest(".menu, .display-open")) listView.setDisplay(false);
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, []);
  const row = (o: ViewData["display"][number]) => (
    <div {...stylex.props(d.row)} key={o.key}><span {...stylex.props(d.label)}>{o.label}</span>
      {o.key === "order" && view.reversible && (
        <button {...stylex.props(d.dir)} type="button" title={view.reverse ? "Reversed" : "Reverse the order"}
          onClick={() => setView({ reverse: !view.reverse })}>{direction(view.reverse)}</button>
      )}
      <button {...stylex.props(d.select)} type="button" data-key={o.key} onClick={(e) => {
        if (toggled(e.currentTarget)) return; // a click on the open one closes it
        openMenu({ anchor: e.currentTarget, className: "options", items: () => Object.entries(o.options).map(([value, name]) => ({
          label: name, current: value === view[o.key], run: () => setView({ [o.key]: value }),
        })) });
      }}>{o.options[view[o.key] as string]}{SELECT_CHEV}</button>
    </div>
  );
  const layout = view.display.find((o) => o.key === "layout");
  const first = view.display.filter((o) => o.key === "group" || o.key === "order"), rest = view.display.filter((o) => !first.includes(o) && o !== layout);
  return (
    <div ref={el} {...stylex.props(d.panel)} role="dialog" aria-label="Display options">
      {layout && (
        <div {...stylex.props(d.layout)} role="radiogroup" aria-label="Layout">
          {Object.entries(layout.options).map(([value, name]) => (
            <button key={value} type="button" role="radio" aria-checked={view.layout === value} {...stylex.props(d.pick, view.layout === value && d.picked)}
              title={`${name}  Ctrl B`} onClick={() => setView({ layout: value })}>{LAYOUT_ICON[value]}{name}</button>
          ))}
        </div>
      )}
      {first.map(row)}
      {(rest.length > 0 || view.switches.length > 0) && <hr {...stylex.props(d.rule)} />}
      {rest.map(row)}
      {view.switches.map((w) => (
        <label {...stylex.props(d.row, d.switchRow)} key={w.key}><span {...stylex.props(d.label)}>{w.label}</span>
          <Switch small data-key={w.key} on={view[w.key] === true} change={(on) => setView({ [w.key]: on })} />
        </label>
      ))}
      <footer {...stylex.props(d.foot)}><button {...stylex.props(d.reset)} type="button" onClick={() => setView({ ...view.defaults, reverse: false, ...Object.fromEntries(view.switches.map((w) => [w.key, false])) })}>Reset</button></footer>
    </div>
  );
});

export const closeListMenus = () => { if (menus.current) closeMenu(); listView.setDisplay(false); };
