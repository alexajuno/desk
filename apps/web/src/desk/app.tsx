import type { Action, AppDef } from "../app/define";
import { openIssue } from "../frame/open";
import { openSearch } from "../search/SearchBox";
import { newSession } from "../sessions/Dock";
import { ui } from "../store/ui";
import { CHATS_ICON, EXTENSIONS_ICON, GLYPH } from "../ui/icons";
import { onKey } from "./keys";

const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "Ctrl ⇧ O", group: "Create", run: () => newSession() },
  { id: "new-issue", icon: GLYPH.pencil, label: "New issue", also: "create add file task ticket todo remind reminder", hint: "C", group: "Create", run: () => ui.openCreator() },
];

const commands = (): Action[] => [
  { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", also: "find jump", hint: "O then I", group: "Go to", short: "Open issue…", run: openIssue },
];

export const desk: AppDef = {
  id: "desk",
  name: "desk",
  home: "/",
  pages: [
    { id: "chats", name: "Agents", keys: "G then A", icon: CHATS_ICON, rail: false, label: "Agents", also: "inbox issues sessions to do waiting", run: () => openSearch() },
    { id: "extensions", name: "Extensions", keys: "G then X", icon: EXTENSIONS_ICON, rail: false, to: "/extensions", also: "pool seat" },
  ],
  create,
  creates: ["Create an issue", "C"],
  commands,
  navigation: [["Open issue", "O then I"], ["Open parent issue", "Ctrl ⇧ ↑"]],
  keys: [
    ["Agents and search", [["Open the list", "Ctrl K or G then A"], ["Open the row", "Enter"], ["Show only a project or a status", "Its name, then Tab"], ["Take the filter out", "Backspace"], ["Mark the row done", "Ctrl Enter"], ["Actions on the row", "→"], ["Commands", ">"]]],
    ["Sub-issues", [["Move down or up", "J K or ↓ ↑"], ["Open the issue", "Enter"], ["Select the issue", "X or Shift Click"], ["Select up or down", "Shift ↑ or Shift ↓"], ["Select all", "Ctrl A"], ["Change their status", "S"], ["Change their priority", "P"], ["Delete them", "Ctrl Delete"], ["Actions on them", "Right-click"], ["Clear the selection", "Esc"]]],
    ["Issues", [["Next step: Plan, Approve", "Ctrl Enter"], ["Open chat", "I"], ["Change status", "S"], ["Change priority", "P"], ["Set due date", "Shift D"], ["Delete the issue", "Ctrl Delete"], ["Save the title", "Enter"], ["Save the description", "Ctrl Enter"]]],
    ["New issue panel", [["From the title to the description", "Enter"], ["Create the issue", "Ctrl Enter"], ["Close, keeping a draft", "Esc"]]],
  ],
  onKey,
};
