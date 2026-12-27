import type { Action, AppDef } from "../app/define";
import { openIssue } from "../frame/open";
import { newSession } from "../sessions/Dock";
import { ui } from "../store/ui";
import { EXTENSIONS_ICON, GLYPH } from "../ui/icons";
import { onKey } from "./keys";

const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "Ctrl ⇧ O", group: "Create", run: () => newSession() },
  { id: "new-issue", icon: GLYPH.pencil, label: "New issue", also: "create add file task ticket", hint: "C", group: "Create", run: () => ui.openCreator() },
];

const commands = (): Action[] => [
  { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", also: "find jump", group: "Go to", short: "Open issue…", run: openIssue },
];

export const desk: AppDef = {
  id: "desk",
  name: "desk",
  home: "/",
  pages: [
    { id: "extensions", name: "Extensions", keys: "G then X", icon: EXTENSIONS_ICON, rail: false, to: "/extensions", also: "drawio usher" },
  ],
  create,
  creates: ["Create an issue", "C"],
  commands,
  navigation: [["Open parent issue", "Ctrl ⇧ ↑"]],
  keys: [
    ["Sub-issues", [["Move down or up", "J K or ↓ ↑"], ["Open the issue", "Enter"], ["Select the issue", "Shift Click"], ["Actions on them", "Right-click"], ["Clear the selection", "Esc"]]],
    ["Issues", [["Next step: Plan, Approve", "Ctrl Enter"], ["Open chat", "I"], ["Save the title", "Enter"], ["Save the description", "Ctrl Enter"]]],
    ["New issue panel", [["From the title to the description", "Enter"], ["Create the issue", "Ctrl Enter"], ["Close, keeping a draft", "Esc"]]],
  ],
  onKey,
};
