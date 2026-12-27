import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { Row } from "../src/inbox.ts";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), bin = join(r.root, "bin"), projects = join(r.root, ".claude", "projects", "-tmp");
for (const dir of [bin, projects]) mkdirSync(dir, { recursive: true });
Object.assign(process.env, { HOME: r.root, DESK_DATA: join(r.root, "data"), DESK_ENV: "test", PATH: `${bin}:${process.env.PATH}` });
const push = await import("../src/push.ts"), headline = await import("../src/headline.ts"), transcript = await import("../src/transcript.ts");
after(() => r.drop());

const asked = join(r.root, "asked");
function claude(script: string) {
  writeFileSync(join(bin, "claude"), `#!/bin/sh\ncat > ${asked}\n${script}\n`);
  chmodSync(join(bin, "claude"), 0o755);
}
const answers = (result: string, is_error = false) => claude(`cat <<'END'\n${JSON.stringify({ type: "result", result, is_error })}\nEND`);
beforeEach(() => answers("should not be asked"));

let made = 0;
const at = () => new Date().toISOString();
const said = (...content: object[]) => ({ type: "assistant", uuid: `a${made++}`, timestamp: at(), message: { role: "assistant", id: `m${made}`, content } });
const text = (words: string) => ({ type: "text", text: words });
const call = { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } };
function chat(...entries: object[]): string {
  const id = `00000000-0000-4000-8000-${String(made++).padStart(12, "0")}`;
  const lines = [{ type: "user", uuid: `u${made++}`, timestamp: at(), message: { role: "user", content: "go on" } }, ...entries];
  writeFileSync(join(projects, `${id}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return id;
}
const row = (session: string | null, more: Partial<Row> = {}): Row => ({ id: session ?? "due:x", slug: "x", issue: true, session, title: "Gift plan", agent: null, why: "done",
  says: "replied: the issue is done", kind: "needs", waits: false, at: 1, read: null, gone: null, marked: null, source: null, who: null, ...more });

const LONG = `The studio does not pick up, and there are **five hours** left.\n\n1. Call \`033 792 8899\`.\n2. ${"Then write to them. ".repeat(12)}`;

test("a long reply is told in the line written from it", async () => {
  answers("The reply ends on a plan.\n\n<notification>\nCall `033 792 8899` now;\nno answer by 10:30, go to **The Bear Factory**.\n</notification>");
  assert.equal(await push.bodyOf(row(chat(said(text(LONG))))), "Call 033 792 8899 now; no answer by 10:30, go to The Bear Factory.");
});

test("a short reply is told in its own words, without its markdown", async () => {
  assert.equal(await push.bodyOf(row(chat(said(text("Moved: it runs in `~/projects/usher` now, see [the log](https://x.y/z)."))))), "Moved: it runs in ~/projects/usher now, see the log.");
});

test("a reply no line could be written from is told by its opening", async () => {
  const opening = "The studio does not pick up, and there are five hours left.";
  for (const fails of [() => answers("Not logged in", true), () => answers(""), () => answers("The reply is a plan, so I would say to call."), () => claude("exit 1"), () => claude("echo nonsense")]) {
    fails();
    assert.equal(await push.bodyOf(row(chat(said(text(LONG))))), opening);
  }
});

test("an opening under a heading or a picture is the first paragraph with words", () => {
  assert.equal(headline.opening("## Result\n\n![shot](/a.png)\n\nIt works\nnow.\n\nMore."), "It works now.");
  assert.equal(headline.opening("- first\n- second"), "first");
});

test("a chat with no reply to read keeps the words of its Inbox row", async () => {
  assert.equal(await push.bodyOf(row(chat())), "Session replied: the issue is done");
  assert.equal(await push.bodyOf(row("gone", { issue: false, agent: "keeper", says: "replied" })), "keeper replied");
});

test("a thread's news, an alarm and a decision keep their own words", async () => {
  const session = chat(said(text("Something else.")));
  assert.equal(await push.bodyOf(row(session, { source: "jira", says: "mai in IGH-1: still failing" })), "mai in IGH-1: still failing");
  assert.equal(await push.bodyOf(row(null, { why: "due now", says: "Due at 20:00" })), "Due at 20:00");
});

test("a reply still on its way to the transcript is waited for", async () => {
  const id = chat(said(text("I'll look first.")), said(call));
  setTimeout(() => writeFileSync(join(projects, `${id}.jsonl`), `${[{ type: "user", uuid: "u", timestamp: at(), message: { role: "user", content: "go on" } }, said(call), said(text("All 12 pass."))]
    .map((l) => JSON.stringify(l)).join("\n")}\n`), 200);
  assert.equal(await transcript.lastReply(id), "All 12 pass.");
});
