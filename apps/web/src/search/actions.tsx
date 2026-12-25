// Linear's Cmd K, in the search box: what you can do, beside what you can find ("i want this omnibox to be the center
// of the app", the user, 17 Nov). On an issue, or with a row in focus, its own actions come first, under its chip;
// the app's come after. Each shows its key, so the box teaches the keys it stands in for.
import type { ReactNode } from "react";
import { finish, finishWord, startAgent } from "../agents/acts";
import { rowOf } from "../agents/listing";
import { type Action, appAt, everywhere } from "../app/define";
import { go } from "../app/nav";
import { fold } from "../lib/desk";
import { copyId, copyUrl, remove, removeLink, setField, subscribe } from "../issues/actions";
import { refOf, type FollowedThread } from "../issues/followed";
import { addLinkMenu, fieldMenu, parentPicker, threadMenu } from "../issues/menus";
import { labelMenu } from "../issues/labels";
import { chatActions } from "../sessions/chatActions";
import { openSession } from "../sessions/Dock";
import { apps } from "../store/apps";
import { extensions, runCommand } from "../store/extensions";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { datePicker } from "../ui/datepicker";
import { BELL, BELL_OFF, EXTENSIONS_ICON, fieldIcon, GLYPH } from "../ui/icons";
import { openApps } from "../frame/Apps";
import { toast } from "luic";
import { scoreWords } from "./fuzzy";
import { picks } from "./picks";

export type { Action };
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

function threadActions(slug: string): Action[] {
  const { on, muted, all } = issues.followed(slug);
  const turn = async (t: FollowedThread, to: boolean) => {
    if (await subscribe(t.chat!, t.id, to)) toast(`${to ? "Subscribed to" : "Muted"} ${refOf(t)}`);
  };
  return [
    { id: "addlink", icon: GLYPH.link, label: "Add thread…", also: "link jira github slack pull request ticket", run: () => addLinkMenu(slug, inBox(GLYPH.link)) },
    ...(all.length ? [{ id: "open-thread", icon: GLYPH.messages, label: "Open thread…", also: "link jira github slack pull request ticket",
      run: () => threadMenu(slug, "Open thread…", inBox(GLYPH.messages), (t) => t.url, (t) => window.open(t.url, "_blank", "noopener")) }] : []),
    ...(on.length ? [{ id: "mute-thread", icon: BELL_OFF, label: "Mute thread…", also: "unsubscribe silence notifications bell",
      run: () => threadMenu(slug, "Mute thread…", inBox(BELL_OFF), (t) => t.chat && t.on, (t) => turn(t, false)) }] : []),
    ...(muted.length ? [{ id: "subscribe-thread", icon: BELL, label: "Subscribe to thread…", also: "unmute notifications bell",
      run: () => threadMenu(slug, "Subscribe to thread…", inBox(BELL), (t) => t.chat && !t.on, (t) => turn(t, true)) }] : []),
    ...(all.length ? [{ id: "remove-thread", icon: GLYPH.close, label: "Remove thread…", also: "delete unlink unfollow",
      run: () => threadMenu(slug, "Remove thread…", inBox(GLYPH.close), () => true, (t) => removeLink(slug, t.id, t.url || t.id)) }] : []),
  ];
}

function issueActions(slug: string): Action[] {
  const i = issues.bySlug.get(slug);
  if (!i) return [];
  const session = issues.sessionOf(slug);
  const here = (document.querySelector(".issue") as HTMLElement | null)?.dataset.slug ?? null;
  const row = rowOf(slug), end = finishWord(row);
  return [
    ...(session ? [] : [{ id: "start", icon: GLYPH.chat, label: "Start an agent", also: "session chat run begin", run: () => startAgent(slug) }]),
    ...(row && end ? [{ id: "done", icon: fieldIcon("state", "done"), label: "Mark as done", also: "finish close complete", hint: "Ctrl ↵", run: () => finish(row) }] : []),
    { id: "status", icon: fieldIcon("state", i.state), label: "Change status…", also: "state move", hint: "S", run: () => fieldMenu(slug, "state", i.state, inBox(fieldIcon("state", i.state))) },
    { id: "priority", icon: fieldIcon("priority", i.priority), label: "Change priority…", hint: "P", run: () => fieldMenu(slug, "priority", i.priority, inBox(fieldIcon("priority", i.priority))) },
    { id: "labels", icon: GLYPH.label, label: "Change labels…", also: "tags", run: () => labelMenu([slug], inBox(GLYPH.label)) },
    { id: "due", icon: GLYPH.calendar, label: "Set due date…", also: "deadline remind", hint: "⇧ D",
      run: () => datePicker({ ...where(), title: "Due date", current: i.due, kinds: ["day"], time: true, set: (t) => setField(slug, "due", t ?? "") }) },
    { id: "parent", icon: GLYPH.parent, label: "Set parent…", run: () => parentPicker(i.parent, slug, inBox(GLYPH.parent), (to) => { if (to !== (i.parent || "")) setField(slug, "parent", to); }) },
    { id: "sub", icon: GLYPH.plus, label: "Add sub-issue", also: "create child", run: () => ui.openCreator({ parent: slug, parentTitle: i.title }) },
    ...threadActions(slug),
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
    { id: "pin", icon: GLYPH.pin, label: pinned ? "Unpin chat" : "Pin chat", hint: "⇧ P", run: pin },
    { id: "rename", icon: GLYPH.pencil, label: c.issue ? "Rename issue…" : "Rename chat…", hint: "R", run: () => rename(inBox(GLYPH.pencil)) },
    ...(c.issue ? threadActions(c.issue.slug) : []),
    ...(drop ? [{ id: "delete", icon: GLYPH.trash, label: "Delete chat", also: "remove trash", hint: "Del", run: drop }] : []),
  ];
}

export const subjectActions = (s: Subject | null): Action[] =>
  !s ? [] : s.kind === "issue" ? issueActions(s.slug) : chatSubjectActions(s.session);

const goTo = (short: string) => ({ group: "Go to", short });

export const createActions = (): Action[] => appAt().create();

const pageActions = (): Action[] => appAt().pages.filter((p) => p.to).map((p) => ({ id: `go-${p.id}`, icon: p.icon, label: p.label ?? `Go to ${p.name.toLowerCase()}`, also: p.also, hint: p.keys, ...goTo(p.name), run: () => go(p.to!) }));

function switchActions(): Action[] {
  const names = apps.list.get().map((app) => app.name);
  return names.length < 2 ? [] : [
    { id: "switch-app", icon: GLYPH.home, label: "Switch app…", also: names.join(" "), hint: "O then A", ...goTo("Switch app…"), run: openApps },
    { id: "last-app", icon: GLYPH.home, label: "Switch to the last app", also: names.join(" "), hint: "Ctrl `", ...goTo("Last app"), run: apps.last },
  ];
}

export function appActions(): Action[] {
  return [
    ...createActions(),
    ...pageActions(),
    ...switchActions(),
    ...appAt().commands(),
    { id: "settings", icon: GLYPH.sliders, label: "Open settings", also: "preferences config", hint: "Ctrl ,", ...goTo("Settings"), run: () => go("/settings") },
    { id: "go-design", icon: GLYPH.sliders, label: "Go to design", also: "tokens components icons colours design system", ...goTo("Design"), run: () => go("/design") },
    { id: "keys", icon: GLYPH.keys, label: "Keyboard shortcuts", also: "keys hotkeys keybindings help", hint: "Ctrl /", ...goTo("Keyboard shortcuts"), run: () => ui.setKeys(true) },
    ...everywhere(),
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
