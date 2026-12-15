// One menu for every menu, as desk.js's openMenu: the status and priority pickers, the parent, team and
// folder pickers, an issue's actions, the Help menu. Linear's shape, copied from linear.app: a filter on top,
// numbered rows, a tick on the current one.
//
// filter "keys": typing filters, but nothing editable takes focus, so no input method stands between the keys and
//   the menu (the S that opened it gets through for the same reason);
// filter "input": a real text box, for titles and paths typed in any language;
// no filter: a list of actions, picked by arrows, Enter, or a row's own key.
// Keys are read on the window in the capture phase, before any other handler, and Escape's keyup closes the menu
// too, in case its keydown never arrived.
import * as stylex from "@stylexjs/stylex";
import { action, makeObservable, observable, observableRef } from "mobx";
import { observer } from "mobx-react-lite";
import {
  cloneElement, createContext, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type HTMLAttributes, type LiHTMLAttributes, type ReactElement, type ReactNode, type Ref, type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { keyOf } from "../lib/keys";
import { ui } from "../store/ui";
import { CHEVRON, TICK } from "./icons";
import { media } from "./media.stylex";
import { cls, join, sx } from "./sx";
import { color, radius, shadow, space, type } from "./tokens.stylex";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  hint?: string | number;
  num?: number; // picked by its digit, in a menu with a filter
  key?: string; // picked by its letter, in a menu without one
  current?: boolean;
  more?: boolean; // opens another menu
  group?: number; // a divider, or the heading, between groups
  heading?: string;
  sub?: string; // a second line under the label
  marks?: [number, number][]; // the label's words a search found, as ranges of it, drawn bold
  subMarks?: [number, number][]; // the same, in the second line
  checked?: boolean;
  toggle?: () => unknown; // Linear's checkbox at the row's left: ticks it and leaves the menu open
  run?: () => unknown;
  keys?: string[]; // its shortcut as key caps at the row's right, as Linear's command menu shows a team's Ctrl ⇧ 1
}

// The text with the words a search found in <mark>.
function marked(text: string, marks?: [number, number][]): ReactNode {
  if (!marks?.length) return text;
  const out: ReactNode[] = [];
  let at = 0;
  marks.forEach(([start, end], i) => {
    if (start < at) return;
    out.push(text.slice(at, start), <mark key={i}>{text.slice(start, end)}</mark>);
    at = end;
  });
  out.push(text.slice(at));
  return out;
}

export interface MenuOptions {
  anchor?: Element | null;
  x?: number;
  y?: number;
  end?: boolean;
  filter?: "keys" | "input";
  placeholder?: string;
  query?: string;
  kbd?: string;
  className?: string;
  empty?: string;
  items: (query: string) => MenuItem[] | Promise<MenuItem[]>;
  onEnter?: (typed: string) => void;
  onTab?: (item: MenuItem | undefined, setQuery: (text: string) => void, shown: MenuItem[], query: string) => void;
  onActive?: (item: MenuItem) => void;
  onClose?: () => void;
  // A popover of its own in the menu's place, such as the date picker, instead of a list: it keeps the menu's placing,
  // Escape and click outside, and handles its other keys itself. items is then unused.
  render?: () => ReactNode;
  // Linear's command menu (className "command"): centred near the window's top rather than at an anchor, the icon of
  // what it opens before its filter, and a foot whose button, named here, picks the row in focus as Enter does.
  center?: boolean;
  icon?: ReactNode;
  foot?: string;
}

class Menus {
  current: (MenuOptions & { id: number }) | null = null;
  // A mousedown outside closes the menu; the click that follows on the same button must not reopen it.
  justClosed: Element | null = null;
  overSearch = false;
  private count = 0;

  constructor() {
    makeObservable(this, { current: observableRef, overSearch: observable, open: action, close: action, raise: action });
  }

  raise(overSearch: boolean) {
    this.overSearch = overSearch;
  }

  open(o: MenuOptions) {
    this.close();
    this.current = { ...o, id: ++this.count };
  }

