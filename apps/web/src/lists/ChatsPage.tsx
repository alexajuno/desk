// The chats still in hand, a page of their own since 17 Nov, when they left the sidebar for its three links ("we can't
// maintain such a long list on the sidebar anymore", the user): the sessions you pinned, as claude.ai's Starred, then
// every other one, the newest first (pages.ts's chatsNow). Older ones are in the corner's history.
// An issue in progress or landing shows here, by its session ("now that the chats section display all issues, feel like
// we don't need the in progress section anymore", the user, 19 Oct); the rest stay in Issues.
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { deskPath, go, Go } from "../app/nav";
import { Bar } from "../frame/Bar";
import type { State } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { deleteChat, pinChat, renameChat } from "../sessions/live";
import { frame, type ChatRow } from "../store/frame";
import { issues } from "../store/issues";
import { GLYPH, Ring, StateIcon } from "../ui/icons";
import { openMenu, type MenuOptions } from "../ui/menu";
import { toast } from "../ui/toast";

// The states of an issue being worked, whose chat has no Delete: the server's chats.ts, AT_WORK.
const AT_WORK = new Set<State>(["running", "waiting", "landing"]);

// A row's actions, which its right-click menu and its keys share: Pin or Unpin, and for a chat with no issue, Rename,
// typed over its title. An empty one gives it back Claude Code's. Then Delete, for a chat whose issue is not being
// worked: it goes out of sight, and its files stay ("removing out of sight is better", the user, 25 Oct). A chat's
// issue still in the backlog is dropped with it.
type At = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">;
export function chatActions(c: ChatRow, pinned: boolean) {
  const isChat = [...issues.chats.values()].some((chat) => chat.session === c.session);
  const working = c.issue && AT_WORK.has(issues.bySlug.get(c.issue.slug)?.state ?? c.issue.state);
  return {
    pin: () => void pinChat(c.session, !pinned),
    rename: c.issue ? null : (at: At) => openMenu({
      ...at, filter: "input", className: "folders", query: c.title, placeholder: "Rename chat…",
      items: () => [], empty: "Enter saves it; empty gives back its own title",
      onEnter: (typed) => void renameChat(c.session, typed.replace(/\s+/g, " ").trim()),
    }),
    remove: isChat && !working ? async () => {
      if ((await deleteChat(c.session)) && deskPath() === `/sessions/${c.session}`) go("/inbox", { replace: true });
    } : null,
    why: working ? "Its issue is being worked: delete the chat once that ends." : "Only a desk chat can be deleted, not an issue's own session.",
  };
}

function chatMenu(c: ChatRow, pinned: boolean, at: At) {
  const { pin, rename, remove } = chatActions(c, pinned);
  openMenu({ ...at, className: "actions", items: () => [
    { icon: GLYPH.pin, label: pinned ? "Unpin" : "Pin", hint: "P", key: "p", run: pin },
    ...(rename ? [{ icon: GLYPH.pencil, label: "Rename…", hint: "R", key: "r", more: true, run: () => rename(at) }] : []),
    ...(remove ? [{ group: 2, icon: GLYPH.trash, label: "Delete", hint: "Del", run: remove }] : []),
  ] });
}

// The keys of the chat under the mouse, as Linear's keys act on the row under it: P pins or unpins it, R renames it,
// Delete deletes it ("del key", the user, 25 Oct), as do Backspace, as on an Inbox row, and Linear's Ctrl Delete.
// A key the chat has no action for says why, rather than falling through to the page.
export function chatKey(e: KeyboardEvent): boolean {
  const row = document.querySelector<HTMLElement>("[data-chat]:hover"), d = frame.data;
  const c = row && d && (d.pinned.find((p) => p.session === row.dataset.chat) ?? d.chats.find((p) => p.session === row.dataset.chat));
  if (!c || e.altKey || e.shiftKey) return false;
  const k = keyOf(e), ctrl = e.ctrlKey || e.metaKey;
  const { pin, rename, remove, why } = chatActions(c, d!.pinned.includes(c));
  if (!ctrl && k.toLowerCase() === "p") pin();
  else if (!ctrl && k.toLowerCase() === "r") {
    if (rename) rename({ anchor: row!.querySelector(".title") ?? row });
    else toast("A chat with an issue goes by the issue's title.");
  }
  else if (k === "Delete" || k === "Backspace") {
    if (remove) void remove();
    else toast(why);
  }
  else return false;
  return true;
}

// A chat's row: its issue's state, or a ring for a chat with no issue, its title, an agent's name as a faint tag after
// it, then on the right the Inbox's dot while its row there is unread and the chat is not working, which says it is your
// turn (15 Nov: "currently the `in review` status is doing that job redundantly imo"). One with an issue opens the issue,
// where its chat docks, and goes by the issue's title.
const ChatItem = observer(function ChatItem({ c, pinned }: { c: ChatRow; pinned: boolean }) {
  const unread = issues.inbox.get(c.session)?.read === null;
  return (
    <li>
      <Go className="item chat-item" to={c.issue ? `/issue/${c.issue.slug}` : `/sessions/${c.session}`} data-chat={c.session}
        title={c.working ? "Working" : unread ? "Said something you have not read" : undefined}
        onContextMenu={(e) => { e.preventDefault(); chatMenu(c, pinned, { x: e.clientX, y: e.clientY }); }}>
        <span className="icon">{c.issue ? <StateIcon state={issues.bySlug.get(c.issue.slug)?.state ?? c.issue.state} /> : <Ring />}</span>
        <span className="title">{c.title}</span>
        {c.agent && <span className="agent-tag">{c.agent}</span>}
        <span className="spacer" />
        {!c.working && unread && <span className="unread" aria-label="Unread" />}
      </Go>
    </li>
  );
});

function Section({ name, rows, pinned }: { name: string; rows: ChatRow[]; pinned: boolean }) {
  if (!rows.length) return null;
  return (
    <>
      <div className="group">{name}<span className="count">{rows.length}</span></div>
      <ul className="tree">{rows.map((c) => <ChatItem key={c.session} c={c} pinned={pinned} />)}</ul>
    </>
  );
}

export const ChatsPage = observer(function ChatsPage() {
  useEffect(() => { document.title = "Chats · desk"; }, []);
  const d = frame.data;
  return (
    <>
      <Bar crumb={<span className="bar-title">Chats</span>} />
      <div className="scroll">
        <div className="issue-list chats-list">
          {d && <Section name="Pinned" rows={d.pinned} pinned />}
          {d && <Section name="Chats" rows={d.chats} pinned={false} />}
          {d && !d.pinned.length && !d.chats.length && <p className="muted list-empty">No chats in hand.</p>}
        </div>
      </div>
    </>
  );
});
