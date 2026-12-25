// The chats still in hand, a page of their own since 17 Nov, when they left the sidebar for its three links ("we can't
// maintain such a long list on the sidebar anymore", the user): the sessions you pinned, as claude.ai's Starred, then
// every other one, the newest first (pages.ts's chatsNow). Older ones are in the corner's history.
// An issue in progress or landing shows here, by its session ("now that the chats section display all issues, feel like
// we don't need the in progress section anymore", the user, 19 Oct); the rest stay in Issues.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect } from "react";
import { ViewButton } from "luic";
import { deskPath, go } from "../app/nav";
import { BarApps } from "../frame/Apps";
import { Bar, BarTitle, Page, Scroll } from "../ui/Page";
import { CLOSED, type State } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { newSession, openSession } from "../sessions/Dock";
import { deleteChat, pinChat, renameChat } from "../sessions/live";
import { frame, type ChatRow } from "../store/frame";
import { issues } from "../store/issues";
import { DueChip } from "../ui/Chip";
import { fieldMenu } from "../issues/menus";
import { setField } from "../issues/actions";
import { datePicker } from "../ui/datepicker";
import { fieldIcon, GLYPH, PrioIcon, Ring, StateIcon } from "../ui/icons";
import { openMenu, toggled, type MenuOptions } from "../ui/menu";
import { toast } from "luic";
import { ui } from "../store/ui";
import { useLocation } from "react-router";
import { chatListing } from "./chats";
import { listView } from "./current";
import { FilteredOut, FilterBar, iconOf, ListEmpty, Tools, useFolded } from "./parts";
import { GroupHead, Row, RowDate, RowIcon, RowTitle, Spacer, TreeList } from "../ui/Row";
import { color, type } from "../ui/tokens.stylex";
import { addressOf, hasView, lastView, remember } from "./view";

// The states of an issue being worked, whose chat has no Delete: the server's chats.ts, AT_WORK.
const AT_WORK = new Set<State>(["running", "waiting", "landing"]);

// A row's actions, which its right-click menu and its keys share: Pin or Unpin, Rename,
// typed over its title. An empty one gives it back Claude Code's. Then Delete, for a chat whose issue is not being
// worked: it goes out of sight, and its files stay ("removing out of sight is better", the user, 25 Oct). A chat's
// issue still in the backlog is dropped with it.
type At = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">;
export function chatActions(c: ChatRow, pinned: boolean) {
  const isChat = [...issues.chats.values()].some((chat) => !chat.lead && chat.session === c.session);
  const working = c.issue && AT_WORK.has(issues.bySlug.get(c.issue.slug)?.state ?? c.issue.state);
  const slug = c.issue?.slug, issue = slug ? issues.bySlug.get(slug) : undefined;
  const values = { state: issue?.state ?? c.issue?.state ?? "backlog", priority: issue?.priority ?? "none" };
  return {
    values,
    change: slug ? (field: "state" | "priority", at: At) => fieldMenu(slug, field, values[field], at) : null,
    due: slug ? (anchor: Element) => datePicker({
      anchor, title: "Due date", current: issue?.due ?? null, kinds: ["day"], time: true, set: (t) => setField(slug, "due", t ?? ""),
    }) : null,
    pin: () => void pinChat(c.session, !pinned),
    rename: (at: At) => openMenu({
      ...at, filter: "input", className: "folders", query: c.issue ? issues.bySlug.get(c.issue.slug)?.title ?? c.title : c.title,
      placeholder: c.issue ? "Rename issue…" : "Rename chat…", items: () => [],
      empty: c.issue ? "Enter saves it" : "Enter saves it; empty gives back its own title",
      onEnter: (typed) => {
        const title = typed.replace(/\s+/g, " ").trim();
        if (!c.issue) void renameChat(c.session, title);
        else if (title) void setField(c.issue.slug, "title", title);
      },
    }),
    remove: isChat && !working ? async () => {
      if ((await deleteChat(c.session)) && deskPath() === `/sessions/${c.session}`) go("/inbox", { replace: true });
    } : null,
    why: working ? "Its issue is being worked: delete the chat once that ends." : "Only a desk chat can be deleted, not an issue's own session.",
  };
}

