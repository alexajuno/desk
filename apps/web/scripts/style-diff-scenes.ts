export type Step =
  | ["click" | "context" | "hover" | "waitFor", string]
  | ["press", string]
  | ["type", string, string]
  | ["wait", string];

export type Scene = { name: string; path: string; steps?: Step[]; widths?: ("desk" | "phone")[] };

export const SCENES: Scene[] = [
  { name: "inbox", path: "/inbox" },
  { name: "issues", path: "/issues" },
  { name: "issues-board", path: "/issues?layout=board" },
  { name: "issue", path: "/issue/{issue}" },
  { name: "issue-done", path: "/issue/{done}" },
  { name: "issue-chatless", path: "/issue/{plain}" },
  { name: "issue-parent", path: "/issue/{parent}" },
  { name: "session", path: "/sessions/{session}" },
  { name: "chats", path: "/chats" },
  { name: "extensions", path: "/extensions" },
  { name: "settings-preferences", path: "/settings/preferences" },
  { name: "settings-workflow", path: "/settings/workflow" },
  { name: "design", path: "/design", widths: ["desk"] },
  { name: "search", path: "/inbox", steps: [["press", "Control+k"]] },
  { name: "keys", path: "/inbox", steps: [["press", "Control+/"]] },
  { name: "creator", path: "/issues", steps: [["press", "c"]] },
];
