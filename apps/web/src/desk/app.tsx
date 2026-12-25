import type { Action, AppDef } from "../app/define";
import { openIssue } from "../frame/open";
import { openSessions } from "../frame/sessionList";
import { keeper } from "../keeper/store";
import { newSession } from "../sessions/Dock";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { CHATS_ICON, EXTENSIONS_ICON, GLYPH, INBOX_ICON, ISSUES_ICON } from "../ui/icons";
import { onKey } from "./keys";

const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "Ctrl ⇧ O", group: "Create", run: () => newSession() },
  { id: "new-issue", icon: GLYPH.pencil, label: "New issue", also: "create add file task ticket todo remind reminder", hint: "C", group: "Create", run: () => ui.openCreator() },
];

const commands = (): Action[] => [
  { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", also: "find jump", hint: "O then I", group: "Go to", short: "Open issue…", run: openIssue },
  ...(keeper.on ? [{ id: "keeper-tell", icon: GLYPH.chat, label: "Tell keeper…", also: "life log hours cash paid buy spend wish", group: "Keeper", run: () => newSession("@keeper ") }] : []),
];

export const desk: AppDef = {
  id: "desk",
  name: "desk",
  home: "/",
  pages: [
    { id: "inbox", name: "Inbox", keys: "G then I", icon: INBOX_ICON, to: "/inbox", count: () => issues.unread.length },
    { id: "issues", name: "Issues", keys: "G then E", icon: ISSUES_ICON, to: "/issues" },
    { id: "chats", name: "Chats", keys: "G then C", icon: CHATS_ICON, to: "/chats", under: ["/sessions"] },
    { id: "sessions", name: "Sessions", keys: "G then S", icon: CHATS_ICON, rail: false, label: "Open sessions", also: "working replied waiting attention", run: () => openSessions(document.querySelector<HTMLElement>(".sessions-open")) },
    { id: "extensions", name: "Extensions", keys: "G then X", icon: EXTENSIONS_ICON, to: "/extensions", also: "pool seat" },
  ],
  create,
  creates: ["Create an issue", "C"],
  commands,
  navigation: [["Open issue", "O then I"], ["Open parent issue", "Ctrl ⇧ ↑"]],
  keys: [
    ["List", [["Move down", "J or ↓"], ["Move up", "K or ↑"], ["Open the issue", "Enter"], ["Collapse or expand the group", "T"], ["Collapse or expand all of them", "Alt Click"], ["Filter", "F"], ["Display options", "Shift V"], ["Switch between list and board", "Ctrl B"]]],
    ["Selection", [["Select the issue", "X or Shift Click"], ["Select up or down", "Shift ↑ or Shift ↓"], ["Select all", "Ctrl A"], ["Change their status", "S"], ["Change their priority", "P"], ["Delete them", "Ctrl Delete"], ["Actions on them", "Right-click"], ["Clear the selection", "Esc"]]],
    ["Issues", [["Next step: Plan, Approve", "Ctrl Enter"], ["Open chat", "I"], ["Open chat, in the Inbox", "Enter"], ["Change status", "S"], ["Change priority", "P"], ["Set due date", "Shift D"], ["Delete the issue", "Ctrl Delete"], ["Actions on a row", "Right-click"], ["Save the title", "Enter"], ["Save the description", "Ctrl Enter"]]],
    ["Chats", [["Move down or up", "J K or ↓ ↑"], ["Open the chat", "Enter or I"], ["Change status", "S"], ["Change priority", "P"], ["Set due date", "Shift D"], ["Pin or unpin the chat", "Shift P"], ["Rename the chat", "R"], ["Delete the chat", "Delete or Backspace"]]],
    ["Inbox", [["Mark as read or unread", "U"], ["Mark all as read", "Alt U"], ["Delete the notification", "Backspace"], ["Delete all read", "Shift Backspace"]]],
    ["New issue panel", [["From the title to the description", "Enter"], ["Create the issue", "Ctrl Enter"], ["Close, keeping a draft", "Esc"]]],
  ],
  onKey,
};
