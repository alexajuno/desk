// Linear's Cmd K, in the search box: what you can do, beside what you can find ("i want this omnibox to be the center
// of the app", the user, 17 Nov). On an issue, or with a row in focus, its own actions come first, under its chip;
// the app's come after. Each shows its key, so the box teaches the keys it stands in for.
import type { ReactNode } from "react";
import { go } from "../app/nav";
import { fold } from "../lib/desk";
import { copy, remove, setField } from "../issues/actions";
import { fieldMenu, parentPicker } from "../issues/menus";
import { tagMenu } from "../issues/tags";
import { chatActions } from "../lists/ChatsPage";
import { newSession, openSession } from "../sessions/Dock";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { datePicker } from "../ui/datepicker";
import { CHATS_ICON, fieldIcon, GLYPH, INBOX_ICON, ISSUES_ICON, SIDE_ICON } from "../ui/icons";
import { openIssue } from "../frame/open";
import { toggleSide } from "../frame/side";

export interface Action { id: string; icon: ReactNode; label: string; hint?: string; run: () => unknown }
export type Subject = { kind: "issue"; slug: string; title: string } | { kind: "chat"; session: string; title: string };

// What the box acts on as it opens, as Linear's: the issue row in focus, else the open issue, else the chat open on
// its own page.
export function subjectNow(): Subject | null {
  const row = ui.focused ? document.querySelector<HTMLElement>(`.item[data-slug="${CSS.escape(ui.focused)}"]`) : null;
  const slug = row?.dataset.slug ?? (document.querySelector(".issue") as HTMLElement | null)?.dataset.slug;
  const issue = slug ? issues.bySlug.get(slug) : undefined;
  if (issue) return { kind: "issue", slug: issue.slug, title: issue.title };
  const session = /^\/sessions\/([^/]+)$/.exec(location.pathname)?.[1];
  const chat = session && [...(frame.data?.pinned ?? []), ...(frame.data?.chats ?? [])].find((c) => c.session === session);
  return chat ? { kind: "chat", session: chat.session, title: chat.title } : null;
}

// A menu an action opens takes the box's place, as Linear's swaps its list (ui/menu.tsx, openMenu).
const inBox = (icon: ReactNode) => ({ center: true, icon });
// The date picker, a popover of its own, opens at the box's top left instead.
function where() {
  let at = document.getElementById("omni-anchor");
  if (!at) {
    at = Object.assign(document.createElement("div"), { id: "omni-anchor" });
    document.body.append(at);
  }
  Object.assign(at.style, { position: "fixed", left: `${Math.max(16, innerWidth / 2 - 360)}px`, top: `${Math.round(innerHeight * 0.13)}px`, width: "0", height: "0" });
  return { anchor: at };
}

function issueActions(slug: string): Action[] {
  const i = issues.bySlug.get(slug);
  if (!i) return [];
  const session = issues.sessionOf(slug);
  const here = (document.querySelector(".issue") as HTMLElement | null)?.dataset.slug ?? null;
  return [
    { id: "status", icon: fieldIcon("state", i.state), label: "Change status…", hint: "S", run: () => fieldMenu(slug, "state", i.state, inBox(fieldIcon("state", i.state))) },
    { id: "priority", icon: fieldIcon("priority", i.priority), label: "Change priority…", hint: "P", run: () => fieldMenu(slug, "priority", i.priority, inBox(fieldIcon("priority", i.priority))) },
    { id: "tags", icon: GLYPH.label, label: "Change tags…", run: () => tagMenu([slug], inBox(GLYPH.label)) },
    { id: "due", icon: GLYPH.calendar, label: "Set due date…", hint: "⇧ D",
      run: () => datePicker({ ...where(), title: "Due date", current: i.due, kinds: ["day"], set: (t) => setField(slug, "due", t ?? "") }) },
    { id: "parent", icon: GLYPH.parent, label: "Set parent…", run: () => parentPicker(i.parent, slug, inBox(GLYPH.parent), (to) => { if (to !== (i.parent || "")) setField(slug, "parent", to); }) },
    { id: "sub", icon: GLYPH.plus, label: "Add sub-issue", run: () => ui.openCreator({ parent: slug, parentTitle: i.title }) },
    ...(session ? [{ id: "chat", icon: GLYPH.chat, label: "Open chat", hint: "I", run: () => openSession(session, slug) }] : []),
    { id: "link", icon: GLYPH.link, label: "Copy link", run: () => copy(`${location.origin}/issue/${slug}`, "Link copied") },
    { id: "id", icon: GLYPH.id, label: "Copy ID", run: () => copy(slug, "ID copied") },
    { id: "delete", icon: GLYPH.trash, label: "Delete issue", hint: "Ctrl ⌫", run: () => remove(slug, here) },
  ];
}

