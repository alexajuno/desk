// Linear's Cmd K, in the search box: what you can do, beside what you can find ("i want this omnibox to be the center
// of the app", the user, 17 Nov). On a chat, its own actions come first, under its chip;
// the app's come after. Each shows its key, so the box teaches the keys it stands in for.
import type { ReactNode } from "react";
import { canFinish, finish, reopen } from "../agents/acts";
import { rowOfSession } from "../agents/listing";
import type { Action } from "../app/define";
import { create } from "../desk/app";
import { go } from "../app/nav";
import { fold } from "../lib/desk";
import { chatLabelMenu } from "../sessions/labels";
import { chatActions } from "../sessions/chatActions";
import { openContext } from "../sessions/ContextCard";
import { Ring } from "../sessions/Dock";
import { opened } from "../sessions/live";
import { scale, tokens } from "../sessions/models";
import * as push from "../lib/push";
import { frame } from "../store/frame";
import { synced } from "../store/synced";
import { ui } from "../store/ui";
import { GLYPH, StateIcon } from "../ui/icons";
import { scoreWords } from "./fuzzy";
import { picks } from "./picks";

export type { Action };
export type Subject = { session: string; title: string };

// What the box acts on as it opens, as Linear's: the chat open on its own page.
export function subjectNow(): Subject | null {
  const chat = rowOfSession(/^\/sessions\/([^/]+)$/.exec(location.pathname)?.[1]);
  return chat ? { session: chat.session, title: chat.title } : null;
}

// A menu an action opens takes the box's place, as Linear's swaps its list (ui/menu.tsx, openMenu).
const inBox = (icon: ReactNode) => ({ center: true, icon });

function contextActions(session: string): Action[] {
  const s = opened(session), context = s?.meta?.usage?.context;
  if (!s || !context) return [];
  const { window } = scale(context);
  return [{ id: "context", icon: <Ring percent={(context.tokens / window) * 100} />, label: "Context", also: "tokens window compact usage", says: `${tokens(context.tokens)} of ${tokens(window)}`, run: () => openContext(s) }];
}

function chatSubjectActions(session: string): Action[] {
  const c = synced.chatOfSession.get(session), row = rowOfSession(session);
  if (!c) return [];
  const pinned = !!frame.data?.pinned.some((p) => p.session === session), { pin, rename, remove: drop } = chatActions(session, row, pinned);
  return [
    ...(row && canFinish(row) ? [{ id: "done", icon: <StateIcon state="done" />, label: "Mark as done", also: "finish close complete", hint: "S", run: () => finish(row) }] : []),
    ...(row && (c.state === "done" || c.state === "dropped") ? [{ id: "open-again", icon: <StateIcon state="running" />, label: "Open again", also: "reopen undo done", hint: "S", run: () => reopen(row) }] : []),
    { id: "labels", icon: GLYPH.label, label: "Change labels…", also: "tags", run: () => chatLabelMenu(session, inBox(GLYPH.label)) },
    { id: "pin", icon: GLYPH.pin, label: pinned ? "Unpin chat" : "Pin chat", hint: "⇧ P", run: pin },
    { id: "rename", icon: GLYPH.pencil, label: "Rename chat…", hint: "R", run: () => rename(inBox(GLYPH.pencil)) },
    ...contextActions(session),
    { id: "delete", icon: GLYPH.trash, label: "Delete chat", also: "remove trash", hint: "Del", run: drop },
  ];
}

export const subjectActions = (s: Subject | null): Action[] =>
  s ? chatSubjectActions(s.session) : [];

const goTo = (short: string) => ({ group: "Go to", short });

export const createActions = (): Action[] => create();

export function appActions(): Action[] {
  return [
    ...createActions(),
    { id: "notify", icon: GLYPH.bell, label: push.notifying() ? "Stop notifying this device" : "Notify this device", also: "push notifications", group: "Notifications", run: () => push.notify(!push.notifying()) },
    { id: "go-design", icon: GLYPH.sliders, label: "Go to design", also: "tokens components icons colours design system", ...goTo("Design"), run: () => go("/design") },
    { id: "keys", icon: GLYPH.keys, label: "Keyboard shortcuts", also: "keys hotkeys keybindings help", hint: "Ctrl /", ...goTo("Keyboard shortcuts"), run: () => ui.setKeys(true) },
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
