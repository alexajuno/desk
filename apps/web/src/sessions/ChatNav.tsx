// A long chat's way back to what you wrote, as ChatGPT's table of contents on the web (29 May 2026): "people get lost
// on which message sent what ... i wanna have a nav back similar to chatgpt web interface" (the user, 15 Nov). On a
// window, a rail on the chat's right edge with a bar per message you typed, the one being read dark, and your messages
// listed while the mouse is on it; on a phone, which has no hover, a pill above the composer saying which one you read,
// that opens them as a sheet. A click or a tap jumps there, and { and } go to the previous or next one (Frame). A
// compaction is a gap on the rail and a line in the list: Claude knows what came before it only from its summary. The
// picks, with their mockups, are on the issue "Jump back to my earlier messages in a long chat".
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { GLYPH } from "../ui/icons";
import type { Item } from "./live";
import { sent, whole } from "./time";

// One of your messages, numbered from 1, or a compaction between two of them.
export type Mark = { key: string; n: number; text: string; at?: number; compact?: undefined } | { key: string; compact: true; at?: number };
type Yours = Extract<Mark, { n: number }>;
const isYours = (m: Mark): m is Yours => !m.compact;

// ChatGPT shows its table of contents from 5 responses ("Available now for chats with 5+ responses", @ChatGPTapp,
// 29 May 2026, as 9to5Mac quotes it): a shorter chat is read in a scroll or two.
export const FROM = 5;