function chatSubjectActions(session: string): Action[] {
  const d = frame.data, pinned = !!d?.pinned.some((c) => c.session === session);
  const c = [...(d?.pinned ?? []), ...(d?.chats ?? [])].find((x) => x.session === session);
  if (!c) return [];
  const { pin, rename, remove: drop } = chatActions(c, pinned);
  return [
    { id: "pin", icon: GLYPH.pin, label: pinned ? "Unpin chat" : "Pin chat", hint: "P", run: pin },
    ...(rename ? [{ id: "rename", icon: GLYPH.pencil, label: "Rename chat…", hint: "R", run: () => rename(inBox(GLYPH.pencil)) }] : []),
    ...(drop ? [{ id: "delete", icon: GLYPH.trash, label: "Delete chat", hint: "Del", run: drop }] : []),
  ];
}

export const subjectActions = (s: Subject | null): Action[] =>
  !s ? [] : s.kind === "issue" ? issueActions(s.slug) : chatSubjectActions(s.session);

// The app's own, each with the key it stands in for (frame/Frame.tsx's keydown).
export function appActions(): Action[] {
  return [
    { id: "new-chat", icon: GLYPH.chat, label: "New chat", hint: "Ctrl ⇧ O", run: () => newSession() },
    { id: "new-issue", icon: GLYPH.pencil, label: "New issue", hint: "C", run: () => ui.openCreator() },
    { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", hint: "O then I", run: openIssue },
    { id: "go-inbox", icon: INBOX_ICON, label: "Go to inbox", hint: "G then I", run: () => go("/inbox") },
    { id: "go-issues", icon: ISSUES_ICON, label: "Go to issues", hint: "G then E", run: () => go("/issues") },
    { id: "go-active", icon: ISSUES_ICON, label: "Go to active issues", hint: "G then A", run: () => go("/issues/active") },
    { id: "go-backlog", icon: ISSUES_ICON, label: "Go to backlog", hint: "G then B", run: () => go("/issues/backlog") },
    { id: "go-chats", icon: CHATS_ICON, label: "Go to chats", hint: "G then C", run: () => go("/chats") },
    { id: "sidebar", icon: SIDE_ICON, label: "Toggle sidebar", hint: "[", run: toggleSide },
    { id: "settings", icon: GLYPH.sliders, label: "Open settings", hint: "Ctrl ,", run: () => go("/settings") },
    { id: "keys", icon: GLYPH.keys, label: "Keyboard shortcuts", hint: "Ctrl /", run: () => ui.setKeys(true) },
  ];
}

// The actions holding every word typed, as Linear's: those whose name starts with what is typed first.
export function matching(actions: Action[], query: string): Action[] {
  const phrase = fold(query).trim(), words = phrase.split(/\s+/).filter(Boolean);
  if (!words.length) return actions;
  const name = (a: Action) => fold(a.label);
  return actions.filter((a) => words.every((w) => name(a).includes(w)))
    .sort((a, b) => Number(!name(a).startsWith(phrase)) - Number(!name(b).startsWith(phrase)));
}