function chatMenu(c: ChatRow, pinned: boolean, at: At) {
  const { values, change, pin, rename, remove } = chatActions(c, pinned);
  openMenu({ ...at, className: "actions", items: () => [
    ...(change ? [
      { group: 0, icon: fieldIcon("state", values.state), label: "Status", hint: "S", key: "s", more: true, run: () => change("state", at) },
      { group: 0, icon: fieldIcon("priority", values.priority), label: "Priority", hint: "P", key: "p", more: true, run: () => change("priority", at) },
    ] : []),
    { group: 1, icon: GLYPH.chat, label: "Open chat", hint: "I", key: "i", run: () => openSession(c.session, c.issue?.slug) },
    { group: 1, icon: GLYPH.pin, label: pinned ? "Unpin" : "Pin", run: pin },
    { group: 1, icon: GLYPH.pencil, label: "Rename…", hint: "R", key: "r", more: true, run: () => rename(at) },
    ...(remove ? [{ group: 2, icon: GLYPH.trash, label: "Delete", hint: "Del", run: remove }] : []),
  ] });
}

// The keys of the chat in focus, from J and K or the mouse, as Linear's keys act on the row in focus:
// R renames it, Delete deletes it ("del key", the user, 25 Oct), as do Backspace, as on an Inbox row, and Linear's
// Ctrl Delete. A key the chat has no action for says why, rather than falling through to the page.
export function chatKey(e: KeyboardEvent): boolean {
  const row = document.querySelector<HTMLElement>(".item.focus[data-chat]"), d = frame.data;
  const c = row && d && (d.pinned.find((p) => p.session === row.dataset.chat) ?? d.chats.find((p) => p.session === row.dataset.chat));
  if (!c || e.altKey) return false;
  const key = `${e.ctrlKey || e.metaKey ? "ctrl " : ""}${e.shiftKey ? "shift " : ""}${keyOf(e).toLowerCase()}`;
  const { change, due, pin, rename, remove, why } = chatActions(c, d!.pinned.includes(c));
  if (key === "s" || key === "p" || key === "shift d") {
    const field = key === "s" ? "state" : "priority";
    if (!change || !due) toast("Only a chat with an issue has a status, priority and due date.");
    else if (key === "shift d") due(row!.querySelector(".icon") ?? row!);
    else change(field, { anchor: row!.querySelector(`.icon[data-field=${field}]`) ?? row });
  }
  else if (key === "i") openSession(c.session, c.issue?.slug);
  else if (key === "shift p") pin();
  else if (key === "r") rename({ anchor: row!.querySelector(".title") ?? row });
  else if (/^(ctrl )?(delete|backspace)$/.test(key)) {
    if (remove) void remove();
    else toast(why);
  }
  else return false;
  return true;
}

