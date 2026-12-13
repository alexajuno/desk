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
  { name: "issues-hover", path: "/issues", steps: [["hover", ".tree .item"]] },
  { name: "issues-selected", path: "/issues", steps: [["hover", ".tree li:nth-child(2) > .item"], ["press", "x"], ["hover", ".tree li:nth-child(3) > .item"], ["press", "x"], ["hover", ".tree li:nth-child(1) > .item"]] },
  { name: "issues-collapsed", path: "/issues", steps: [["click", ".group-toggle"]] },
  { name: "issues-display", path: "/issues", steps: [["click", ".display-open"], ["waitFor", "[aria-label='Display options'][role=dialog]"]] },
  { name: "issues-filtered", path: "/issues?status=running", steps: [["hover", "button[title='Change the values']"]] },
  { name: "issues-label-hover", path: "/issues", widths: ["desk"], steps: [["hover", ".tree .item > span > span[title]"]] },
  { name: "issues-board-hover", path: "/issues?layout=board", steps: [["hover", ".item[draggable]"], ["press", "x"]] },
  { name: "chats-hover", path: "/chats", steps: [["hover", ".tree .item"]] },
  { name: "chats-display", path: "/chats", steps: [["click", ".display-open"], ["waitFor", "[aria-label='Display options'][role=dialog]"]] },
  { name: "agent", path: "/agent/{agent}" },
  { name: "inbox-open", path: "/inbox?i={inboxread}" },
  { name: "inbox-hover", path: "/inbox", steps: [["hover", ".inbox-row"]] },
  { name: "inbox-filtered", path: "/inbox?from=chat,issue&project=imagenhub,none" },
  { name: "inbox-display", path: "/inbox", steps: [["click", ".display-open"], ["waitFor", "[aria-label='Display options'][role=dialog]"]] },
  { name: "sessions-list", path: "/inbox", widths: ["desk"], steps: [["click", ".sessions-open"], ["hover", ".session-list li[title]"]] },
];
