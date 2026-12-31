export type Step =
  | ["click" | "context" | "hover" | "waitFor", string]
  | ["press", string]
  | ["eval", string]
  | ["type", string, string]
  | ["wait", string];

export type Scene = { name: string; path: string; steps?: Step[]; widths?: ("wide" | "phone")[]; keepScroll?: boolean };

const TOP: Step[] = [["eval", "for (const el of document.querySelectorAll('.dock-scroll')) el.scrollTop = 0"], ["wait", "600"]];

export const SCENES: Scene[] = [
  { name: "session", path: "/sessions/{session}" },
  { name: "design", path: "/design", widths: ["wide"] },
  { name: "search", path: "/sessions/{session}", steps: [["press", "Control+k"]] },
  { name: "keys", path: "/sessions/{session}", steps: [["press", "Control+/"]] },
  { name: "agent", path: "/agent/{agent}" },
  { name: "menu-model", path: "/sessions/{session}", steps: [["click", "button[title='Model and effort']"]] },
  { name: "menu-context-card", path: "/sessions/{session}", steps: [["press", "Control+k"], ["type", ".search input", "context"], ["wait", "300"], ["press", "Enter"]] },
  { name: "menu-chat-nav", path: "/sessions/{session}", steps: [["hover", "div[style*='--pitch']"], ["wait", "300"]], widths: ["wide"] },
  { name: "search-query", path: "/sessions/{session}", steps: [["press", "Control+k"], ["type", ".search input", "the"], ["wait", "900"]] },
  { name: "search-commands", path: "/sessions/{session}", steps: [["press", "Control+k"], ["type", ".search input", ">"], ["wait", "300"]] },
  { name: "search-offer", path: "/sessions/{session}", steps: [["press", "Control+k"], ["type", ".search input", "desk"], ["wait", "900"]] },
  { name: "search-scope", path: "/sessions/{session}", steps: [["press", "Control+k"], ["type", ".search input", "waiting"], ["press", "Tab"], ["wait", "300"]] },
  { name: "search-actions", path: "/sessions/{session}", steps: [["press", "Control+k"], ["press", "ArrowRight"], ["wait", "300"]] },
  { name: "search-subject", path: "/sessions/{session}", steps: [["press", "Control+k"], ["wait", "300"]] },
  { name: "tip-apps", path: "/sessions/{session}", steps: [["hover", "[data-ui=app-switch]"], ["wait", "700"]], widths: ["wide"] },
  { name: "keys-typed", path: "/sessions/{session}", steps: [["press", "Control+/"], ["type", ".keys-search input", "go to"]] },
  { name: "viewer", path: "/sessions/{session}", steps: [["eval", "const at = document.querySelector('.panel .scroll') ?? document.body; at.insertAdjacentHTML('beforeend', '<div class=\"body\"><img width=\"80\" height=\"40\" src=\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2780%27 height=%2740%27/%3E\"></div>')"], ["click", ".panel .scroll .body img"]] },
  { name: "menu-apps", path: "/sessions/{session}", steps: [["click", "[data-ui=app-switch]"]], widths: ["wide"] },
  { name: "crashed", path: "/issue/%E0%A4%A", steps: [["wait", "1500"]] },
  { name: "strip", path: "/sessions/{lead}" },
  { name: "strip-tasks", path: "/sessions/{lead}", steps: [["click", "button[title=Tasks]"], ["wait", "300"]] },
  { name: "strip-mates", path: "/sessions/{lead}", steps: [["click", "button[title=Teammates]"], ["click", "[role=option]:not([data-mate])"], ["hover", "[data-mate]"], ["wait", "300"]] },
  { name: "strip-mates-fold", path: "/sessions/{lead}", steps: [["click", "button[title=Teammates]"], ["wait", "300"]] },
  { name: "chat-nav-list", path: "/sessions/{lead}", steps: [["hover", "div[style*='--pitch']"], ["hover", "div[style*='--pitch'] button"], ["wait", "300"]], widths: ["wide"] },
  { name: "chat-nav-list-find", path: "/sessions/{lead}", steps: [["hover", "div[style*='--pitch']"], ["hover", "div[style*='--pitch'] button"], ["type", "input[placeholder='Find a message']", "zzzz"], ["wait", "300"]], widths: ["wide"] },
  { name: "chat-nav-sheet", path: "/sessions/{lead}", steps: [["click", "button[aria-label='Your messages']"], ["wait", "400"]], widths: ["phone"] },
  { name: "chat-nav-sheet-find", path: "/sessions/{lead}", steps: [["click", "button[aria-label='Your messages']"], ["type", "input[placeholder='Find a message']", "zzzz"], ["wait", "300"]], widths: ["phone"] },
  { name: "came", path: "/sessions/{came}", steps: [["eval", "for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0"], ["wait", "600"]] },
  { name: "came-open", path: "/sessions/{came}", steps: [["eval", "for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0"], ["wait", "600"], ["click", "button:has-text('earlier message')"], ["wait", "300"]] },
  { name: "changes", path: "/sessions/{changes}", steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"]] },
  { name: "changes-line-hover", path: "/sessions/{changes}", steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["hover", "[data-place] tr[data-key] > td:last-child"]] },
  { name: "changes-gap-hover", path: "/sessions/{changes}", steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["hover", "[data-place] button[title^='Show']"]] },
  { name: "changes-whole", path: "/sessions/{changes}", steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["click", "[data-place] button[aria-label='Whole file']"], ["wait", "600"]] },
  { name: "changes-step", path: "/sessions/{changes}", steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["click", ":is([title='Next commit'], [data-tip='Next commit'])"], ["hover", ":is([title='Pick a repo or commits'], [data-tip='Pick a repo or commits'])"]] },
  { name: "changes-tree-hover", path: "/sessions/{changes}", widths: ["wide"], steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["hover", "[aria-label=Files] li li button"]] },
  { name: "changes-tree-folded", path: "/sessions/{changes}", widths: ["wide"], steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["click", "[aria-label=Files] button[aria-expanded=true]"], ["hover", "label[title^='Tick']"]] },
  { name: "changes-filter", path: "/sessions/{changes}", widths: ["wide"], steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["type", "[aria-label=Files] input", "zzzz"]] },
  { name: "changes-files-off", path: "/sessions/{changes}", widths: ["wide"], steps: [["press", "Control+Shift+G"], ["waitFor", "[data-place] [data-path] table"], ["click", ":is([title=Files], [data-tip=Files])"], ["hover", ":is([title=Files], [data-tip=Files])"]] },
  { name: "reply-code-hover", path: "/sessions/{codechat}", steps: [["waitFor", "pre"], ["eval", "for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0"], ["wait", "300"], ["hover", "pre"]] },
  { name: "edit-diff", path: "/sessions/{editchat}", steps: [["waitFor", "table"]] },
  { name: "chat-plain", path: "/sessions/{chat}" },
  { name: "chat-mate", path: "/sessions/{mate}" },
  { name: "chat-end", path: "/sessions/{session}", keepScroll: true, steps: [["wait", "1500"]] },
  { name: "chat-mate-end", path: "/sessions/{mate}", keepScroll: true, steps: [["wait", "600"]] },
  { name: "chat-hover", path: "/sessions/{session}", widths: ["wide"], steps: [...TOP, ["hover", ".convo .you"]] },
  { name: "chat-reply-hover", path: "/sessions/{session}", widths: ["wide"], steps: [...TOP, ["hover", ".convo .reply"]] },
  { name: "chat-typed", path: "/sessions/{session}", steps: [["click", ".composer-input"], ["type", ".composer-input", "Hello there, a line typed and not sent"]] },
  { name: "chat-picks", path: "/sessions/{session}", steps: [["click", ".composer-input"], ["type", ".composer-input", "/"], ["wait", "600"]] },
  { name: "chat-stash", path: "/sessions/{session}", steps: [["click", ".composer-input"], ["type", ".composer-input", "Put away for later"], ["press", "Control+s"], ["wait", "300"]] },
  { name: "chat-steps", path: "/sessions/{session}", steps: [...TOP, ["click", ".convo button:has-text('Ran ')"]] },
  { name: "chat-step-open", path: "/sessions/{mate}", steps: [...TOP, ["click", ".convo button:has-text('used')"], ["click", ".convo button:has-text('used') + div button"]] },
  { name: "chat-changes", path: "/sessions/{session}", steps: [["click", "button[role=tab][title^=Changes]"], ["wait", "600"]] },
  { name: "chat-left", path: "/sessions/{session}", steps: [["click", "a[href='/chats'] >> visible=true"], ["wait", "400"]], widths: ["phone"] },
];