// A chat's row is an issue's row, as the Issues list draws it ("i though this would be literally the same as issue
// page?", the user, 17 Nov): its issue's priority and status, whose menus its icons open, the title, the due date, then
// at the right end the Inbox's dot while its row there is unread and the chat is not working, which says it is your
// turn, and the day it began. A chat with no issue keeps the priority's place empty and shows a ring for its status,
// with its agent's name as a faint tag after its title. One with an issue opens the issue, where its chat docks. J, K
// and the mouse put it in focus, and Enter opens it (Frame.tsx).
const ChatItem = observer(function ChatItem({ c, pinned }: { c: ChatRow; pinned: boolean }) {
  const unread = issues.inbox.get(c.session)?.read === null;
  const i = c.issue ? issues.bySlug.get(c.issue.slug) : undefined, state = i?.state ?? c.issue?.state;
  const icon = (field: "priority" | "state", value: string) => (e: React.MouseEvent) => {
    e.preventDefault(); // the row is a link
    if (c.issue && !toggled(e.currentTarget)) fieldMenu(c.issue.slug, field, value, { anchor: e.currentTarget });
  };
  return (
    <li>
      <Row hook="chat-item" inTree focus={ui.focused === c.session} to={c.issue ? `/issue/${c.issue.slug}` : `/sessions/${c.session}`}
        data-chat={c.session} data-key={c.session} onMouseMove={() => { if (ui.focused !== c.session) ui.focus(c.session, true); }}
        onContextMenu={(e) => { e.preventDefault(); ui.focus(c.session); chatMenu(c, pinned, { x: e.clientX, y: e.clientY }); }}>
        {c.issue
          ? <RowIcon field="priority" title="Change priority  P" onClick={icon("priority", i?.priority ?? "none")}><PrioIcon level={i?.priority ?? "none"} /></RowIcon>
          : <RowIcon blank />}
        {state
          ? <RowIcon field="state" title="Change status  S" onClick={icon("state", state)}><StateIcon state={state} /></RowIcon>
          : <RowIcon blank><Ring /></RowIcon>}
        <RowTitle xstyle={c2.title}>{c.title}</RowTitle>
        {c.agent && <span {...stylex.props(c2.agent)}>{c.agent}</span>}
        {i?.due && <DueChip due={i.due} closed={CLOSED.includes(i.state)} at="row" />}
        <Spacer />
        {!c.working && unread && <span {...stylex.props(c2.unread)} title="Said something you have not read" />}
        {c.created_short && <RowDate>{c.created_short}</RowDate>}
      </Row>
    </li>
  );
});

// The rows, under Linear's group headers, each folding as an Issues group does, with Filter and Display options in the
// top bar (lists/chats.ts). By default they are Pinned, then Recent, with no headers until something is pinned, since a
// header would only repeat the page's name.
export const ChatsPage = observer(function ChatsPage() {
  useEffect(() => { document.title = "Agents · desk"; }, []);
  const { search } = useLocation();
  const d = frame.data;
  const list = d && chatListing(issues, d, (!hasView(search) && lastView("/chats")) || search.slice(1));
  const drawn = list && JSON.stringify(list.view);
  useEffect(() => {
    if (!list) return;
    listView.set("/chats", list.view);
    remember("/chats", list.view.query);
    const address = addressOf("/chats", list.view.query, list.view.keep);
    if (address !== location.pathname + location.search) go(address, { replace: true });
  }, [drawn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => listView.clear(), []);
  const groups = list?.groups ?? [];
  const { shut, toggle } = useFolded("/chats", groups.map((g) => g.value));
  return (
    <>
      {/* New chat at the bar's end, where a phone, with no keys, finds it: "maybe in chats tab should have a new chat
          button?" (the user, 29 Nov), over a fourth tab at the screen's foot, which "is weird in the design". */}
      <Bar crumb={<><BarApps /><BarTitle>Agents</BarTitle></>} tools={<>
        {list && <Tools view={list.view} />}
        <ViewButton hook="new-chat" title="New chat  Ctrl ⇧ O" onClick={() => void newSession()}>{GLYPH.plus}</ViewButton>
      </>} />
      <Scroll>
        <Page>
          {list && <FilterBar list={list} />}
          <div>
            {groups.map((g) => {
              const folded = list!.headed && shut.includes(g.value);
              return (
                <Fragment key={g.value}>
                  {list!.headed && (
                    <GroupHead value={g.value} folded={folded} toggle={(all, el) => toggle(g.value, all, el)} icon={iconOf(g.icon)} label={g.label} count={g.rows.length} />
                  )}
                  <TreeList folded={folded}>{g.rows.map((c) => <ChatItem key={c.session} c={c} pinned={list!.pinned.has(c.session)} />)}</TreeList>
                </Fragment>
              );
            })}
            {list && !groups.length && !list.hidden && <ListEmpty>No chats in hand.</ListEmpty>}
            {list && list.hidden > 0 && <FilteredOut list={list} count={list.hidden} noun="chat" />}
          </div>
        </Page>
      </Scroll>
    </>
  );
});

const c2 = stylex.create({
  title: { minWidth: 0 },
  agent: {
    flex: "none", maxWidth: "30%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontSize: type["--font-size-xs"], color: color["--text-4"],
  },
  unread: { flex: "none", width: 8, height: 8, borderRadius: "50%", backgroundColor: color["--accent"] },
});
