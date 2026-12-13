import assert from "node:assert/strict";
import { commandIn, exactAction, fuzzyAction, parse, spokenNumber } from "../src/sessions/voiceMatch.ts";

const actions = [
  { label: "New chat", also: "create add start session" },
  { label: "New issue", also: "create add file task ticket" },
  { label: "Go to inbox" },
  { label: "Go to issues" },
  { label: "Go to chats" },
  { label: "Open sessions", also: "working replied waiting attention" },
  { label: "Go to extensions", also: "pool seat" },
  { label: "Open issue…", also: "find jump" },
  { label: "Open settings", also: "preferences config" },
  { label: "Go to design", also: "tokens components icons colours design system" },
  { label: "Keyboard shortcuts", also: "keys hotkeys keybindings help" },
  { label: "Go to front door" },
];

function means(said: string): string {
  const command = commandIn(said);
  if (command === null) return "text";
  const intent = parse(command);
  if (intent.kind === "number") return `DESK-${intent.num}`;
  if (intent.kind !== "name") return intent.kind;
  const exact = exactAction(actions, intent.phrase, intent.name);
  if (exact) return exact.label;
  if (intent.title) return `title: ${intent.title}`;
  return fuzzyAction(actions, intent.name)?.label ?? "nothing";
}

const cases: [string, string][] = [
  ["desk inbox", "Go to inbox"],
  ["Desk, inbox.", "Go to inbox"],
  ["disk in box", "Go to inbox"],
  ["desc issues", "Go to issues"],
  ["deck chats", "Go to chats"],
  ["đét inbox", "Go to inbox"],
  ["desk, go to inbox", "Go to inbox"],
  ["desk front door", "Go to front door"],
  ["desk go to front door", "Go to front door"],
  ["desk new chat", "New chat"],
  ["desk new issue", "New issue"],
  ["desk settings", "Open settings"],
  ["desk sessions", "Open sessions"],
  ["desk shortcuts", "Keyboard shortcuts"],
  ["desk extension", "Go to extensions"],
  ["desk, back", "back"],
  ["desk go back", "back"],
  ["desk send", "send"],
  ["Desk, sent.", "send"],
  ["desk clear", "clear"],
  ["desk stop", "stop"],
  ["desk 1468", "DESK-1468"],
  ["Desk-1468", "DESK-1468"],
  ["desk open 1468", "DESK-1468"],
  ["desk open desk 1468", "DESK-1468"],
  ["desk open issue 1,468", "DESK-1468"],
  ["desk open one four six eight", "DESK-1468"],
  ["desk open fourteen sixty eight", "DESK-1468"],
  ["desk open one thousand four hundred and sixty eight", "DESK-1468"],
  ["desk open 14 68", "DESK-1468"],
  ["desk, open the weekly scrum chat", "title: weekly scrum"],
  ["desk open Monday's scrum", "title: monday's scrum"],
  ["desk open issue", "Open issue…"],
  ["desk make me a sandwich", "nothing"],
  ["desk", "nothing"],
  ["desk the", "nothing"],
  ["desk go", "nothing"],
  ["put it on my desk tomorrow", "text"],
  ["the desk inbox is broken", "text"],
  ["desktop notifications are off", "text"],
  ["desk's layout is broken", "text"],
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
