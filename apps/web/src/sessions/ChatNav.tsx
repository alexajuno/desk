// A long chat's way back to what you wrote, as ChatGPT's table of contents on the web (29 May 2026): "people get lost
// on which message sent what ... i wanna have a nav back similar to chatgpt web interface" (the user, 15 Nov). On a
// window, a rail on the chat's right edge with a bar per message you typed, the one being read dark, and your messages
// listed while the mouse is on it; on a phone, which has no hover, a button above the composer that opens them as a
// sheet. A click or a tap jumps there, and { and } go to the previous or next one (Frame). A
// compaction is a gap on the rail and a line in the list: Claude knows what came before it only from its summary. The
// picks, with their mockups, are on the issue "Jump back to my earlier messages in a long chat".
import * as stylex from "@stylexjs/stylex";
import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as Pressed, type ReactElement, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { VirtuosoHandle } from "react-virtuoso";
import { FilterField, FloatPill, RailMark } from "luic";
import { keyOf } from "../lib/keys";
import { fold } from "../search/chats";
import { escapeRe } from "../search/settings";
import { GLYPH } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { MenuBox, MenuEmpty, MenuList, MenuName, MenuRow } from "../ui/menu";
import { cls, join, sx } from "../ui/sx";
import { TextField } from "luic";
import { color, motion, radius, shadow, space, type } from "../ui/tokens.stylex";
import type { Item, LiveSession } from "./live";
import { sent, whole } from "./time";

// One of your messages, or a compaction between two of them.
export type Mark = { key: string; text: string; at?: number; compact?: undefined } | { key: string; compact: true; at?: number };
type Yours = Extract<Mark, { text: string }>;
const isYours = (m: Mark): m is Yours => !m.compact;

// ChatGPT shows its table of contents from 5 responses ("Available now for chats with 5+ responses", @ChatGPTapp,
// 29 May 2026, as 9to5Mac quotes it): a shorter chat is read in a scroll or two.
export const FROM = 5;

export function marksOf(items: Item[]): Mark[] {
  const marks: Mark[] = [];
  for (const i of items) {
    if (i.t === "you") marks.push({ key: i.key, text: said(i), at: i.at });
    else if (i.compact && marks.length) marks.push({ key: i.key, compact: true, at: i.at });
  }
  return marks;
}

export const yoursIn = (marks: Mark[]) => marks.filter(isYours).length;

// A message's words on one line, or what it attached when it has none.
function said(i: Item): string {
  const text = (i.text ?? "").replace(/\s+/g, " ").trim();
  if (text) return text;
  if (i.images) return i.images === 1 ? "An image" : `${i.images} images`;
  return i.files?.join(", ") ?? "";
}

const wordsOf = (find: string) => fold(find).split(/\s+/).filter(Boolean);

function holding(marks: Mark[], words: string[]): Mark[] {
  if (!words.length) return marks;
  return marks.filter((m) => {
    if (m.compact) return false;
    const text = fold(m.text);
    return words.every((w) => text.includes(w));
  });
}

const EXCERPT = 400;

function excerpt(text: string, words: string[], room: number): ReactNode {
  if (!words.length) return text;
  const folded = fold(text), phrase = words.join(" ");
  const hits = folded.includes(phrase) ? [phrase] : [...words].sort((a, b) => b.length - a.length);
  const [first, end] = hits.map((w) => [folded.indexOf(w), folded.indexOf(w) + w.length]).sort((a, b) => a[0] - b[0])[0];
  const from = end > room ? Math.max(folded.lastIndexOf(" ", first - room / 2) + 1, first - room) : 0;
  const out: ReactNode[] = from ? ["…"] : [];
  let at = from;
  for (const m of folded.slice(from, from + EXCERPT).matchAll(new RegExp(hits.map(escapeRe).join("|"), "g"))) {
    const start = from + m.index, stop = start + m[0].length;
    out.push(text.slice(at, start), <mark key={start} {...stylex.props(s.mark)}>{text.slice(start, stop)}</mark>);
    at = stop;
  }
  out.push(text.slice(at, from + EXCERPT));
  return out;
}

// A chat's rows as react-virtuoso lists them, by the chat's scroller (Dock.tsx, Conversation): only the rows near the
// view are on the page, so finding one goes by its index here, not by the page. index: each row's place by its key (a
// message's item key, its data-at); yours: the places of your messages, in order.
type Listed = { session: LiveSession; list: VirtuosoHandle; index: Map<string, number>; yours: number[] };
export const listed = new WeakMap<HTMLElement, Listed>();

