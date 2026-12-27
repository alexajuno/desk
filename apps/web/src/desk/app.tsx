import type { Action, AppDef } from "../app/define";
import { newSession } from "../sessions/Dock";
import { EXTENSIONS_ICON, GLYPH } from "../ui/icons";
import { onKey } from "./keys";

const create = (): Action[] => [
  { id: "new-chat", icon: GLYPH.chat, label: "New chat", also: "create add start session issue", hint: "C", group: "Create", run: () => newSession() },
];

export const desk: AppDef = {
  id: "desk",
  name: "desk",
  home: "/",
  pages: [
    { id: "extensions", name: "Extensions", keys: "G then X", icon: EXTENSIONS_ICON, rail: false, to: "/extensions", also: "drawio tickets" },
  ],
  create,
  creates: ["New chat", "C or Ctrl ⇧ O"],
  commands: () => [],
  navigation: [],
  keys: [
    ["The open chat", [["Approve", "Ctrl Enter"], ["Change status", "S"], ["Change priority", "P"], ["Delete", "Ctrl Delete"], ["Save the title", "Enter"]]],
  ],
  onKey,
};
