import { deskPath, go } from "../app/nav";
import type { State } from "../lib/desk";
import { setField } from "../issues/actions";
import { fieldMenu } from "../issues/menus";
import type { ChatRow } from "../store/frame";
import { issues } from "../store/issues";
import { datePicker } from "../ui/datepicker";
import { openMenu, type MenuOptions } from "../ui/menu";
import { deleteChat, pinChat, renameChat } from "./live";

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
      if ((await deleteChat(c.session)) && deskPath() === `/sessions/${c.session}`) go("/", { replace: true });
    } : null,
    why: working ? "Its issue is being worked: delete the chat once that ends." : "Only a desk chat can be deleted, not an issue's own session.",
  };
}