// The element find gives, once on the page: a row out of it is scrolled to first. The list lands there in two passes,
// on the heights it guessed and then on those it measured once drawn, so the element is taken once its row has come to
// the view's top, or after half a second, where the chat's end keeps it lower.
export function reveal(view: HTMLElement, key: string, find: () => HTMLElement | null, then: (el: HTMLElement) => void) {
  const now = find();
  if (now) return then(now);
  const l = listed.get(view), index = l?.index.get(key);
  if (!l || index === undefined) return;
  l.list.scrollToIndex({ index, align: "start" });
  let frames = 30;
  const look = () => {
    const el = find(), row = el?.closest<HTMLElement>("[data-index]");
    const landed = row && Math.abs(row.getBoundingClientRect().top - view.getBoundingClientRect().top) < 2;
    if (el && (landed || !frames)) then(el);
    else if (frames-- > 0) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

// Where a row's own top is under the view's top: below the gap its box keeps above it (dock.css, .convo-rows).
const topOf = (row: HTMLElement, view: HTMLElement) => (row.firstElementChild ?? row).getBoundingClientRect().top - view.getBoundingClientRect().top;

// The place of the row at a line under the view's top: the last drawn row whose top has come up to it, -1 above the
// first.
function rowAt(view: HTMLElement, line: number): number {
  let at = -1;
  for (const el of view.querySelectorAll<HTMLElement>(".convo-rows [data-index]")) {
    if (topOf(el, view) > line) break;
    at = Number(el.dataset.index);
  }
  return at;
}

// The message being read: the last of yours whose top has come up to the view's top, where a jump leaves it; at the
// chat's end, which may not scroll far enough to bring the last one up, the last one in sight.
function readingIn(view: HTMLElement, marks: Mark[]): string | null {
  const l = listed.get(view);
  if (!l) return null;
  const end = view.scrollHeight - view.scrollTop - view.clientHeight < 4;
  const at = rowAt(view, end ? view.clientHeight * 0.75 : 48);
  const yours = marks.filter(isYours);
  return yours.filter((m) => (l.index.get(m.key) ?? Infinity) <= at).at(-1)?.key ?? yours[0]?.key ?? null;
}

// The chat to one of your messages, under its head, its bubble ringed
// a moment; the keys stay on the conversation.
export function jumpTo(view: HTMLElement, key: string) {
  reveal(view, key, () => view.querySelector<HTMLElement>(`.convo-rows .you[data-at="${CSS.escape(key)}"]`), (msg) => {
    msg.scrollIntoView({ block: "start", behavior: "instant" });
    const bubble = msg.querySelector<HTMLElement>(".you-bubble") ?? msg;
    bubble.classList.remove("brought");
    void bubble.offsetWidth; // a second jump rings it again
    bubble.classList.add("brought");
    view.focus({ preventScroll: true });
  });
}

// } and {: the chat to the next of your messages below the view's top, or the last above it. False at either end.
export function stepMessage(view: HTMLElement, by: 1 | -1): boolean {
  const l = listed.get(view);
  if (!l) return false;
  // Where a jump leaves a message (dock.css, scroll-margin-top), give or take 4px, so a short reply never skips one.
  const line = 16, at = rowAt(view, line + 4);
  const atTop = view.querySelector<HTMLElement>(`.convo-rows [data-index="${at}"]`);
  const above = atTop && topOf(atTop, view) - line < -4 ? at : at - 1;
  const to = by > 0 ? l.yours.find((n) => n > at) : l.yours.filter((n) => n <= above).at(-1);
  if (to === undefined) return false;
  const key = [...l.index].find(([, n]) => n === to)![0];
  jumpTo(view, key);
  return true;
}

// Which of your messages is being read, again on each scroll and as the conversation grows.
function useReading(view: RefObject<HTMLElement | null>, marks: Mark[]): string | null {
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    let frame = 0;
    const look = () => { frame = 0; setAt(readingIn(el, marks)); };
    const later = () => { frame ||= requestAnimationFrame(look); };
    look();
    el.addEventListener("scroll", later, { passive: true });
    const grows = new ResizeObserver(later);
    grows.observe(el.firstElementChild!);
    return () => { el.removeEventListener("scroll", later); grows.disconnect(); cancelAnimationFrame(frame); };
  }, [view, marks]);
  return at;
}

// A bar is 8px tall while the rail, half the chat's height, has room, and down to 4px as a chat grows; past that the
// rail shows the stretch around the message being read, and fades where it is cut.
const PITCH = 8, TIGHT = 4;

