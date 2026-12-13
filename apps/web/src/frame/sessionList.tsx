// A click opens its chat; its × ends the process, which its next message starts again. A closed row keeps its place,
// greyed, saying Closing… then Closed, until the list closes: dropped at once, the list shrank from its top, as it hangs
// from the bar, and slid the next row's × under the mouse (desk issue "Closing a session looks weird with pool
// integration", 16 Nov).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { postJson, reason } from "../api/http";
import { CROSS } from "../lists/parts";
import { openSession } from "../sessions/Dock";
import { frame, type OpenSession } from "../store/frame";
import { issues } from "../store/issues";
import { closeMenu, menus, openMenu, toggled } from "../ui/menu";
import { LiveDot, type Live } from "../ui/LiveDot";
import { sx } from "../ui/sx";
import { color, space, type } from "../ui/tokens.stylex";
import { toast } from "../ui/toast";

const TICK = 5_000;
const HOVER_OPEN = 150;
const HOVER_CLOSE = 300;

export const ordered = (list: OpenSession[]) => [...list].sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

export type Need = "waiting" | "replied" | "working";
export interface Entry { session: string; title: string; issue: string | null; need: Need; at: number | null }

const GROUPS: [Need, string][] = [["waiting", "Waiting for you"], ["replied", "Replied"], ["working", "Working"]];
const DOT: Record<Need, Live> = { waiting: "asks", replied: "replied", working: "working" };

export function needing(): Entry[] {
  const rows = [...issues.inbox.values()]
    .filter((r) => r.session && !r.gone && (r.waits || r.read === null))
    .sort((a, b) => b.at - a.at);
  const all: Entry[] = [
    ...rows.filter((r) => r.waits).map((r) => ({ session: r.session!, title: r.title, issue: r.issue ? r.slug : null, need: "waiting" as const, at: r.at })),
    ...rows.filter((r) => !r.waits).map((r) => ({ session: r.session!, title: r.title, issue: r.issue ? r.slug : null, need: "replied" as const, at: r.at })),
    ...ordered(frame.data?.sessions ?? []).map((s) => ({ session: s.session, title: s.title, issue: s.issue, need: "working" as const, at: s.since })),
  ];
  const seen = new Set<string>();
  return all.filter((e) => !seen.has(e.session) && seen.add(e.session));
}

export const dotOf = (need: Need) => DOT[need];

const isOpen = () => menus.current?.className === "session-list";
let hovered = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const show = (anchor: HTMLElement) => openMenu({ anchor, className: "session-list", items: () => [], render: () => <List /> });

export function openSessions(anchor: HTMLElement | null) {
  clearTimeout(timer);
  const was = isOpen();
  hovered = false;
  if (anchor && !was && !toggled(anchor)) show(anchor);
}

export function enterSessions(anchor: HTMLElement) {
  clearTimeout(timer);
  if (!isOpen()) timer = setTimeout(() => { show(anchor); hovered = true; }, HOVER_OPEN);
}

export function leaveSessions() {
  clearTimeout(timer);
  if (isOpen() && hovered) timer = setTimeout(() => { if (isOpen() && hovered) closeMenu(); }, HOVER_CLOSE);
}

addEventListener("mousedown", (e) => {
  if (hovered && isOpen() && (e.target as Element).closest?.(".sessions-open")) e.stopPropagation();
}, true);

type Phase = "closing" | "closed";
interface Row { e: Entry; phase?: Phase }
interface Gone { e: Entry; phase: Phase; at: number }

const typing = (el: Element | null) => el?.closest?.("input, textarea, select, [contenteditable]");