  close() {
    const was = this.current;
    if (!was) return;
    this.current = null;
    was.onClose?.();
  }
}

export const menus = new Menus();
// A menu opened from the command menu takes its place and its look, as Linear's swaps its list for the next one
// (search/actions.tsx): centred, and a command menu whatever its own class.
export const openMenu = (o: MenuOptions) => menus.open(o.center && !o.render ? { ...o, className: "command", kbd: undefined } : o);
export const closeMenu = () => menus.close();
// Whether a click on this anchor only closed its own menu, so it must not open it again.
export const toggled = (anchor: Element | null) => anchor !== null && anchor === menus.justClosed;

// A phone's keyboard, which Chrome draws over the page (index.html) and whose box it passes on: the window keeps its
// height under it.
const keyboard = (navigator as Navigator & { virtualKeyboard?: EventTarget & { boundingRect: DOMRect } }).virtualKeyboard;

// Placed under its anchor, or above it when the window has no room below, and kept 8px inside the window, above the
// keyboard while it is up.
function place(box: HTMLElement, o: MenuOptions) {
  const w = box.offsetWidth, h = box.offsetHeight, bottom = innerHeight - (keyboard?.boundingRect.height ?? 0);
  let x = o.x ?? 0, y = o.y ?? 0;
  if (o.anchor?.isConnected) {
    const r = o.anchor.getBoundingClientRect();
    x = o.end ? r.right - w : r.left;
    y = r.bottom + 4;
    if (y + h > bottom - 8) y = Math.max(8, r.top - 4 - h);
  } else if (y + h > bottom - 8) y = Math.max(8, bottom - 8 - h);
  box.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  box.style.top = `${y}px`;
}