export function marksOf(items: Item[]): Mark[] {
  const marks: Mark[] = [];
  let n = 0;
  for (const i of items) {
    if (i.t === "you") marks.push({ key: i.key, n: ++n, text: said(i), at: i.at });
    else if (i.compact && n) marks.push({ key: i.key, compact: true, at: i.at });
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

// Your messages in the chat, as the chat draws them (Dock.tsx, You), each marked with its item's key.
const drawn = (view: HTMLElement) => [...view.querySelectorAll<HTMLElement>(".convo > .you[data-at]")];

// The message being read: the last of yours whose top has come up to the view's top, where a jump leaves it; at the
// chat's end, which may not scroll far enough to bring the last one up, the last one in sight.
function readingIn(view: HTMLElement): string | null {
  const top = view.getBoundingClientRect().top;
  const end = view.scrollHeight - view.scrollTop - view.clientHeight < 4;
  const line = end ? view.clientHeight * 0.75 : 48;
  let at: string | null = null;
  for (const el of drawn(view)) {
    if (el.getBoundingClientRect().top - top > line) break;
    at = el.dataset.at!;
  }
  return at ?? drawn(view)[0]?.dataset.at ?? null;
}

// The chat to one of your messages, under its head as a step's jump leaves one (StepsHalf.tsx, bring), its bubble ringed
// a moment; the keys stay on the conversation.
export function jumpTo(view: HTMLElement, key: string) {
  const msg = view.querySelector<HTMLElement>(`.convo > .you[data-at="${CSS.escape(key)}"]`);
  if (!msg) return;
  msg.scrollIntoView({ block: "start", behavior: "instant" });
  const bubble = msg.querySelector<HTMLElement>(".you-bubble") ?? msg;
  bubble.classList.remove("brought");
  void bubble.offsetWidth; // a second jump rings it again
  bubble.classList.add("brought");
  view.focus({ preventScroll: true });
}

// } and {: the chat to the next of your messages below the view's top, or the last above it. False at either end.
export function stepMessage(view: HTMLElement, by: 1 | -1): boolean {
  const top = view.getBoundingClientRect().top + 16; // where a jump leaves a message (dock.css, scroll-margin-top)
  const els = drawn(view);
  const to = by > 0 ? els.find((el) => el.getBoundingClientRect().top - top > 4) : els.filter((el) => el.getBoundingClientRect().top - top < -4).at(-1);
  if (to) jumpTo(view, to.dataset.at!);
  return Boolean(to);
}

// Which of your messages is being read, again on each scroll and as the conversation grows.
function useReading(view: RefObject<HTMLElement | null>, marks: Mark[]): string | null {
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    let frame = 0;
    const look = () => { frame = 0; setAt(readingIn(el)); };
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

export function ChatRail({ view, marks }: { view: RefObject<HTMLDivElement | null>; marks: Mark[] }) {
  const at = useReading(view, marks);
  const [open, setOpen] = useState(false);
  const shut = useRef(0);
  // The list stays while the mouse crosses from the rail to it.
  const hold = (on: boolean) => {
    clearTimeout(shut.current);
    if (on) setOpen(true);
    else shut.current = window.setTimeout(() => setOpen(false), 150);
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
  const cut = `${from > 0 ? " cut-top" : ""}${from + fit < marks.length ? " cut-bottom" : ""}`;
  const go = (key: string) => { setOpen(false); jumpTo(view.current!, key); };
  return (
    <div className="chat-nav" style={{ right: gutter }} onMouseEnter={() => hold(true)} onMouseLeave={() => hold(false)}>
      {open && <NavList marks={marks} at={at} go={go} />}
      <div className={`chat-rail${cut}`} style={{ "--pitch": `${pitch}px` } as CSSProperties}>
        {shown.map((m) => m.compact
          ? <span key={m.key} className="chat-rail-gap" />
          : <button key={m.key} type="button" aria-label={`Message ${m.n}`} onClick={() => go(m.key)}
            className={`chat-rail-bar${m.key === at ? " on" : marks.indexOf(m) < now ? " read" : ""}`} />)}
      </div>
    </div>
  );
}

// Your messages listed beside the rail, opened on the one being read.
function NavList({ marks, at, go }: { marks: Mark[]; at: string | null; go: (key: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => { list.current?.querySelector(".on")?.scrollIntoView({ block: "center" }); }, []);
  return (
    <div className="menu chat-nav-list">
      <div className="chat-nav-list-head">
        Your messages<span className="count">{yoursIn(marks)}</span>
        <span className="keys"><kbd>{"{"}</kbd> <kbd>{"}"}</kbd> previous, next</span>
      </div>
      <ul ref={list}>{marks.map((m) => <Row key={m.key} m={m} on={m.key === at} go={go} />)}</ul>
    </div>
  );
}

function Row({ m, on, go }: { m: Mark; on: boolean; go: (key: string) => void }) {
  if (m.compact) return <li className="chat-nav-compact">Compacted{m.at ? ` · ${sent(m.at)}` : ""}</li>;
  return (
    <li className={on ? "on" : undefined} onClick={() => go(m.key)}>
      <span className="chat-nav-num">{m.n}</span>
      <span className="chat-nav-text">{m.text}</span>
      {m.at ? <time className="chat-nav-when" title={whole(m.at)}>{sent(m.at)}</time> : null}
    </li>
  );
}

// On a phone: which of your messages you read, of how many, above the composer, beside Jump to latest.
export function NavPill({ view, marks }: { view: RefObject<HTMLDivElement | null>; marks: Mark[] }) {
  const at = useReading(view, marks);
  const [open, setOpen] = useState(false);
  const n = marks.find((m): m is Yours => m.key === at && isYours(m))?.n ?? 1;
  return (
    <>
      <button className="chat-nav-pill" type="button" onClick={() => setOpen(true)}>{GLYPH.messages}{n} of {yoursIn(marks)}</button>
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
  useLayoutEffect(() => { list.current?.querySelector(".on")?.scrollIntoView({ block: "center" }); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", esc, true);
    return () => removeEventListener("keydown", esc, true);
  }, [close]);
  const words = find.trim().toLowerCase();
  const shown = words ? marks.filter((m) => !m.compact && m.text.toLowerCase().includes(words)) : marks;
  return (
    <>
      <div className="chat-nav-overlay" onClick={close} />
      <div className="chat-nav-sheet" style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}>
        <div className="chat-nav-sheet-top"
          onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (from.current !== null) setDrag(Math.max(0, e.clientY - from.current)); }}
          onPointerUp={() => { from.current = null; if (drag > 80) close(); else setDrag(0); }}
          onPointerCancel={() => { from.current = null; setDrag(0); }}>
          <div className="chat-nav-grab" />
          <div className="chat-nav-sheet-head">Your messages<span className="count">{yoursIn(marks)}</span></div>
        </div>
        <label className="chat-nav-find">
          {GLYPH.search}
          <input type="text" placeholder="Find a message" value={find} onChange={(e) => { setFind(e.target.value); list.current?.scrollTo(0, 0); }} />
        </label>
        <ul ref={list}>
          {shown.map((m) => <Row key={m.key} m={m} on={m.key === at} go={go} />)}
          {!shown.length && <li className="chat-nav-none">No message of yours has “{find.trim()}”</li>}
        </ul>
      </div>
    </>
  );
}