const List = observer(function List() {
  const [gone, setGone] = useState<ReadonlyMap<string, Gone>>(new Map());
  const [at, setAt] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    const every = setInterval(() => tick((n) => n + 1), TICK);
    return () => clearInterval(every);
  }, []);
  const shown = needing().filter((e) => !gone.has(e.session));
  const rows: Row[] = shown.map((e) => ({ e }));
  for (const g of [...gone.values()].sort((a, b) => a.at - b.at)) rows.splice(Math.min(g.at, rows.length), 0, { e: g.e, phase: g.phase });
  useLayoutEffect(() => void dispatchEvent(new Event("resize")), [rows.length]);
  const open = (e: Entry) => {
    closeMenu();
    openSession(e.session, e.issue);
  };
  const keys = useRef({ rows, at, open });
  keys.current = { rows, at, open };
  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || typing(document.activeElement)) return;
      const { rows, at, open } = keys.current, k = ev.key.toLowerCase();
      const live = rows.filter((r) => !r.phase);
      if (k === "j" || ev.key === "ArrowDown") setAt(Math.min(at + 1, rows.length - 1));
      else if (k === "k" || ev.key === "ArrowUp") setAt(Math.max(at - 1, 0));
      else if (ev.key === "Enter" && rows[at] && !rows[at].phase) open(rows[at].e);
      else if (/^[1-9]$/.test(ev.key) && live[+ev.key - 1]) open(live[+ev.key - 1].e);
      else return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  const close = async (e: Entry) => {
    const place = shown.indexOf(e);
    const mark = (phase: Phase | null) => setGone((g) => {
      const next = new Map(g);
      if (phase) next.set(e.session, { e, phase, at: g.get(e.session)?.at ?? place });
      else next.delete(e.session);
      return next;
    });
    mark("closing");
    const res = await postJson(`/api/sessions/${encodeURIComponent(e.session)}/close`);
    if (!res.ok) {
      mark(null);
      toast(await reason(res));
      return;
    }
    mark("closed");
  };
  let group: Need | null = null;
  return (
    <ul {...stylex.props(l.list)} onMouseEnter={() => clearTimeout(timer)} onMouseLeave={leaveSessions}>
      {rows.map((r, i) => {
        const heading = r.e.need !== group ? GROUPS.find(([need]) => need === r.e.need)![1] : null;
        group = r.e.need;
        return (
          <Fragment key={r.e.session}>
            {heading && <li className="heading" role="presentation">{heading}</li>}
            <Line row={r} on={i === at} hover={() => setAt(i)} open={open} close={close} />
          </Fragment>
        );
      })}
      {!rows.length && <li className="empty">Nothing needs you</li>}
    </ul>
  );
});

function Line({ row, on, hover, open, close }: { row: Row; on: boolean; hover: () => void; open: (e: Entry) => void; close: (e: Entry) => void }) {
  const { e, phase } = row;
  return (
    <li {...sx(on && "on", stylex.defaultMarker())} onMouseMove={hover}
      onClick={() => { if (!phase) open(e); }} title={phase ? "Closed: its next message starts it again" : "Open its chat"}>
      <LiveDot as="i" still state={phase ? "closed" : DOT[e.need]} />
      <span {...stylex.props(l.name, e.need !== "working" && l.unread, Boolean(phase) && l.gone)}>{e.title || "Untitled"}</span>
      <span {...stylex.props(l.age)}>{phase === "closing" ? "Closing…" : phase === "closed" ? "Closed" : e.at === null ? "" : age(e.at)}</span>
      {!phase && e.need === "working" && (
        <button {...stylex.props(l.close)} type="button" title="Close its process; its next message starts it again"
          onClick={(ev) => { ev.stopPropagation(); void close(e); }}>
          {CROSS}
        </button>
      )}
    </li>
  );
}

// How long ago, short: 40s, 12m, 3h, 2d.
export function age(at: number): string {
  const s = Math.max(0, Date.now() / 1000 - at);
  return s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
}

const l = stylex.create({
  list: { maxHeight: "min(480px, 60vh)", overflow: "auto", paddingTop: space["--space-4"] },
  name: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  unread: { fontWeight: type["--weight-semibold"] },
  gone: { color: color["--text-4"] },
  age: { flex: "none", fontSize: type["--font-size-xs"], color: color["--text-4"], fontVariantNumeric: "tabular-nums" },
  close: {
    flex: "none", display: { default: "none", [stylex.when.ancestor(":hover")]: "grid" }, placeItems: "center", width: 22, height: 22,
    marginTop: 0, marginRight: -4, marginBottom: 0, marginLeft: -2, padding: 0,
    borderWidth: 0, borderStyle: "none", borderColor: "currentcolor", borderRadius: 5,
    backgroundColor: { default: "transparent", ":hover": color["--bg-icon-hover"] },
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
});
