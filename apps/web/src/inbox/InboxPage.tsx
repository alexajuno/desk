// Linear's Inbox (templates/inbox.html): the notifications on the left, newest first; the one picked (?i=<slug>) opens
// on the right, as the issue's page shows it. Each row is one of the Inbox's rows the app holds (store/issues.ts, the
// server's inbox.ts), the same ones the sidebar counts: a session that did something for you, read or not, until you
// delete it, as Linear's. The app picks and orders them itself (listing.ts), from the rows desk pushes, so the Inbox
// fetches nothing: Filter, Display options and Show unreads only, as an issue list's view, in the address
// (lists/view.ts). The open issue comes the same way: desk pushes its page while it shows (sync/shown.ts). A row's
// issue's status sits where Linear draws who acted, since every row's session would look the same (19 Oct: "there is
// nobody"), then a dot while unread, the issue's title, then what the session did and how long ago. Opening a row
// reads it, for every tab, and so does anything new on it while it is open. With Show unreads only, a row you read
// stays until you leave the Inbox, so that reading never moves the list. A row may be a Slack or mail thread the
// firewall let through (?i=slack:… or mail:…), whose messages open on the right (Thread.tsx), until a chat follows it
// and its news comes on the chat's row, the issue's for desk's agent chat. A row may instead be a chat with no issue,
// one of the user's agents or a bare one (?i=<chat id>), whose chat opens on the right. The top
// bar splits at the list's edge: over the list, "Inbox" with its ⋯ menu, and at the list's right edge Show unreads
// only, Filter and Display options, as Linear's (measured on linear.app on 19 Oct), their keys in actions.ts; the open
// notification's title over the rest.
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { Virtuoso } from "react-virtuoso";
import { postJson } from "../api/http";
import { go, Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { Bar } from "../frame/Bar";
import { IssueView } from "../issues/IssueView";
import { actionsMenu } from "../issues/menus";
import { painted } from "../issues/painted";
import { HeadStep, SessionView } from "../sessions/Dock";
import { STATE_NAMES } from "../lib/desk";
import { listView, setView } from "../lists/current";
import { DisplayPanel, filterMenu, FilterBar } from "../lists/parts";
import { addressOf, hasView, lastView, remember } from "../lists/view";
import { issues, type InboxRow, type Issue } from "../store/issues";
import { ui } from "../store/ui";
import { shown } from "../sync/shown";
import { GLYPH, StateIcon } from "../ui/icons";
import { toggled } from "../ui/menu";
import { DISPLAY_ICON, FILTER_ICON, inboxMenu, MORE_ICON, rowHref, UNREADS_ICON } from "./actions";
import { listing } from "./listing";
import { badgeOf, chatOf, initial, startedOn, ThreadCrumb, ThreadTools, ThreadView } from "./Thread";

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
    <div className="notify-ask">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11V7.5a4 4 0 0 1 8 0V11l1.25 1.5H2.75L4 11Z" /><path d="M6.5 14.25h3" /></svg>
      <span>Desktop notifications are off</span>
      <button type="button" className="small" onClick={async () => { await Notification.requestPermission(); setAsked(Notification.permission !== "default"); }}>Turn on</button>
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

  // The row open on the right: a thread no chat follows yet, or a chat. desk is chat first (8 Nov: "on selecting noti or
  // inbox, just open the chat directly instead of issue first"), so an issue's row opens its session's chat too; its page
  // opens only for a row with no session. Once the pane shows a chat it stays on it while the chat's row moves: a thread's row leaves for its
  // chat's once you write in it, and a chat's row turns into its issue's once the chat files one.
  const here = i ? [...issues.inbox.values()].find((r) => r.slug === i) : undefined;
  const thread = here?.source && !here.session ? here : undefined;
  const kept = useRef(new Map<string, string>()).current; // the chat each row's pane showed, by the row's slug
  const talk = thread ? undefined : here?.session ?? kept.get(i) ?? startedOn(i);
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
  const shownRows = rows.filter((n) => (n.source && !n.session) || !n.issue || issues.bySlug.has(n.slug));
  useEffect(() => { document.title = "Inbox · desk"; }, []);
  // The open issue's pane starts at its top for each notification, and keeps its place while the same one redraws.
  useLayoutEffect(() => { pane.current?.scrollTo(0, 0); }, [open?.issue.slug]);
  const p = open && painted(open.issue);
  return (
    <>
      <Bar
        crumb={<>
          <span className="inbox-head">
            <Go className="inbox-name" to={rowHref(query, "")}>Inbox</Go>
            <button className="inbox-tool inbox-more" type="button" aria-label="Notification actions" title="Notification actions"
              onClick={(e) => { if (!toggled(e.currentTarget)) inboxMenu(e.currentTarget); }}>{MORE_ICON}</button>
            <span className="inbox-tools">
              <button className={`inbox-tool unreads${unreads ? " on" : ""}`} type="button" aria-pressed={unreads}
                aria-label={unreads ? "Show read" : "Show unreads only"} title={unreads ? "Show read" : "Show unreads only"}
                onClick={() => setView({ unread: !unreads })}>{UNREADS_ICON}</button>
              <button className="inbox-tool filter-open" type="button" aria-label="Add filter" title="Filter  F"
                onClick={(e) => { if (!toggled(e.currentTarget)) filterMenu({ anchor: e.currentTarget }); }}>{FILTER_ICON}</button>
              <button className="inbox-tool display-open" type="button" aria-label="Display options" title="Display options  Shift V"
                onClick={() => listView.setDisplay(!listView.displayOpen)}>{DISPLAY_ICON}<span className="view-dot" hidden={view.default} /></button>
              {listView.displayOpen && <DisplayPanel view={view} />}
            </span>
          </span>
          {(p || chat || thread) && <><span className="sep">›</span><span className="inbox-crumb">{p ? p.title : thread ? thread.title : chat!.agent ? `${chat!.agent}: ${chat!.title}` : chat!.title}</span>
            {thread && <ThreadCrumb thread={thread.slug} />}</>}
        </>}
        tools={thread ? <ThreadTools thread={thread.slug} /> : p && (
          <>
            {/* An issue's chat open here has no head of its own: its Go or Approve sits here, as in the chat's head. */}
            {talk && open?.issue.slug === i && <HeadStep data={open} inInbox />}
            <button className="more" title="Actions" onClick={(e) => { if (!toggled(e.currentTarget)) actionsMenu(p, { anchor: e.currentTarget }, p.slug); }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" /></svg>
            </button>
          </>
        )}
      />
      <div className="scroll">
        {issues.seq >= 0 && (
          <div className="inbox">
            <div className="inbox-list" ref={setList}>
              <NotifyAsk />
              {chips.length > 0 && <div className="inbox-filters"><FilterBar list={{ chips }} /></div>}
              {list && shownRows.length > 0 && (
                <Virtuoso customScrollParent={list} data={shownRows} computeItemKey={(_, n) => n.id} increaseViewportBy={400}
                  itemContent={(_, n) => {
                    if (n.source && !n.session) return <ThreadRow n={n} open={i === n.slug} query={query} />;
                    if (!n.issue) return <ChatRow n={n} open={i === n.slug} query={query} />;
                    return <IssueNotice n={n} issue={issues.bySlug.get(n.slug)!} open={i} query={query} />;
                  }} />
              )}
            </div>
            <div className={`inbox-open${talk || (thread && chatOf(thread)) ? " chat-open" : ""}`} data-keep-scroll="same" ref={pane}>
              {thread ? <ThreadView key={thread.slug} row={thread} /> : talk ? <SessionView key={talk} id={talk} /> : open ? <IssueView data={open} inInbox /> : !waiting && (
                <div className="inbox-empty">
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
      </div>
    </>
  );
});

// An issue's row: its status, with a badge for what it asks of you, a dot while unread, its title as the issue has it
// now, then what its session did and how long ago. The open row has no dot: anything new on it is read as it comes
// (InboxPage), and the dot would show only while that is written.
const IssueNotice = observer(function IssueNotice({ n, issue, open, query }: { n: InboxRow; issue: Issue; open: string | null; query: string }) {
  return (
    <Go className={`item inbox-row${n.slug === open ? " selected" : ""}${n.read !== null || n.slug === open ? " read" : ""}${ui.focused === n.slug ? " focus" : ""}`}
      to={rowHref(query, n.slug)} title={issue.title} data-slug={n.slug} data-state={issue.state} data-priority={issue.priority} data-parent={issue.parent ?? ""} data-row-key={n.id} data-waits={n.waits}
      onMouseMove={() => { if (ui.focused !== n.slug) ui.focus(n.slug, true); }}
      onContextMenu={(e) => { e.preventDefault(); ui.focus(n.slug); actionsMenu(issue, { x: e.clientX, y: e.clientY }, open); }}>
      <span className="avatar status" aria-label={STATE_NAMES[issue.state]}><StateIcon state={issue.state} />
        <span className="badge">
          {DEADLINE.has(n.why) ? GLYPH.calendar : n.kind === "review"
            ? <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
            : <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c3.6 0 6.5 2.4 6.5 5.4S11.6 12.8 8 12.8c-.6 0-1.2-.1-1.8-.2L3 14.1c-.4.2-.8-.2-.7-.6l.6-2.4C2 10.1 1.5 8.8 1.5 7.4 1.5 4.4 4.4 2 8 2z" /></svg>}
        </span>
      </span>
      <span className="lines">
        <span className="line"><span className="dot" aria-label="Unread" /><span className="title">{issue.title}</span></span>
        <span className="line sub"><span className="says">{DEADLINE.has(n.why) || n.source ? n.says : `Session ${n.says}`}</span><span className="age" title={dayAndTime(n.at)}>{ago(n.at)}</span></span>
      </span>
    </Go>
  );
});

// A chat's row, one with no issue: what it said, unread until you open it, which opens its chat on the right. It is no
// issue, so it has no status, and the issue keys pass it by. An agent shows its initial, a bare chat a speech bubble.
const ChatRow = observer(function ChatRow({ n, open, query }: { n: InboxRow; open: boolean; query: string }) {
  const agent = n.agent;
  return (
    <Go className={`item inbox-row${open ? " selected" : ""}${n.read !== null || open ? " read" : ""}${ui.focused === n.slug ? " focus" : ""}`}
      to={rowHref(query, n.slug)} title={n.title} data-key={n.slug} data-session={n.session ?? ""} data-row-key={n.id} data-waits={n.waits}
      onMouseMove={() => { if (ui.focused !== n.slug) ui.focus(n.slug, true); }}>
      {agent
        ? <span className="avatar agent" aria-label={agent}>{agent.slice(0, 1).toUpperCase()}</span>
        : <span className="avatar" aria-label="Chat"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2c3.6 0 6.5 2.4 6.5 5.4S11.6 12.8 8 12.8c-.6 0-1.2-.1-1.8-.2L3 14.1c-.4.2-.8-.2-.7-.6l.6-2.4C2 10.1 1.5 8.8 1.5 7.4 1.5 4.4 4.4 2 8 2z" /></svg></span>}
      <span className="lines">
        <span className="line"><span className="dot" aria-label="Unread" /><span className="title">{n.title}</span></span>
        <span className="line sub"><span className="says">{n.source ? n.says : `${agent ?? "Chat"} ${n.says}`}</span><span className="age" title={dayAndTime(n.at)}>{ago(n.at)}</span></span>
      </span>
    </Go>
  );
});

// A Slack thread's, DM's or mail thread's row (the server's pages.ts, threadRow), Linear's: the avatar of who wrote,
// here their initial, with a badge for where; the place as its title (a channel, a DM's sender, a mail's subject); who
// wrote and what it needs from you under it. Picked from two mockups, "who first" over the source's icon (2 Nov,
// mock-1-who.png in the desk issue "desk as my notification center").
const ThreadRow = observer(function ThreadRow({ n, open, query }: { n: InboxRow; open: boolean; query: string }) {
  return (
    <Go className={`item inbox-row thread-row${open ? " selected" : ""}${n.read !== null || open ? " read" : ""}${ui.focused === n.slug ? " focus" : ""}`}
      to={rowHref(query, n.slug)} title={n.title} data-key={n.slug} data-row-key={n.id} data-waits={n.waits} data-why={n.why}
      onMouseMove={() => { if (ui.focused !== n.slug) ui.focus(n.slug, true); }}>
      <span className="avatar agent" aria-label={n.who ?? ""}>{initial(n.who)}<span className="badge">{badgeOf(n)}</span></span>
      <span className="lines">
        <span className="line"><span className="dot" aria-label="Unread" /><span className="title">{n.title}</span></span>
        <span className="line sub"><span className="says">{n.says}</span><span className="age" title={dayAndTime(n.at)}>{ago(n.at)}</span></span>
      </span>
    </Go>
  );
});
