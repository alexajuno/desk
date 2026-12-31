import type { Action, KeyGroup } from "../app/define";
import { openIssue } from "../frame/open";
import { newSession } from "../sessions/Dock";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";

export const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "Ctrl ⇧ O", group: "Create", run: () => newSession() },
  { id: "new-issue", icon: GLYPH.pencil, label: "New issue", also: "create add file task ticket", hint: "C", group: "Create", run: () => ui.openCreator() },
];

export const commands = (): Action[] => [
  { id: "open-issue", icon: GLYPH.circle, label: "Open issue…", also: "find jump", group: "Go to", short: "Open issue…", run: openIssue },
];

export const navigation: [string, string][] = [["Open parent issue", "Ctrl ⇧ ↑"]];

export const keys: KeyGroup[] = [
  ["Sub-issues", [["Move down or up", "J K or ↓ ↑"], ["Open the issue", "Enter"], ["Select the issue", "Shift Click"], ["Actions on them", "Right-click"], ["Clear the selection", "Esc"]]],
  ["Issues", [["Next step: Plan, Approve", "Ctrl Enter"], ["Open chat", "I"], ["Save the title", "Enter"], ["Save the description", "Ctrl Enter"]]],
  ["New issue panel", [["From the title to the description", "Enter"], ["Create the issue", "Ctrl Enter"], ["Close, keeping a draft", "Esc"]]],
];
