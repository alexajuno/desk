import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL ?? join(homedir(), ".gitconfig"), HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), changes = await import("../src/changes.ts"), { ofSession } = await import("../src/owners.ts");
const transcripts = join(home, ".claude", "projects", "chat");
mkdirSync(transcripts, { recursive: true });
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const repo = (path: string): string => {
  const top = join(home, path);
  mkdirSync(top, { recursive: true });
  r.in(top, "init", "-q", "-b", "main");
  r.commit("start", { "a.txt": "a\n" }, top);
  return top;
};
const commits = (session: string, made: { top: string; title: string }[]) => {
  const lines = made.flatMap(({ top, title }, n) => {
    const sha = r.commit(title, { [`${title}.txt`]: "b\n" }, top), timestamp = new Date(Number(r.in(top, "log", "-1", "--format=%at", sha)) * 1000).toISOString();
    return [
      { type: "assistant", timestamp, cwd: home, message: { content: [{ type: "tool_use", id: `${n}`, name: "Bash", input: { command: `cd ${top} && git commit -qm ${title}` } }] } },
      { type: "user", timestamp, cwd: home, message: { content: [{ type: "tool_result", tool_use_id: `${n}`, content: "" }] } },
    ];
  });
  writeFileSync(join(transcripts, `${session}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
};
const shown = async (session: string) =>
  (await changes.read(await ofSession(session))).map((c) => [c.name, c.branch, ...c.commits.map((m) => m.title)]).sort();

const one = repo("projects/one"), two = repo("projects/two"), notes = repo("notes");

test("work straight on main in two projects shows both, and not the notes beside them", async () => {
  commits("s-1", [{ top: one, title: "first" }, { top: two, title: "second" }, { top: notes, title: "noted" }]);
  assert.deepEqual(await shown("s-1"), [["one", null, "first"], ["two", null, "second"]]);
});

test("a chat that only wrote notes shows them", async () => {
  commits("s-2", [{ top: notes, title: "alone" }]);
  assert.deepEqual(await shown("s-2"), [["notes", null, "alone"]]);
});

test("a branch in one project and main in another both show", async () => {
  r.in(one, "checkout", "-q", "-b", "feat/x");
  commits("s-3", [{ top: one, title: "branched" }, { top: two, title: "straight" }, { top: notes, title: "aside" }]);
  assert.deepEqual(await shown("s-3"), [["one", "feat/x", "branched"], ["two", null, "straight"]]);
});
