import type { Action } from "../app/define";
import { newSession } from "../sessions/Dock";
import { GLYPH } from "../ui/icons";

export const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session", hint: "C", group: "Create", run: () => newSession() },
];