// And placed again when the window resizes, or a phone's keyboard comes up for the filter: left where it opened, the
// menu ran under the keyboard (25 Oct).
function usePlacedOnResize(el: RefObject<HTMLDivElement | null>, o: MenuOptions) {
  useEffect(() => {
    if (o.center) return;
    const again = () => { if (el.current) place(el.current, o); };
    addEventListener("resize", again);
    keyboard?.addEventListener("geometrychange", again);
    return () => { removeEventListener("resize", again); keyboard?.removeEventListener("geometrychange", again); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

const typing = (el: Element | null) => el?.closest?.("input, textarea, select, [contenteditable]");

function MenuView({ o }: { o: MenuOptions }) {
  const el = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQueryState] = useState(o.query ?? "");
  const [shown, setShown] = useState<MenuItem[] | null>(null);
  const [at, setAt] = useState(0);
  const state = useRef({ query, shown: [] as MenuItem[], at, asked: 0, composing: false, escDown: false });
  state.current.query = query;
  state.current.shown = shown ?? [];
  state.current.at = at;

  async function load(text: string, first: boolean) {
    const mine = ++state.current.asked;
    const items = await o.items(text);
    if (mine !== state.current.asked || menus.current?.items !== o.items) return;
    setShown(items);
    setAt(first ? Math.max(0, items.findIndex((item) => item.current)) : 0);
  }

  const setQuery = (text: string) => {
    setQueryState(text);
    load(text, false);
  };

  function pick(i: number) {
    const item = state.current.shown[i];
    if (!item?.run) return;
    closeMenu();
    item.run();
  }

  async function tick(i: number) {
    const item = state.current.shown[i], mine = ++state.current.asked;
    await item.toggle?.();
    if (mine !== state.current.asked || menus.current?.items !== o.items) return;
    const items = await o.items(state.current.query);
    setShown(items);
    setAt((now) => Math.min(now, items.length - 1));
  }

  useEffect(() => {
    load(query, true);
    if (o.filter === "input") input.current?.focus();
    else {
      if (typing(document.activeElement)) (document.activeElement as HTMLElement).blur();
      el.current?.focus({ preventScroll: true });
    }
    function onKey(e: KeyboardEvent) {
      const s = state.current, k = keyOf(e);
      if (e.type === "keyup") {
        if (k === "Escape") {
          if (!s.escDown) closeMenu();
          s.escDown = false;
          e.stopImmediatePropagation();
        }
        return;
      }
      if (k === "Escape") s.escDown = true;
      if (o.filter === "input" && (e.isComposing || s.composing)) return; // the input method owns this key
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      let i: number, handled = true;
      if (k === "Escape") closeMenu();
      else if (k === "ArrowDown" || (e.ctrlKey && k === "n")) setAt(Math.max(0, Math.min(s.shown.length - 1, s.at + 1)));
      else if (k === "ArrowUp" || (e.ctrlKey && k === "p")) setAt(Math.max(0, Math.min(s.shown.length - 1, s.at - 1)));
      else if (k === "Enter") {
        if (s.shown[s.at]) pick(s.at);
        else if (o.onEnter) { const typed = s.query; closeMenu(); o.onEnter(typed); }
      }
      else if (k === "Tab") o.onTab?.(s.shown[s.at], setQuery, s.shown, s.query);
      else if (o.filter !== "input" && plain && /^\d$/.test(k) && !s.query && (i = s.shown.findIndex((item) => item.num === +k)) >= 0) pick(i);
      else if (!o.filter && plain && (i = s.shown.findIndex((item) => item.key === k.toLowerCase())) >= 0) pick(i);
      else if (o.filter === "keys" && k === "Backspace") setQuery(s.query.slice(0, -1));
      else if (o.filter === "keys" && plain && k.length === 1) setQuery(s.query + k);
      else handled = false;
      if (handled) e.preventDefault();
      // In a text box the other keys type; elsewhere, no shortcut acts under an open menu.
      if (handled || o.filter !== "input") e.stopImmediatePropagation();
    }
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (shown?.[at]) o.onActive?.(shown[at]);
  }, [shown, at]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (el.current && !o.center) place(el.current, o); // the command menu's CSS places it
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  usePlacedOnResize(el, o);
  useOpenBox(el);

  useLayoutEffect(() => {
    el.current?.querySelector(`li[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const command = isCommand(o);
  const head = o.filter && (
    <div {...stylex.props(s.head, command && s.commandHead)}>
      {o.icon && <span {...stylex.props(command && s.icon)}>{o.icon}</span>}
      {o.filter === "input" ? (
        <input ref={input} {...stylex.props(s.filter, command && s.commandFilter)} type="text" placeholder={o.placeholder} autoComplete="off" value={query}
          onChange={(e) => setQuery(e.target.value)}
          onCompositionStart={() => { state.current.composing = true; }}
          onCompositionEnd={() => { state.current.composing = false; }} />
      ) : (
        <div {...stylex.props(s.filter, s.typed, query ? s.caretAfter : s.caretBefore, command && s.commandFilter, command && s.commandTyped)}
          data-placeholder={o.placeholder}>{query}</div>
      )}
      {o.kbd && <kbd>{o.kbd}</kbd>}
    </div>
  );

  return (
    <MenuBox ref={el} command={command} className={o.className} tabIndex={-1}>
      {head}
      <MenuList
        xstyle={listLooksOf(o.className)}
        onMouseMove={(e) => {
          const li = (e.target as Element).closest("li[data-i]") as HTMLElement | null;
          if (li && +li.dataset.i! !== at) setAt(+li.dataset.i!);
        }}
        onMouseDown={(e) => {
          e.preventDefault(); // keeps focus in the filter
          const li = (e.target as Element).closest("li[data-i]") as HTMLElement | null;
          if (!li || e.button !== 0) return;
          if ((e.target as Element).closest("[role=checkbox]")) tick(+li.dataset.i!);
          else pick(+li.dataset.i!);
        }}
      >
        {shown && <MenuItems items={shown} at={at} empty={o.empty} />}
      </MenuList>
      {o.foot && (
        <MenuFoot>
          <MenuFootButton onMouseDown={(e) => { e.preventDefault(); pick(state.current.at); }}><kbd {...stylex.props(s.kbd, s.footKbd)}>↵</kbd>{o.foot}</MenuFootButton>
        </MenuFoot>
      )}
    </MenuBox>
  );
}

// A popover in the menu's place (MenuOptions.render): under its anchor, kept inside the window, closed by Escape.
function PopView({ o }: { o: MenuOptions }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (keyOf(e) !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown") closeMenu();
    }
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
    };
  }, []);
  useLayoutEffect(() => { if (el.current) place(el.current, o); });
  usePlacedOnResize(el, o);
  useOpenBox(el);
  return <MenuBox ref={el} className={o.className} tabIndex={-1}>{o.render!()}</MenuBox>;
}

let openBox: HTMLElement | null = null;

function useOpenBox(el: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const box = el.current;
    openBox = box;
    return () => { if (openBox === box) openBox = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export const MenuHost = observer(function MenuHost() {
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const open = menus.current;
      const outside = open && !openBox?.contains(e.target as Node);
      menus.justClosed = outside ? open.anchor ?? null : null;
      if (outside) closeMenu();
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, []);
  const o = menus.current;
  const layer = menus.overSearch ? s.overSearch : ui.creator ? s.overCreator : null;
  return o ? createPortal(
    <Layer.Provider value={layer}>{o.render ? <PopView key={o.id} o={o} /> : <MenuView key={o.id} o={o} />}</Layer.Provider>,
    document.body,
  ) : null;
});

const isCommand = (o: MenuOptions) => !!o.className?.split(" ").includes("command");

const Look = createContext(false);
const Layer = createContext<stylex.StyleXStyles | null>(null);

type BoxProps = Omit<HTMLAttributes<HTMLDivElement>, "style"> & { command?: boolean; xstyle?: stylex.StyleXStyles; ref?: Ref<HTMLDivElement> };

export function MenuBox({ command = false, xstyle, className, children, ...rest }: BoxProps) {
  const layer = useContext(Layer);
  return (
    <Look.Provider value={command}>
      <div {...rest} {...sx(join("menu", className), s.box, command && s.commandBox, looksOf(className), xstyle, layer)}>{children}</div>
    </Look.Provider>
  );
}

type ListProps = Omit<HTMLAttributes<HTMLUListElement>, "style"> & { xstyle?: stylex.StyleXStyles; ref?: Ref<HTMLUListElement> };

export function MenuList({ xstyle, className, ...rest }: ListProps) {
  const command = useContext(Look);
  return <ul {...rest} {...sx(className, s.list, command && s.commandList, xstyle)} />;
}

type RowProps = Omit<LiHTMLAttributes<HTMLLIElement>, "style"> & {
  on?: boolean;
  xstyle?: stylex.StyleXStyles;
  style?: { height: number };
  ref?: Ref<HTMLLIElement>;
  "data-i"?: number;
};

export function MenuRow({ on = false, xstyle, className, style, ...rest }: RowProps) {
  const command = useContext(Look);
  const p = sx(className, s.row, on && s.on, command && s.commandRow, command && on && s.commandOn, xstyle);
  return <li {...rest} className={p.className} style={style ? { ...p.style, ...style } : p.style} />;
}

export function MenuItems({ items, at, empty }: { items: MenuItem[]; at: number; empty?: string }) {
  const command = useContext(Look);
  const rows: ReactNode[] = [];
  let group: number | undefined;
  items.forEach((item, i) => {
    const opens = !i || item.group !== group;
    if (opens && item.heading) rows.push(<MenuHeading key={`h${i}`}>{item.heading}</MenuHeading>);
    else if (opens && i) rows.push(<MenuDivider key={`d${i}`} />);
    group = item.group;
    rows.push(
      <MenuRow key={i} on={i === at} data-i={i} style={item.sub ? { height: 44 } : undefined}>
        {item.toggle && <MenuCheck on={i === at} checked={!!item.checked} />}
        {command ? item.icon : tinted(item.icon, s.glyph)}
        <MenuName sub={item.sub && marked(item.sub, item.subMarks)}>{marked(item.label, item.marks)}</MenuName>
        {item.current && MENU_TICK}
        {item.hint !== undefined && <span {...stylex.props(s.shortcut)}>{item.hint}</span>}
        {item.keys && <MenuKeys keys={item.keys} />}
        {item.more && MENU_CHEVRON}
      </MenuRow>,
    );
  });
  if (!items.length) rows.push(<MenuEmpty key="empty">{empty ?? "No match"}</MenuEmpty>);
  return <>{rows}</>;
}

export function MenuHeading({ xstyle, children }: { xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  const command = useContext(Look);
  return <li role="presentation" {...stylex.props(s.row, s.heading, command && s.commandRow, command && s.commandHeading, xstyle)}>{children}</li>;
}

export function MenuDivider() {
  const command = useContext(Look);
  return <li role="separator" {...stylex.props(s.row, s.divider, command && s.commandRow)} />;
}

export function MenuEmpty({ children }: { children: ReactNode }) {
  const command = useContext(Look);
  return <li {...stylex.props(s.row, s.empty, command && s.commandRow, command && s.commandEmpty)}>{children}</li>;
}

export function MenuName({ sub, xstyle, children, ...rest }: Omit<HTMLAttributes<HTMLSpanElement>, "style"> & { sub?: ReactNode; xstyle?: stylex.StyleXStyles }) {
  return <span {...rest} {...stylex.props(s.name, xstyle)}>{children}{sub && <small {...stylex.props(s.sub)}>{sub}</small>}</span>;
}

function MenuCheck({ on, checked }: { on: boolean; checked: boolean }) {
  return (
    <span {...stylex.props(s.check, (on || checked) && s.checkShown, checked && s.checked)} role="checkbox" aria-checked={checked}>
      {checked ? CHECK_TICK : null}
    </span>
  );
}

export function MenuKeys({ keys }: { keys: string[] }) {
  const command = useContext(Look);
  return <span {...stylex.props(command && s.keys)}>{keys.map((k, i) => <kbd key={i} {...stylex.props(command && s.kbd)}>{k}</kbd>)}</span>;
}

export function MenuFoot({ xstyle, children }: { xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <div {...stylex.props(s.foot, xstyle)}>{children}</div>;
}

export function MenuFootButton({ children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "type">) {
  return <button type="button" {...rest} {...stylex.props(s.footButton)}>{children}</button>;
}

export const menuKbd = (...more: stylex.StyleXStyles[]) => stylex.props(s.kbd, ...more);
export const menuFootKbd = () => stylex.props(s.kbd, s.footKbd);

const tinted = (node: ReactNode, style: stylex.StyleXStyles) => {
  if (!isValidElement<{ className?: string }>(node) || typeof node.type !== "string" || !/\bglyph\b/.test(node.props.className ?? "")) return node;
  return cloneElement(node, { className: join(node.props.className, cls(style)) });
};
const withStyle = (node: ReactElement<{ className?: string }>, ...styles: stylex.StyleXStyles[]) =>
  cloneElement(node, { className: join(node.props.className, cls(...styles)) });

const caret = stylex.keyframes({ "50%": { opacity: 0 } });

export const overCreator = () => (ui.creator ? s.overCreator : null);

const s = stylex.create({
  box: {
    position: "absolute",
    zIndex: 10,
    width: 264,
    paddingTop: 0,
    paddingInline: 0,
    paddingBottom: space["--space-4"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-pop"],
    boxShadow: shadow["--shadow-pop"],
    fontSize: type["--font-size-sm"],
    outline: { default: null, ":focus": "none" },
  },
  commandBox: {
    position: "fixed",
    left: "50%",
    top: "13vh",
    transform: "translateX(-50%)",
    zIndex: 30,
    boxSizing: "border-box",
    width: 720,
    maxWidth: "calc(100vw - 32px)",
    paddingBottom: 0,
    overflow: "hidden",
    borderColor: color["--border-tip"],
    borderRadius: 12,
    backgroundColor: color["--bg-tip"],
    boxShadow: shadow["--shadow-modal"],
    color: color["--text-tip"],
  },
  overCreator: { zIndex: 26 },
  overSearch: { zIndex: 31 },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    paddingBlock: 0,
    paddingInline: space["--space-12"],
    marginBottom: space["--space-4"],
    borderBottomWidth: "0.5px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-pop"],
  },
  commandHead: {
    position: "relative",
    display: "block",
    paddingTop: space["--space-6"],
    paddingInline: space["--space-6"],
    paddingBottom: 0,
    marginBottom: 0,
    borderBottomWidth: 0,
    borderBottomStyle: "none",
    borderBottomColor: "currentcolor",
  },
  icon: {
    position: "absolute",
    left: 18,
    top: 18,
    display: "flex",
    color: color["--text-tip"],
    pointerEvents: "none",
  },
  filter: {
    height: 38,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontSize: type["--font-size-sm"],
  },
  typed: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "0%",
    overflow: "hidden",
    lineHeight: "38px",
    whiteSpace: "nowrap",
    color: color["--text-1"],
  },
  caretBefore: {
    "::before": {
      content: '""',
      display: "inline-block",
      width: 1,
      height: 15,
      marginRight: 1,
      verticalAlign: "-3px",
      backgroundColor: color["--text-2"],
      animationName: caret,
      animationDuration: "1.1s",
      animationTimingFunction: "steps(1)",
      animationIterationCount: "infinite",
    },
    "::after": { content: "attr(data-placeholder)", color: color["--text-3"] },
  },
  caretAfter: {
    "::after": {
      content: '""',
      display: "inline-block",
      width: 1,
      height: 15,
      marginRight: 1,
      verticalAlign: "-3px",
      backgroundColor: color["--text-2"],
      animationName: caret,
      animationDuration: "1.1s",
      animationTimingFunction: "steps(1)",
      animationIterationCount: "infinite",
    },
  },
  commandFilter: {
    width: "100%",
    height: 40,
    paddingTop: 11,
    paddingRight: space["--space-12"],
    paddingBottom: 11,
    paddingLeft: 36,
    borderRadius: 12,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: 400,
    lineHeight: "normal",
    color: color["--text-tip"],
    "::placeholder": { color: color["--text-cmd-hint"] },
  },
  commandTyped: { boxSizing: "border-box" },
  list: {
    listStyle: "none",
    margin: 0,
    paddingBlock: 0,
    paddingInline: space["--space-4"],
  },
  commandList: {
    boxSizing: "border-box",
    maxHeight: 369,
    overflow: "auto",
    paddingTop: space["--space-6"],
    paddingRight: 9,
    paddingBottom: 5,
    paddingLeft: space["--space-6"],
    scrollbarWidth: "thin",
    scrollbarColor: "var(--scrollbar) transparent",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-10"],
    height: { default: 32, [media.phone]: 40 },
    margin: 0,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-control"],
    color: color["--text-1"],
    cursor: "pointer",
  },
  on: { backgroundColor: color["--bg-pop-on"] },
  heading: {
    height: 28,
    paddingTop: space["--space-4"],
    paddingInline: space["--space-8"],
    paddingBottom: 0,
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-3"],
    cursor: "default",
  },
  divider: {
    height: "0.5px",
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: space["--space-4"],
    marginInline: -4,
    borderRadius: 0,
    backgroundColor: color["--border-pop"],
    cursor: "default",
  },
  empty: { color: color["--text-3"], cursor: "default" },
  commandRow: {
    position: "relative",
    isolation: "isolate",
    gap: space["--space-8"],
    height: 46,
    paddingBlock: 0,
    paddingInline: space["--space-12"],
    borderRadius: 0,
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontWeight: type["--weight-regular"],
    lineHeight: 1.2,
    color: color["--text-tip"],
  },
  commandOn: {
    color: color["--text-cmd-on"],
    "::before": {
      content: '""',
      position: "absolute",
      inset: "2px 0",
      zIndex: -1,
      borderRadius: radius["--radius-field"],
      backgroundColor: color["--bg-cmd-on"],
    },
  },
  commandHeading: {
    boxSizing: "border-box",
    height: 30,
    paddingTop: space["--space-8"],
    paddingBottom: space["--space-8"],
    paddingInline: space["--space-12"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-tip-key"],
  },
  commandEmpty: { color: color["--text-cmd-hint"] },
  name: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "0%",
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  sub: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontSize: type["--font-size-xs"],
    lineHeight: "16px",
    color: color["--text-3"],
  },
  tick: { width: 14, color: color["--text-1"] },
  check: {
    flex: "none",
    display: "grid",
    placeItems: "center",
    boxSizing: "border-box",
    width: 14,
    height: 14,
    marginRight: -2,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--text-3"],
    borderRadius: 3,
    visibility: "hidden",
    cursor: "pointer",
  },
  checkShown: { visibility: "visible" },
  checked: { borderColor: color["--accent"], backgroundColor: color["--accent"], color: color["--on-accent"] },
  checkTick: { width: 10, height: 10, color: color["--on-accent"] },
  shortcut: { minWidth: 10, fontSize: type["--font-size-xs"], textAlign: "right", color: color["--text-3"] },
  chev: { color: color["--text-3"] },
  glyph: { color: color["--text-3"] },
  keys: { display: "flex", gap: 3 },
  kbd: {
    boxSizing: "border-box",
    minWidth: 20,
    height: 21,
    padding: space["--space-4"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-tip-key"],
    borderRadius: 3,
    fontFamily: type["--font"],
    fontSize: 11,
    fontWeight: type["--weight-regular"],
    lineHeight: "12.1px",
    textAlign: "center",
    color: color["--text-tip-key"],
  },
  footKbd: {
    minWidth: 0,
    height: "auto",
    padding: space["--space-2"],
    borderRadius: radius["--radius-mark"],
    fontWeight: type["--weight-medium"],
  },
  foot: {
    display: "flex",
    alignItems: "center",
    boxSizing: "border-box",
    height: 35,
    paddingBlock: 0,
    paddingInline: space["--space-4"],
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-tip"],
  },
  footButton: {
    gap: space["--space-6"],
    height: 24,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-cmd-on"] },
    backgroundPosition: "0 0",
    color: color["--text-tip"],
  },
});

const looks = stylex.create({
  folders: { width: 360 },
  actions: { width: 224 },
  help: { width: 248 },
  wide: { width: 340 },
  sessionList: { zIndex: 16, width: 600, maxWidth: "calc(100vw - 16px)" },
  changesFilter: { width: "min(480px, calc(100vw - 16px))" },
  modelPanel: { width: 232, paddingBottom: 0 },
  contextCard: { width: 320 },
  options: { width: 160 },
  datePick: {
    width: 304,
    paddingBottom: 0,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-tip"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-tip"],
    boxShadow: shadow["--shadow-keys"],
  },
});

const listLooks = stylex.create({
  folders: { maxHeight: 300, overflow: "auto" },
  actions: { paddingTop: space["--space-4"] },
  wide: { maxHeight: 300, overflow: "auto" },
});

const LOOKS: [string, keyof typeof looks][] = [
  ["folders", "folders"], ["actions", "actions"], ["help", "help"], ["wide", "wide"], ["session-list", "sessionList"],
  ["changes-filter", "changesFilter"], ["model-panel", "modelPanel"], ["context-card", "contextCard"], ["options", "options"], ["date-pick", "datePick"],
];
const words = (name?: string) => name?.split(" ") ?? [];
const looksOf = (name?: string): stylex.StyleXStyles => LOOKS.filter(([word]) => words(name).includes(word)).map(([, key]) => looks[key]) as unknown as stylex.StyleXStyles;
const listLooksOf = (name?: string): stylex.StyleXStyles =>
  (["folders", "actions", "wide"] as const).filter((word) => words(name).includes(word)).map((key) => listLooks[key]) as unknown as stylex.StyleXStyles;

const MENU_TICK = withStyle(TICK, s.tick);
export const menuTick = MENU_TICK;
const CHECK_TICK = withStyle(TICK, s.tick, s.checkTick);
const MENU_CHEVRON = withStyle(CHEVRON, s.chev);
