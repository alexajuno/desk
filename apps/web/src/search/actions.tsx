// Linear's Cmd K, in the search box: what you can do, beside what you can find ("i want this omnibox to be the center
// of the app", the user, 17 Nov). On an issue, or with a row in focus, its own actions come first, under its chip;
// the app's come after. Each shows its key, so the box teaches the keys it stands in for.
import type { ReactNode } from "react";
import { go } from "../app/nav";
import { fold } from "../lib/desk";
import { copyId, copyUrl, remove, setField } from "../issues/actions";
import { fieldMenu, parentPicker } from "../issues/menus";
import { labelMenu } from "../issues/labels";
import { chatActions } from "../lists/ChatsPage";
import { newSession, openSession } from "../sessions/Dock";
import { extensions, runCommand } from "../store/extensions";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { datePicker } from "../ui/datepicker";
import { openSearch } from "./SearchBox";
import { CHATS_ICON, LIFE_ICON, TODOS_ICON, EXTENSIONS_ICON, fieldIcon, GLYPH, INBOX_ICON, ISSUES_ICON } from "../ui/icons";
import { openIssue } from "../frame/open";
import { openSessions } from "../frame/sessionList";
import { scoreWords } from "./fuzzy";
import { picks } from "./picks";
import { life } from "../life/store";

// `also`: the other words it answers to, as Linear's and Raycast's do ("create" finds New issue).
export interface Action { id: string; icon: ReactNode; label: string; also?: string; hint?: string; says?: string; group?: string; short?: string; run: () => unknown }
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
    { id: "status", icon: fieldIcon("state", i.state), label: "Change status…", also: "state move", hint: "S", run: () => fieldMenu(slug, "state", i.state, inBox(fieldIcon("state", i.state))) },
    { id: "priority", icon: fieldIcon("priority", i.priority), label: "Change priority…", hint: "P", run: () => fieldMenu(slug, "priority", i.priority, inBox(fieldIcon("priority", i.priority))) },
    { id: "labels", icon: GLYPH.label, label: "Change labels…", also: "tags", run: () => labelMenu([slug], inBox(GLYPH.label)) },
    { id: "due", icon: GLYPH.calendar, label: "Set due date…", also: "deadline remind", hint: "⇧ D",
      run: () => datePicker({ ...where(), title: "Due date", current: i.due, kinds: ["day"], time: true, set: (t) => setField(slug, "due", t ?? "") }) },
    { id: "parent", icon: GLYPH.parent, label: "Set parent…", run: () => parentPicker(i.parent, slug, inBox(GLYPH.parent), (to) => { if (to !== (i.parent || "")) setField(slug, "parent", to); }) },
    { id: "sub", icon: GLYPH.plus, label: "Add sub-issue", also: "create child", run: () => ui.openCreator({ parent: slug, parentTitle: i.title }) },
    ...(session ? [{ id: "chat", icon: GLYPH.chat, label: "Open chat", also: "session", hint: "I", run: () => openSession(session, slug) }] : []),
    { id: "link", icon: GLYPH.link, label: "Copy issue URL", also: "link share", run: () => copyUrl(slug) },
    { id: "id", icon: GLYPH.id, label: "Copy issue ID", run: () => copyId(slug) },
    { id: "delete", icon: GLYPH.trash, label: "Delete issue", also: "remove trash", hint: "Ctrl ⌫", run: () => remove(slug, here) },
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
    ...(drop ? [{ id: "delete", icon: GLYPH.trash, label: "Delete chat", also: "remove trash", hint: "Del", run: drop }] : []),
  ];
}

export const subjectActions = (s: Subject | null): Action[] =>
  !s ? [] : s.kind === "issue" ? issueActions(s.slug) : chatSubjectActions(s.session);

