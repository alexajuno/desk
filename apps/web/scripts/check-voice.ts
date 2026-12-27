import assert from "node:assert/strict";
import { commandIn, exactAction, fuzzyAction, parse, spokenNumber } from "../src/sessions/voiceMatch.ts";

const actions = [
  { label: "New chat", also: "create add start session" },
  { label: "New issue", also: "create add file task ticket" },
  { label: "Go to inbox" },
  { label: "Go to issues" },
  { label: "Go to chats" },
  { label: "Open sessions", also: "working replied waiting attention" },
  { label: "Open issue…", also: "find jump" },
  { label: "Go to design", also: "tokens components icons colours design system" },
  { label: "Keyboard shortcuts", also: "keys hotkeys keybindings help" },
];

function means(said: string): string {
  const command = commandIn(said);
  if (command === null) return "text";
  const intent = parse(command);
  if (intent.kind === "number") return `REIN-${intent.num}`;
  if (intent.kind !== "name") return intent.kind;
  const exact = exactAction(actions, intent.phrase, intent.name);
  if (exact) return exact.label;
  if (intent.title) return `title: ${intent.title}`;
  return fuzzyAction(actions, intent.name)?.label ?? "nothing";
}

const cases: [string, string][] = [
  ["rein inbox", "Go to inbox"],
  ["Rein, inbox.", "Go to inbox"],
  ["rain in box", "Go to inbox"],
  ["reign issues", "Go to issues"],
  ["ren chats", "Go to chats"],
  ["raine inbox", "Go to inbox"],
  ["rein, go to inbox", "Go to inbox"],
  ["rein new chat", "New chat"],
  ["rein new issue", "New issue"],
  ["rein sessions", "Open sessions"],
  ["rein shortcuts", "Keyboard shortcuts"],
  ["rein, back", "back"],
  ["rein go back", "back"],
  ["rein send", "send"],
  ["Rein, sent.", "send"],
  ["rein clear", "clear"],
  ["rein stop", "stop"],
  ["rein 1468", "REIN-1468"],
  ["Rein-1468", "REIN-1468"],
  ["rein open 1468", "REIN-1468"],
  ["rein open rein 1468", "REIN-1468"],
  ["rein open issue 1,468", "REIN-1468"],
  ["rein open one four six eight", "REIN-1468"],
  ["rein open fourteen sixty eight", "REIN-1468"],
  ["rein open one thousand four hundred and sixty eight", "REIN-1468"],
  ["rein open 14 68", "REIN-1468"],
  ["rein, open the weekly scrum chat", "title: weekly scrum"],
  ["rein open Monday's scrum", "title: monday's scrum"],
  ["rein open issue", "Open issue…"],
  ["rein make me a sandwich", "nothing"],
  ["rein", "nothing"],
  ["rein the", "nothing"],
  ["rein go", "nothing"],
  ["put it on my rein tomorrow", "text"],
  ["the rein inbox is broken", "text"],
  ["desktop notifications are off", "text"],
  ["rein's layout is broken", "text"],
  ["describe the bug", "text"],
];

let failed = 0;
for (const [said, want] of cases) {
  const got = means(said);
  if (got !== want) { failed++; console.log(`${JSON.stringify(said)}: ${got}, wanted ${want}`); }
}
assert.equal(spokenNumber(["and"]), null);
assert.equal(spokenNumber(["twenty"]), 20);
console.log(`${cases.length - failed}/${cases.length} phrases`);
process.exit(failed ? 1 : 0);
