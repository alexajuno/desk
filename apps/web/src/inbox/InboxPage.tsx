// Linear's Inbox (templates/inbox.html): the notifications on the left, newest first; the one picked (?i=<slug>) opens
// on the right, as the issue's page shows it. Each row is one of the Inbox's rows the app holds (store/issues.ts, the
// server's inbox.ts), the same ones the sidebar counts: a session that did something for you, read or not, until you
// delete it, as Linear's. The app picks and orders them itself (listing.ts), from the rows desk pushes, so the Inbox
// fetches nothing: Filter, Display options and Show unreads only, as an issue list's view, in the address
// (lists/view.ts). The open issue comes the same way: desk pushes its page while it shows (sync/shown.ts). A row's
// issue's status sits where Linear draws who acted, since every row's session would look the same (19 Oct: "there is
// nobody"), then a dot while unread, the issue's title, then what the session did and how long ago. Opening a row
// reads it, for every tab, and so does anything new on it while it is open. With Show unreads only, a row you read
// stays until you leave the Inbox, so that reading never moves the list. The news of a thread a chat follows (a Jira
// ticket, a pull request) comes on the chat's row, the issue's for desk's agent chat. A row may be a chat with no issue,
// one of the user's agents or a bare one (?i=<chat id>), whose chat opens on the right. The top
// bar splits at the list's edge: over the list, "Inbox" with its ⋯ menu, and at the list's right edge Show unreads
// only, Filter and Display options, as Linear's (measured on linear.app on 19 Oct), their keys in actions.ts; the open
// notification's title over the rest.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useSearchParams } from "react-router";
import { Virtuoso } from "react-virtuoso";
import { postJson } from "../api/http";
import { go, Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { IssueView } from "../issues/IssueView";
import { actionsMenu } from "../issues/menus";
import { painted } from "../issues/painted";
import { turnOn } from "../lib/push";
import { HeadStep, openSession, SessionView } from "../sessions/Dock";
import { STATE_NAMES } from "../lib/desk";
import { listView, setView } from "../lists/current";
import { DisplayPanel, filterMenu, FilterBar } from "../lists/parts";
import { addressOf, hasView, lastView, remember } from "../lists/view";
import { issues, type InboxRow, type Issue } from "../store/issues";
import { ui } from "../store/ui";
import { shown } from "../sync/shown";
import { GLYPH, StateIcon } from "../ui/icons";
import { toggled } from "../ui/menu";
import { toast } from "../ui/toast";
import { DISPLAY_ICON, FILTER_ICON, inboxMenu, MORE_ICON, rowHref, UNREADS_ICON } from "./actions";
import { listing } from "./listing";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { Bar, Scroll } from "../ui/Page";
import { ViewDot } from "../ui/ViewDot";
import { media } from "../ui/media.stylex";
import { Row, RowTitle } from "../ui/Row";
import { join, sx } from "../ui/sx";
import { color, part, radius, space, type } from "../ui/tokens.stylex";

// A click on a row with a chat goes into that chat's page, to read, as Enter does but with no cursor in its composer; a
// row with none, or a click that asks for a tab or a window, follows its link ("open the chat page, not stay on the
// inbox", the user, 9 Dec).
function clicked(e: MouseEvent, session: string | null | undefined, slug?: string) {
  if (!session || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openSession(session, slug);
}

// A due date's notifications (the server's pages.ts), which no session sent.
const DEADLINE = new Set(["due soon", "overdue"]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

// When the row's event happened, as Linear's Inbox writes it: now, 5m, 13h, 3d, 2w; and in full on hover.
function ago(at: number): string {
  const seconds = Date.now() / 1000 - at;
  for (const [size, unit] of [[604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]] as const)
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit}`;
  return "now";
}
function dayAndTime(at: number): string {
  const d = new Date(at * 1000);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// What the empty pane says with no notification open, as Linear's: how many are unread, else that none is open.
function emptyLine(rows: InboxRow[], unreads: boolean, filtered: boolean) {
  const count = rows.filter((n) => n.read === null).length;
  if (count) return `${count} unread notification${count === 1 ? "" : "s"}`;
  if (rows.length) return "No notification selected";
  return unreads ? "No unread notifications" : filtered ? "No notifications match" : "No notifications";
}

function NotifyAsk() {
  const [asked, setAsked] = useState(window.Notification?.permission !== "default");
  if (asked) return null;
  return (
    <div {...stylex.props(ib.ask)}>
      <svg {...stylex.props(ib.askIcon)} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11V7.5a4 4 0 0 1 8 0V11l1.25 1.5H2.75L4 11Z" /><path d="M6.5 14.25h3" /></svg>
      <span {...stylex.props(ib.askText)}>Notifications are off</span>
      <Button type="button" size="sm" onClick={async () => { await turnOn().catch((error: Error) => toast(error.message)); setAsked(Notification.permission !== "default"); }}>Turn on</Button>
    </div>
  );
}

export const InboxPage = observer(function InboxPage() {
  const { search } = useLocation();
  const [params] = useSearchParams();
  const i = params.get("i") ?? "";
  // The rows Show unreads only keeps though read: each one it listed unread, since the switch went on in this visit.
  const stay = useRef(new Set<string>()).current;
  // The address's view, else the Inbox's last one, as the other lists open theirs (lists/useList.ts).
  const { rows, view, chips } = listing(issues, (!hasView(search) && lastView("/inbox")) || search.slice(1), i, stay);
  const query = view.query, unreads = view.unread === true;
  if (!unreads) stay.clear();
  else for (const r of rows) if (r.read === null) stay.add(r.id);
  // The address says the view drawn, and the Filter menus read it (lists/current.ts).
  const drawn = JSON.stringify(view);
  useEffect(() => {
    listView.set("/inbox", view);
    remember("/inbox", query);
    const address = addressOf("/inbox", query, view.keep);
    if (address !== location.pathname + location.search) go(address, { replace: true });
  }, [drawn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => listView.clear(), []);

  // The row open on the right: a chat. desk is chat first (8 Nov: "on selecting noti or
  // inbox, just open the chat directly instead of issue first"), so an issue's row opens its session's chat too; its page
  // opens only for a row with no session. Once the pane shows a chat it stays on it while the chat's row moves: a chat's
  // row turns into its issue's once the chat files one.
  const here = i ? [...issues.inbox.values()].find((r) => r.slug === i) : undefined;
  const kept = useRef(new Map<string, string>()).current; // the chat each row's pane showed, by the row's slug
  const talk = here?.session ?? kept.get(i);
  if (talk) kept.set(i, talk);
  const chat = talk ? [...issues.inbox.values()].find((r) => r.session === talk) : undefined;
  useEffect(() => {
    if (here || !chat) return;
    kept.set(chat.slug, talk!);
    go(rowHref(query, chat.slug), { replace: true });
  }, [here, chat?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const isIssue = issues.bySlug.has(i);
  useEffect(() => shown.show(isIssue ? i : null), [i, isIssue]);
  useEffect(() => () => shown.show(null), []);
  const open = isIssue ? shown.page : null, waiting = isIssue && shown.of !== i;
  useSplash(waiting);
  // Opening a row reads it, and anything new on it while it is open: as the server's inbox.ts reads a slug's rows.
  const unreadHere = [...issues.inbox.values()].filter((r) => r.slug === i && r.read === null).map((r) => r.id).join(" ");
  useEffect(() => { if (unreadHere) void postJson("/api/inbox/read", { keys: unreadHere.split(" ") }); }, [unreadHere]);

  const pane = useRef<HTMLDivElement>(null);
  // The list's rows are drawn only near the view, by react-virtuoso in the list's own scroller (18 Nov: an Inbox of 1400
  // rows drew them all, as a chat did, Dock.tsx). J, K and Backspace step from a row to its neighbour, which stays drawn.
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const shownRows = rows.filter((n) => !n.issue || issues.bySlug.has(n.slug));
  useEffect(() => { document.title = "Inbox · desk"; }, []);
  // The open issue's pane starts at its top for each notification, and keeps its place while the same one redraws.
  useLayoutEffect(() => { pane.current?.scrollTo(0, 0); }, [open?.issue.slug]);
  const p = open && painted(open.issue);
  const showing = Boolean(talk || open);
  return (
    <>
      <Bar split
        crumb={<>
          <span {...stylex.props(ib.head)}>
            <Go {...stylex.props(ib.name)} to={rowHref(query, "")}>Inbox</Go>
            <IconButton round xstyle={[ib.tool, ib.more]} type="button" label="Notification actions"
              onClick={(e) => { if (!toggled(e.currentTarget)) inboxMenu(e.currentTarget); }} icon={MORE_ICON} />
            <span {...stylex.props(ib.tools)}>
              <IconButton round on={unreads} xstyle={ib.tool} type="button" aria-pressed={unreads}
                label={unreads ? "Show read" : "Show unreads only"}
                onClick={() => setView({ unread: !unreads })} icon={UNREADS_ICON} />
              <IconButton round className="filter-open" xstyle={ib.tool} type="button" label="Add filter" title="Filter  F"
                onClick={(e) => { if (!toggled(e.currentTarget)) filterMenu({ anchor: e.currentTarget }); }} icon={FILTER_ICON} />
              <IconButton round className="display-open" xstyle={ib.tool} type="button" label="Display options" title="Display options  Shift V"
                onClick={() => listView.setDisplay(!listView.displayOpen)} icon={<>{DISPLAY_ICON}<ViewDot hidden={view.default} /></>} />
              {listView.displayOpen && <DisplayPanel view={view} />}
            </span>
          </span>
          {(p || chat) && <><span {...stylex.props(ib.sep)}>›</span><span {...stylex.props(ib.crumb)}>{p ? p.title : chat!.agent ? `${chat!.agent}: ${chat!.title}` : chat!.title}</span></>}
        </>}
        tools={p && (
          <>
            {/* An issue's chat open here has no head of its own: its Go or Approve sits here, as in the chat's head. */}
            {talk && open?.issue.slug === i && <HeadStep data={open} inInbox />}
            <button className="more" title="Actions" onClick={(e) => { if (!toggled(e.currentTarget)) actionsMenu(p, { anchor: e.currentTarget }, p.slug); }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" /></svg>
            </button>
          </>
        )}
      />
      <Scroll clip={issues.seq >= 0}>
        {issues.seq >= 0 && (
          <div {...stylex.props(ib.inbox)}>
            <div {...sx("inbox-list", ib.list, showing && ib.away)} ref={setList}>
              <NotifyAsk />
              {chips.length > 0 && <div {...stylex.props(ib.filters)}><FilterBar list={{ chips }} boxed /></div>}
              {list && shownRows.length > 0 && (
                <Virtuoso customScrollParent={list} data={shownRows} computeItemKey={(_, n) => n.id} increaseViewportBy={400}
                  itemContent={(_, n) => {
                    if (!n.issue) return <ChatRow n={n} open={i === n.slug} query={query} />;
                    return <IssueNotice n={n} issue={issues.bySlug.get(n.slug)!} open={i} query={query} />;
                  }} />
              )}
            </div>
            <div {...sx(join("inbox-open", talk && "chat-open"), ib.open, Boolean(talk) && ib.chat, !showing && ib.away)} data-keep-scroll="same" ref={pane}>
              {talk ? <SessionView key={talk} id={talk} /> : open ? <IssueView data={open} inInbox /> : !waiting && (
                <div {...stylex.props(ib.empty)}>
                  {/* Linear's empty Inbox drawing, its strokes in desk's own text colours */}
                  <svg width="98" height="100" viewBox="0 0 78 80" fill="none" aria-hidden="true">
                    <path style={{ stroke: "var(--text-3)" }} strokeWidth="1.5" d="M10.4 9.11A10 10 0 0 1 20.22 1h37.56a10 10 0 0 1 9.82 8.11l8.11 42.2a10 10 0 0 1-9.82 11.9H54.7a6.36 6.36 0 0 0-5.65 3.45 6.36 6.36 0 0 1-5.66 3.45H34.6a6.36 6.36 0 0 1-5.66-3.45 6.36 6.36 0 0 0-5.65-3.46H12.1a10 10 0 0 1-9.8-11.89l8.11-42.2Z" />
                    <path style={{ stroke: "var(--text-2)" }} strokeWidth="1.5" d="M14.3 9.03a5 5 0 0 1 4.91-4.08H58.8a5 5 0 0 1 4.91 4.08l8.07 43.22a6 6 0 0 1-5.9 7.1H52.76a5.72 5.72 0 0 0-5.24 3.41 5.72 5.72 0 0 1-5.23 3.42h-6.58a5.72 5.72 0 0 1-5.23-3.42 5.72 5.72 0 0 0-5.24-3.4h-13.1a6 6 0 0 1-5.9-7.1L14.3 9.02Z" />
                    <path style={{ stroke: "var(--text-3)" }} strokeWidth="1.5" d="m2.36 55.6 3.2 14.06A12 12 0 0 0 17.26 79h43.48a12 12 0 0 0 11.7-9.34l3.2-14.06" />
                  </svg>
                  <span>{emptyLine(rows, unreads, chips.length > 0)}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </Scroll>
    </>
  );
});

// An issue's row: its status, with a badge for what it asks of you, a dot while unread, its title as the issue has it
// now, then what its session did and how long ago. The open row has no dot: anything new on it is read as it comes
// (InboxPage), and the dot would show only while that is written.
const IssueNotice = observer(function IssueNotice({ n, issue, open, query }: { n: InboxRow; issue: Issue; open: string | null; query: string }) {
  return (
    <Row hook={join("inbox-row", (n.read !== null || n.slug === open) && "read")} selected={n.slug === open} focus={ui.focused === n.slug} xstyle={ib.row}
      to={rowHref(query, n.slug)} title={issue.title} data-slug={n.slug} data-state={issue.state} data-priority={issue.priority} data-parent={issue.parent ?? ""} data-row-key={n.id} data-waits={n.waits}
      onMouseMove={() => { if (ui.focused !== n.slug) ui.focus(n.slug, true); }}
      onClick={(e) => clicked(e, n.session, n.slug)}
      onContextMenu={(e) => { e.preventDefault(); ui.focus(n.slug); actionsMenu(issue, { x: e.clientX, y: e.clientY }, open); }}>
      <span {...sx("avatar status", ib.avatar, ib.status)} aria-label={STATE_NAMES[issue.state]}><StateIcon state={issue.state} />
        <span {...stylex.props(ib.badge)}>
          {DEADLINE.has(n.why) ? cloneElement(GLYPH.calendar, sx("glyph", ib.badgeIcon)) : n.kind === "review"
            ? <svg {...stylex.props(ib.badgeIcon)} width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
            : <svg {...stylex.props(ib.badgeIcon)} width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c3.6 0 6.5 2.4 6.5 5.4S11.6 12.8 8 12.8c-.6 0-1.2-.1-1.8-.2L3 14.1c-.4.2-.8-.2-.7-.6l.6-2.4C2 10.1 1.5 8.8 1.5 7.4 1.5 4.4 4.4 2 8 2z" /></svg>}
        </span>
      </span>
      <Lines read={n.read !== null || n.slug === open} title={issue.title} says={DEADLINE.has(n.why) || n.source ? n.says : `Session ${n.says}`} at={n.at} />
    </Row>
  );
});

// A chat's row, one with no issue: what it said, unread until you open it, which opens its chat on the right. It is no
// issue, so it has no status, and the issue keys pass it by. An agent shows its initial, a bare chat a speech bubble.
const ChatRow = observer(function ChatRow({ n, open, query }: { n: InboxRow; open: boolean; query: string }) {
  const agent = n.agent;
  return (
    <Row hook={join("inbox-row", (n.read !== null || open) && "read")} selected={open} focus={ui.focused === n.slug} xstyle={ib.row}
      to={rowHref(query, n.slug)} title={n.title} data-key={n.slug} data-session={n.session ?? ""} data-row-key={n.id} data-waits={n.waits}
      onMouseMove={() => { if (ui.focused !== n.slug) ui.focus(n.slug, true); }}
      onClick={(e) => clicked(e, n.session)}>
      {agent
        ? <span {...stylex.props(ib.avatar, ib.agent)} aria-label={agent}>{agent.slice(0, 1).toUpperCase()}</span>
        : <span {...stylex.props(ib.avatar)} aria-label="Chat"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c3.6 0 6.5 2.4 6.5 5.4S11.6 12.8 8 12.8c-.6 0-1.2-.1-1.8-.2L3 14.1c-.4.2-.8-.2-.7-.6l.6-2.4C2 10.1 1.5 8.8 1.5 7.4 1.5 4.4 4.4 2 8 2z" /></svg></span>}
      <Lines read={n.read !== null || open} title={n.title} says={n.source ? n.says : `${agent ?? "Chat"} ${n.says}`} at={n.at} />
    </Row>
  );
});

function Lines({ read, title, says, at }: { read: boolean; title: string; says: string; at: number }) {
  return (
    <span {...stylex.props(ib.lines)}>
      <span {...stylex.props(ib.line)}><span {...stylex.props(ib.dot, read && ib.gone)} aria-label="Unread" /><RowTitle xstyle={[ib.title, read && ib.titleRead]}>{title}</RowTitle></span>
      <span {...stylex.props(ib.line, ib.sub)}><span {...stylex.props(ib.says)}>{says}</span><span {...stylex.props(ib.age)} title={dayAndTime(at)}>{ago(at)}</span></span>
    </span>
  );
}

const NARROW = "@media (max-width: 769px)";

const ib = stylex.create({
  head: {
    flex: "none", display: "flex", alignItems: "center", gap: space["--space-6"], boxSizing: "border-box",
    width: { default: "calc(var(--inbox-list) - 8px)", [NARROW]: "auto" },
  },
  name: {
    textDecorationLine: "none",
    color: { default: color["--text-2"], ":hover": color["--text-1"], [NARROW]: { default: color["--text-3"], ":hover": color["--text-1"] } },
    fontFamily: type["--font-title"],
    fontSize: part["--bar-title-size"],
    fontWeight: part["--bar-title-weight"],
    letterSpacing: part["--bar-title-spacing"],
  },
  tool: { position: "relative" },
  more: { marginLeft: space["--space-4"] },
  tools: {
    display: "flex", alignItems: "center", gap: space["--space-6"],
    marginTop: 0, marginRight: { default: 19, [NARROW]: 0 }, marginBottom: 0, marginLeft: { default: "auto", [NARROW]: 0 },
  },
  sep: { color: color["--text-4"], display: { default: "none", [NARROW]: "inline" } },
  crumb: {
    fontFamily: type["--font-title"], fontSize: part["--bar-title-size"], fontWeight: part["--bar-title-weight"], letterSpacing: part["--bar-title-spacing"],
    minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
  },
  inbox: { display: "grid", gridTemplateColumns: { default: "var(--inbox-list) minmax(0, 1fr)", [NARROW]: "minmax(0, 1fr)" }, height: "100%" },
  list: {
    overflow: "auto", paddingBlock: space["--space-8"], paddingInline: 0,
    borderRightWidth: { default: 1, [NARROW]: 0 }, borderRightStyle: { default: "solid", [NARROW]: "none" },
    borderRightColor: { default: color["--border-1"], [NARROW]: "currentcolor" },
  },
  away: { display: { default: null, [NARROW]: "none" } },
  open: { overflow: "auto", minWidth: 0, containerType: "inline-size" },
  chat: { display: "flex", flexDirection: "column", overflow: "hidden" },
  empty: {
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: space["--space-24"], height: "100%",
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-3"],
  },
  ask: {
    display: { default: "flex", [media.phone]: "none" }, alignItems: "center", gap: space["--space-8"],
    marginTop: 0, marginInline: space["--space-10"], marginBottom: space["--space-8"],
    paddingTop: space["--space-6"], paddingRight: space["--space-6"], paddingBottom: space["--space-6"], paddingLeft: space["--space-10"],
    borderWidth: 1, borderStyle: "solid", borderColor: color["--border-2"], borderRadius: radius["--radius-field"],
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-2"],
  },
  askIcon: { flex: "none", color: color["--text-3"] },
  filters: { paddingTop: 0, paddingRight: space["--space-10"], paddingBottom: space["--space-8"], paddingLeft: space["--space-8"] },
  askText: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  row: {
    height: "auto", gap: space["--space-12"], marginBlock: 0, marginInline: space["--space-10"],
    paddingTop: 0, paddingRight: space["--space-8"], paddingBottom: 0, paddingLeft: space["--space-8"], borderRadius: radius["--radius-field"],
  },
  avatar: {
    position: "relative", flex: "none", display: "grid", placeItems: "center", width: 32, height: 32, borderRadius: "50%",
    backgroundColor: color["--avatar-session"], color: color["--on-fill"],
  },
  agent: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal" },
  status: { backgroundColor: "transparent", backgroundPosition: "0px 0px" },
  badge: {
    position: "absolute", left: 19.5, top: 17.5, display: "grid", placeItems: "center", width: 16, height: 16, borderRadius: "50%",
    backgroundColor: color["--bg-panel"], color: color["--text-3"],
  },
  badgeIcon: { display: "block" },
  lines: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, paddingBlock: space["--space-10"], paddingInline: 0 },
  line: { display: "flex", alignItems: "center", gap: space["--space-4"], minWidth: 0, height: 17 },
  sub: {
    height: 15, fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
  dot: { flex: "none", width: 8, height: 8, marginRight: 2, borderRadius: "50%", backgroundColor: color["--accent"] },
  gone: { display: "none" },
  title: {
    flex: 1, minWidth: 0, fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal",
    color: color["--text-2"],
  },
  titleRead: { color: color["--text-3"] },
  says: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  age: { flex: "none", marginLeft: space["--space-4"] },
});
