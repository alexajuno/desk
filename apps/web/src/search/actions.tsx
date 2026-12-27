// Linear's Cmd K, in the search box: what you can do, beside what you can find ("i want this omnibox to be the center
// of the app", the user, 17 Nov). On a chat, its own actions come first, under its chip; the app's come after. Each shows its key, so the box teaches the keys it stands in for.
import type { ReactNode } from "react";
import { finish, finishWord } from "../agents/acts";
import { rowOf } from "../agents/listing";
import { type Action, appAt, everywhere } from "../app/define";
import { go } from "../app/nav";
import { fold } from "../lib/desk";
import { copyId, copyUrl, remove, setField } from "../issues/actions";
import { slugHere } from "../issues/here";
import { fieldMenu } from "../issues/menus";
import { labelMenu } from "../issues/labels";
import { deletable, pin, pinned, removeChat, renameMenu } from "../sessions/chatActions";
import { openContext } from "../sessions/ContextCard";
import { Ring } from "../sessions/Dock";
import { opened, renameChat } from "../sessions/live";
import { scale, tokens } from "../sessions/models";
import { apps } from "../store/apps";
import { extensions, runCommand } from "../store/extensions";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { EXTENSIONS_ICON, fieldIcon, GLYPH } from "../ui/icons";
import { openApps } from "../frame/Apps";
import { scoreWords } from "./fuzzy";
import { picks } from "./picks";

export type { Action };
export type Subject = { kind: "issue"; slug: string; title: string } | { kind: "chat"; session: string; title: string };

// What the box acts on as it opens: the chat on screen.
export function subjectNow(): Subject | null {
  const slug = slugHere(), issue = slug ? issues.bySlug.get(slug) : undefined;
  if (issue) return { kind: "issue", slug: issue.slug, title: issue.title };
  const session = /^\/sessions\/([^/]+)$/.exec(location.pathname)?.[1];
  const chat = session && [...(frame.data?.pinned ?? []), ...(frame.data?.chats ?? [])].find((c) => c.session === session);
  return chat ? { kind: "chat", session: chat.session, title: chat.title } : null;
}

// A menu an action opens takes the box's place, as Linear's swaps its list (ui/menu.tsx, openMenu).
const inBox = (icon: ReactNode) => ({ center: true, icon });

function contextActions(session: string): Action[] {
  const s = opened(session), context = s?.meta?.usage?.context;
  if (!s || !context) return [];
  const { window } = scale(context);
  return [{ id: "context", icon: <Ring percent={(context.tokens / window) * 100} />, label: "Context", also: "tokens window compact usage", says: `${tokens(context.tokens)} of ${tokens(window)}`, run: () => openContext(s) }];
}

function issueActions(slug: string): Action[] {
  const i = issues.bySlug.get(slug);
  if (!i) return [];
  const session = issues.sessionOf(slug), row = rowOf(slug), end = finishWord(row);
  return [
    ...(row && end ? [{ id: "done", icon: fieldIcon("state", "done"), label: "Mark as done", also: "finish close complete", hint: "Ctrl ↵", run: () => finish(row) }] : []),
    { id: "status", icon: fieldIcon("state", i.state), label: "Change status…", also: "state move waiting", hint: "S", run: () => fieldMenu(slug, "state", i.state, inBox(fieldIcon("state", i.state))) },
    { id: "priority", icon: fieldIcon("priority", i.priority), label: "Change priority…", hint: "P", run: () => fieldMenu(slug, "priority", i.priority, inBox(fieldIcon("priority", i.priority))) },
    { id: "labels", icon: GLYPH.label, label: "Change labels…", also: "tags", run: () => labelMenu(slug, inBox(GLYPH.label)) },
    { id: "rename", icon: GLYPH.pencil, label: "Rename…", also: "title", run: () => renameMenu(i.title, inBox(GLYPH.pencil), (title) => title && setField(slug, "title", title)) },
    ...(session ? [pinAction(session), ...contextActions(session)] : []),
    { id: "link", icon: GLYPH.link, label: "Copy link", also: "url share", run: () => copyUrl(slug) },
    { id: "id", icon: GLYPH.id, label: "Copy ID", run: () => copyId(slug) },
    { id: "delete", icon: GLYPH.trash, label: "Delete", also: "remove trash", hint: "Ctrl ⌫", run: () => remove(slug, slugHere()) },
  ];
}

const pinAction = (session: string): Action => ({ id: "pin", icon: GLYPH.pin, label: pinned(session) ? "Unpin" : "Pin", run: () => pin(session) });

function chatSubjectActions(session: string, title: string): Action[] {
  return [
    pinAction(session),
    { id: "rename", icon: GLYPH.pencil, label: "Rename…", also: "title", run: () => renameMenu(title, inBox(GLYPH.pencil), (to) => renameChat(session, to), "Enter saves it; empty gives back its own title") },
    ...contextActions(session),
    ...(deletable(session) ? [{ id: "delete", icon: GLYPH.trash, label: "Delete", also: "remove trash", run: () => removeChat(session) }] : []),
  ];
}

export const subjectActions = (s: Subject | null): Action[] =>
  !s ? [] : s.kind === "issue" ? issueActions(s.slug) : chatSubjectActions(s.session, s.title);

const goTo = (short: string) => ({ group: "Go to", short });

export const createActions = (): Action[] => appAt().create();

const pageActions = (): Action[] => appAt().pages.map((p) => ({ id: `go-${p.id}`, icon: p.icon, label: p.label ?? `Go to ${p.name.toLowerCase()}`, also: p.also, hint: p.keys, ...goTo(p.name), run: p.run ?? (() => go(p.to)) }));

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