// The app's own, each with the key it stands in for (frame/Frame.tsx's keydown), then the commands the running
// extensions contribute, as VS Code's palette lists them, "Seat: Switch Profile" (store/extensions.ts).
export function appActions(): Action[] {
  const goTo = (short: string) => ({ group: "Go to", short });
  return [
    { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "Ctrl ⇧ O", group: "Create", run: () => newSession() },
    { id: "new-issue", icon: GLYPH.pencil, label: "New issue", also: "create add file task ticket", hint: "C", group: "Create", run: () => ui.openCreator() },
    { id: "new-todo", icon: GLYPH.todo, label: "New todo", also: "create add remind reminder task", hint: "Q", group: "Create", run: () => openSearch(undefined, { todo: true }) },
    { id: "go-todos", icon: TODOS_ICON, label: "Go to todos", hint: "G then T", ...goTo("Todos"), run: () => go("/todos") },
    { id: "go-inbox", icon: INBOX_ICON, label: "Go to inbox", hint: "G then I", ...goTo("Inbox"), run: () => go("/inbox") },
    { id: "go-issues", icon: ISSUES_ICON, label: "Go to issues", hint: "G then E", ...goTo("Issues"), run: () => go("/issues") },
    { id: "go-chats", icon: CHATS_ICON, label: "Go to chats", hint: "G then C", ...goTo("Chats"), run: () => go("/chats") },
    { id: "go-sessions", icon: CHATS_ICON, label: "Open sessions", also: "working replied waiting attention", hint: "G then S", ...goTo("Sessions"), run: () => openSessions(document.querySelector<HTMLElement>(".sessions-open")) },
    ...(life.on ? [{ id: "go-life", icon: LIFE_ICON, label: "Go to life", also: "money week food hours freedom", hint: "G then L", ...goTo("Life"), run: () => go("/life") }] : []),
    { id: "go-extensions", icon: EXTENSIONS_ICON, label: "Go to extensions", also: "pool seat", hint: "G then X", ...goTo("Extensions"), run: () => go("/extensions") },
    { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", also: "find jump", hint: "O then I", ...goTo("Open issue…"), run: openIssue },
    { id: "settings", icon: GLYPH.sliders, label: "Open settings", also: "preferences config", hint: "Ctrl ,", ...goTo("Settings"), run: () => go("/settings") },
    { id: "go-design", icon: GLYPH.sliders, label: "Go to design", also: "tokens components icons colours design system", ...goTo("Design"), run: () => go("/design") },
    { id: "keys", icon: GLYPH.keys, label: "Keyboard shortcuts", also: "keys hotkeys keybindings help", hint: "Ctrl /", ...goTo("Keyboard shortcuts"), run: () => ui.setKeys(true) },
    ...(life.on ? [
    { id: "life-buy", icon: GLYPH.tag, label: "Can I buy…", also: "life purchase spend afford wish money", hint: "B", group: "Life", run: () => openSearch(undefined, { life: "buy" }) },
    { id: "life-hours", icon: GLYPH.clock, label: "Log hours…", also: "life time job search interview prep", group: "Life", run: () => openSearch(undefined, { life: "hours" }) },
    { id: "life-week", icon: LIFE_ICON, label: "Week", also: "life money left spend allowance", says: life.says("week"), group: "Life", run: () => go("/life/week") },
    { id: "life-food", icon: LIFE_ICON, label: "Food", also: "life calories kcal eat meals", says: life.says("food"), group: "Life", run: () => go("/life/food") },
    { id: "life-time", icon: LIFE_ICON, label: "Hours", also: "life time job", says: life.says("hours"), group: "Life", run: () => go("/life/hours") },
    { id: "life-year", icon: LIFE_ICON, label: "This year", also: "life savings plan month salary", says: life.says("year"), group: "Life", run: () => go("/life/year") },
    { id: "life-freedom", icon: LIFE_ICON, label: "Freedom", also: "life free moves job what if", says: life.says("freedom"), group: "Life", run: () => go("/life/freedom") },
    ] : []),
    ...extensions.commands.map((c) => {
      const [, group, short] = /^(.*?): (.*)$/.exec(c.title) ?? [null, "Extensions", c.title];
      return { id: `command:${c.command}`, icon: EXTENSIONS_ICON, label: c.title, group, short, run: () => runCommand(c.command) };
    }),
  ];
}

export function matching(actions: Action[], query: string, loose = false): { action: Action; score: number }[] {
  const phrase = fold(query).trim(), words = phrase.split(/\s+/).filter(Boolean);
  const found = actions.flatMap((action) => {
    const all = fold(`${action.label} ${action.also ?? ""}`);
    const m = scoreWords(words, action.label, (w) => all.includes(w), loose);
    return m ? [{ action, score: m.score + picks.bonus(`action:${action.id}`) }] : [];
  });
  const later = (a: Action) => Number(!fold(a.label).startsWith(phrase));
  return found.sort((a, b) => b.score - a.score || later(a.action) - later(b.action));
}