export function ChatRail({ view, marks, covered }: { view: RefObject<HTMLDivElement | null>; marks: Mark[]; covered: boolean }) {
  const at = useReading(view, marks);
  const [open, setOpen] = useState(false);
  const shut = useRef(0);
  const held = useRef({ mouse: false, find: false });
  // The list stays while the mouse crosses from the rail to it.
  const hold = (by: "mouse" | "find", on: boolean) => {
    held.current[by] = on;
    clearTimeout(shut.current);
    if (on) setOpen(true);
    else if (!held.current.mouse && !held.current.find) shut.current = window.setTimeout(() => setOpen(false), 150);
  };
  const close = () => {
    held.current.find = false;
    setOpen(false);
    view.current!.focus({ preventScroll: true });
  };
  useEffect(() => () => clearTimeout(shut.current), []);
  // Its height, and its place left of the scrollbar's room, which the chat keeps (dock.css, .dock-scroll): 15 to 16px
  // where scrollbars take room, as Chrome's do on Linux, none where they lie over the page.
  const [room, setRoom] = useState(0);
  const [gutter, setGutter] = useState(0);
  useLayoutEffect(() => {
    const el = view.current!;
    const size = new ResizeObserver(() => { setRoom(el.clientHeight / 2); setGutter(el.offsetWidth - el.clientWidth); });
    size.observe(el);
    return () => size.disconnect();
  }, [view]);

  const now = Math.max(0, marks.findIndex((m) => m.key === at));
  const fit = Math.max(1, Math.floor(room / TIGHT));
  const from = marks.length <= fit ? 0 : Math.min(Math.max(0, now - Math.floor(fit / 2)), marks.length - fit);
  const shown = marks.slice(from, from + fit);
  const pitch = Math.max(TIGHT, Math.min(PITCH, room / marks.length));
  const cutTop = from > 0, cutBottom = from + fit < marks.length;
  const go = (key: string) => { close(); jumpTo(view.current!, key); };
  return (
    <div {...stylex.props(s.nav, covered && s.covered)} style={{ right: gutter }} onMouseEnter={() => hold("mouse", true)} onMouseLeave={() => hold("mouse", false)}>
      {open && <NavList marks={marks} at={at} go={go} close={close} finding={(on) => hold("find", on)} />}
      <div {...stylex.props(s.rail, cutTop && cutBottom ? s.cutBoth : cutTop ? s.cutTop : cutBottom && s.cutBottom)} style={{ "--pitch": `${pitch}px` } as CSSProperties}>
        {shown.map((m) => m.compact
          ? <span key={m.key} {...stylex.props(s.gap)} />
          : <RailMark key={m.key} pitch={pitch} label={m.text} onClick={() => go(m.key)} state={m.key === at ? "on" : marks.indexOf(m) < now ? "read" : "ahead"} />)}
      </div>
    </div>
  );
}

// Your messages listed beside the rail, opened on the one being read.
function NavList({ marks, at, go, close, finding }: { marks: Mark[]; at: string | null; go: (key: string) => void; close: () => void; finding: (on: boolean) => void }) {
  const [find, setFind] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [tall, setTall] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const words = useMemo(() => wordsOf(find), [find]);
  const shown = useMemo(() => holding(marks, words), [marks, words]);
  const yours = shown.filter(isYours), asked = words.join(" ");
  const on = pick ?? (asked ? yours[0]?.key : at);
  useLayoutEffect(() => setTall(list.current!.offsetHeight), []);
  useLayoutEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: asked || pick ? "nearest" : "center" }); }, [asked, pick]);
  const onKeyDown = (e: Pressed) => {
    if (e.nativeEvent.isComposing) return;
    const key = keyOf(e), by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (key === "Escape") close();
    else if (key === "Enter") { if (on && yours.some((m) => m.key === on)) go(on); }
    else if (by) setPick(yours[Math.max(0, Math.min(yours.length - 1, yours.findIndex((m) => m.key === on) + by))]?.key ?? null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <MenuBox xstyle={s.box}>
      <div {...stylex.props(s.listHead)}>
        Your messages
        <span {...stylex.props(s.keys)}><kbd>{"{"}</kbd> <kbd>{"}"}</kbd> previous, next</span>
      </div>
      <FilterField icon={GLYPH.search} xstyle={s.listFind} placeholder="Find a message" aria-label="Find a message" autoComplete="off" spellCheck={false} value={find}
        onChange={(e) => { setFind(e.target.value); setPick(null); }} onKeyDown={onKeyDown}
        onFocus={() => finding(true)} onBlur={(e) => { if (document.activeElement !== e.currentTarget) finding(false); }} />
      <MenuList ref={list} xstyle={[s.list, asked !== "" && dyn.atLeast(tall)]} onMouseDown={(e) => e.preventDefault()}>
        {shown.map((m) => <Row key={m.key} m={m} on={m.key === on} go={go} words={words} menu />)}
        {!shown.length && <MenuEmpty><MenuName>No message of yours has “{find.trim()}”</MenuName></MenuEmpty>}
      </MenuList>
    </MenuBox>
  );
}

function Row({ m, on, go, words, menu = false }: { m: Mark; on: boolean; go: (key: string) => void; words: string[]; menu?: boolean }) {
  const compacted = <>Compacted{m.at ? ` · ${sent(m.at)}` : ""}</>;
  if (m.compact) return menu ? <MenuRow xstyle={[s.compact, s.ruled]}>{compacted}</MenuRow> : <li {...stylex.props(s.sheetRow, s.compact, s.sheetCompact, s.ruled)}>{compacted}</li>;
  const line = (
    <>
      <span {...stylex.props(s.text, on && s.textOn, !menu && s.sheetText)}>{excerpt(m.text, words, menu ? 48 : 80)}</span>
      {m.at ? <time {...stylex.props(s.when, !menu && s.sheetWhen)} title={whole(m.at)}>{sent(m.at)}</time> : null}
    </>
  );
  if (menu) return <MenuRow on={on} xstyle={[s.row, !on && s.hover]} onClick={() => go(m.key)}>{line}</MenuRow>;
  return <li {...sx(on && "on", s.sheetRow, on && s.sheetOn)} onClick={() => go(m.key)}>{line}</li>;
}

// On a phone: a button above the composer, beside Jump to latest, that opens your messages.
export function NavPill({ view, marks }: { view: RefObject<HTMLDivElement | null>; marks: Mark[] }) {
  const at = useReading(view, marks);
  const [open, setOpen] = useState(false);
  return (
    <>
      <FloatPill className="chat-nav-pill" xstyle={s.pill} aria-label="Your messages" onClick={() => setOpen(true)} icon={GLYPH.messages} />
      {open && createPortal(<NavSheet marks={marks} at={at} close={() => setOpen(false)} go={(key) => { setOpen(false); jumpTo(view.current!, key); }} />, document.body)}
    </>
  );
}

// Your messages as a sheet from the bottom, opened on the one being read, two lines each, with Find over them. A swipe
// down on its head, a tap beside it or Esc closes it.
function NavSheet({ marks, at, close, go }: { marks: Mark[]; at: string | null; close: () => void; go: (key: string) => void }) {
  const [find, setFind] = useState("");
  const [drag, setDrag] = useState(0);
  const from = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => { list.current?.querySelector("[aria-selected=true], .on")?.scrollIntoView({ block: "center" }); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", esc, true);
    return () => removeEventListener("keydown", esc, true);
  }, [close]);
  const words = useMemo(() => wordsOf(find), [find]);
  const shown = useMemo(() => holding(marks, words), [marks, words]);
  return (
    <>
      <div {...stylex.props(s.overlay)} onClick={close} />
      <div {...stylex.props(s.sheet)} style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}>
        <div {...stylex.props(s.sheetTop)}
          onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (from.current !== null) setDrag(Math.max(0, e.clientY - from.current)); }}
          onPointerUp={() => { from.current = null; if (drag > 80) close(); else setDrag(0); }}
          onPointerCancel={() => { from.current = null; setDrag(0); }}>
          <div {...stylex.props(s.grab)} />
          <div {...stylex.props(s.sheetHead)}>Your messages</div>
        </div>
        <label {...stylex.props(s.find)}>
          {cloneElement(GLYPH.search as ReactElement<{ className?: string }>, { className: join("glyph", cls(s.findGlyph)) })}
          <TextField xstyle={s.findField} placeholder="Find a message" value={find} onChange={(e) => { setFind(e.target.value); list.current?.scrollTo(0, 0); }} />
        </label>
        <ul ref={list} {...stylex.props(s.sheetList)}>
          {shown.map((m) => <Row key={m.key} m={m} on={m.key === at} go={go} words={words} />)}
          {!shown.length && <li {...stylex.props(s.sheetRow, s.none)}>No message of yours has “{find.trim()}”</li>}
        </ul>
      </div>
    </>
  );
}

const up = stylex.keyframes({ from: { transform: "translateY(100%)" } });
const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

const s = stylex.create({
  nav: {
    position: "absolute",
    right: 0,
    top: "50%",
    zIndex: 3,
    transform: "translateY(-50%)",
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
  },
  covered: { display: "none" },
  rail: { display: "flex", flexDirection: "column", alignItems: "flex-end", paddingBlock: space["--space-6"], paddingInline: space["--space-4"] },
  cutTop: { maskImage: `linear-gradient(to bottom, transparent, ${color["--text-1"]} 32px)` },
  cutBottom: { maskImage: `linear-gradient(to top, transparent, ${color["--text-1"]} 32px)` },
  cutBoth: { maskImage: `linear-gradient(to bottom, transparent, ${color["--text-1"]} 32px, ${color["--text-1"]} calc(100% - 32px), transparent)` },
  gap: { display: "block", height: "calc(var(--pitch) + 4px)" },
  box: { position: "static", width: 440, paddingBottom: space["--space-4"], boxShadow: shadow["--shadow-pop"] },
  listHead: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 34,
    paddingBlock: 0,
    paddingInline: space["--space-12"],
    marginBottom: space["--space-4"],
    borderBottomWidth: "0.5px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-pop"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-2"],
  },
  listFind: { marginInline: space["--space-8"], marginBottom: space["--space-6"], marginTop: space["--space-8"] },
  keys: { marginLeft: "auto", color: color["--text-4"], fontWeight: type["--weight-regular"] },
  list: { maxHeight: "min(60vh, 520px)", overflowY: "auto", scrollbarWidth: "thin", scrollbarColor: "var(--scrollbar) transparent" },
  row: { gap: space["--space-8"], height: { default: 30, [media.phone]: 40 } },
  hover: { backgroundColor: { default: null, ":hover": color["--btn-ghost-hover"] } },
  text: { flex: 1, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: color["--text-2"] },
  textOn: { color: color["--text-1"] },
  mark: { color: color["--text-1"], backgroundColor: "transparent", fontWeight: type["--weight-semibold"] },
  when: { flex: "none", fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-4"] },
  compact: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: { default: 24, [media.phone]: 40 },
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    fontFamily: type["--font"],
    fontSize: 11,
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-4"],
    cursor: "default",
  },
  ruled: {
    "::before": { content: "\"\"", flex: 1, borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-2"] },
    "::after": { content: "\"\"", flex: 1, borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-2"] },
  },
  pill: { position: "absolute", bottom: "calc(100% + 12px)", right: 12, zIndex: 2 },
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 30,
    backgroundColor: color["--overlay"],
    animationName: fade,
    animationDuration: "0.18s",
    animationTimingFunction: "ease",
  },
  sheet: {
    position: "fixed",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 31,
    height: "74%",
    display: "flex",
    flexDirection: "column",
    backgroundColor: color["--bg-pop"],
    borderTopLeftRadius: radius["--radius-bubble"],
    borderTopRightRadius: radius["--radius-bubble"],
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 0,
    boxShadow: `0 0 0 0.5px ${color["--border-pop"]}, ${shadow["--shadow-pop"]}`,
    transitionProperty: "transform",
    transitionDuration: motion["--duration-move"],
    transitionTimingFunction: "ease",
    animationName: up,
    animationDuration: "0.2s",
    animationTimingFunction: "ease",
  },
  sheetTop: { flex: "none", touchAction: "none" },
  grab: { width: 36, height: 4, marginTop: 8, marginInline: "auto", marginBottom: 4, borderRadius: 2, backgroundColor: color["--border-3"] },
  sheetHead: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 36,
    paddingBlock: 0,
    paddingInline: space["--space-16"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  find: { flex: "none", position: "relative", marginTop: 4, marginInline: 12, marginBottom: 8 },
  findGlyph: { position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: color["--text-3"], pointerEvents: "none" },
  findField: { height: 36, paddingLeft: 32, fontSize: type["--font-size-md"] },
  sheetList: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    listStyle: "none",
    margin: 0,
    paddingTop: 0,
    paddingInline: space["--space-6"],
    paddingBottom: "calc(8px + env(safe-area-inset-bottom))",
  },
  sheetRow: { display: "grid", paddingBlock: 9, paddingInline: space["--space-10"], borderRadius: radius["--radius-field"] },
  sheetOn: { backgroundColor: color["--bg-pop-on"] },
  sheetCompact: { height: 24 },
  sheetText: {
    whiteSpace: "normal",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
  },
  sheetWhen: { lineHeight: "18px" },
  none: { display: "block", color: color["--text-3"], fontSize: type["--font-size-sm"] },
});

const dyn = stylex.create({
  atLeast: (height: number) => ({ minHeight: height }),
});
