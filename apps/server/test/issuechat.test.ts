import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8995" });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts");
let app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;
const folder = join(home, ".claude", "projects", "p");

before(async () => {
  mkdirSync(folder, { recursive: true });
  await db.open();
  await chats.readIn();
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

type Line = Record<string, unknown>;
let made = 0, last: string | null = null;
const entry = (rest: Line): Line => {
  const uuid = `00000000-0000-0000-0000-${String(++made).padStart(12, "0")}`, line = { parentUuid: last, uuid, timestamp: "2026-12-25T05:00:00.000Z", ...rest };
  last = uuid;
  return line;
};
const you = (content: unknown, rest: Line = {}) => entry({ type: "user", message: { content }, ...rest });
const claude = (block: Line) => entry({ type: "assistant", message: { id: `m${made}`, content: [block] } });
const says = (text: string) => claude({ type: "text", text });
const runs = (tool: string) => [
  claude({ type: "thinking", thinking: "hmm" }),
  claude({ type: "tool_use", id: tool, name: "Bash", input: { command: "ls" } }),
  you([{ type: "tool_result", tool_use_id: tool, content: "out" }]),
];

async function issue(title: string) {
  const i = store.blank(await store.newSlug(title), title);
  await store.save(i);
  return i;
}

async function chatOn(title: string, lines: () => Line[]) {
  const i = await issue(title), chat = await chats.newChat();
  chat.issue = i.slug;
  await chats.save(chat);
  made = 0;
  last = null;
  const file = join(folder, `${chat.session}.jsonl`);
  writeFileSync(file, lines().map((l) => `${JSON.stringify(l)}\n`).join(""));
  return { id: store.idOf(i), slug: i.slug, session: chat.session, file };
}

const get = (url: string) => app.inject({ url });
const read = async (ref: string, query = "") => (await get(`/api/issues/${ref}/chat${query}`)).json();
const pairs = (body: { turns: { n: number; user: string; reply: string | null }[] }) => body.turns.map((t) => [t.n, t.user, t.reply]);

test("a turn is a message and the last words before the next, by ID or slug", async () => {
  const c = await chatOn("Fix the redirect", () => [
    you("why does login land on /"),
    says("Let me look."),
    ...runs("toolu_1"),
    says("The page is dropped."),
    you("fix it"),
    says("On it."),
    ...runs("toolu_2"),
    says("Fixed."),
    you("and the tests?"),
    ...runs("toolu_3"),
  ]);
  const body = await read(c.id);
  assert.deepEqual({ ...body, turns: undefined }, { id: c.id, title: "Fix the redirect", chat: c.session, turns: undefined, earlier: null });
  assert.deepEqual(pairs(body), [[1, "why does login land on /", "The page is dropped."], [2, "fix it", "Fixed."], [3, "and the tests?", null]]);
  assert.equal(body.turns[0].at, "2026-12-25T05:00:00.000Z");
  assert.deepEqual(await read(c.slug), body);
});

test("what no person typed starts no turn", async () => {
  const c = await chatOn("Watch the build", () => [
    you("open the pull request\n\nAttached file: /tmp/x/plan.pdf"),
    says("Opened."),
    you('<rein-push from="teammate tess finished">\nall green\n</rein-push>'),
    says("Tess is done."),
    you('<usher from="github">\nchecks failed\n</usher>'),
    says("A check failed."),
    entry({ type: "attachment", attachment: { type: "queued_command", prompt: '<rein-push from="bin/move">\nmoved\n</rein-push>' } }),
    entry({ type: "system", subtype: "compact_boundary", content: "Conversation compacted" }),
    you("This session is being continued.", { isCompactSummary: true }),
    you("<command-name>/compact</command-name>\n<command-args>keep the plan</command-args>"),
    you("<local-command-stdout>Compacted</local-command-stdout>"),
    you("<task-notification><summary>Agent finished</summary></task-notification>"),
    says("Rerun passed."),
    you('thanks\n\n<rein-thread id="slack:C1:1">\nbo: hi\n</rein-thread>'),
    says("Sure."),
  ]);
  assert.deepEqual(pairs(await read(c.id)), [[1, "open the pull request\n\nAttached: plan.pdf", "Rerun passed."], [2, "thanks", "Sure."]]);
});

test("a transcript and an id from when rein was desk still read", async () => {
  const c = await chatOn("From before", () => [
    you("look\n\n<desk-thread id=\"slack:C1:1\">\nbo: hi\n</desk-thread>"),
    says("Looking."),
    you('<desk-push from="bin/move">\nmoved\n</desk-push>'),
    says("Moved."),
  ]);
  const body = await read(c.id.replace("REIN", "DESK"));
  assert.equal(body.id, c.id);
  assert.deepEqual(pairs(body), [[1, "look", "Moved."]]);
});

test("a chat that begins with a script's message keeps it as its first turn", async () => {
  const c = await chatOn("Handed on", () => [
    you('<rein-push from="the chat on “Site”">\nfix the footer\n</rein-push>\n\nREIN-9: Fix the footer'),
    says("Looking."),
    you("go on"),
    says("Done."),
  ]);
  assert.deepEqual(pairs(await read(c.id)), [[1, "fix the footer\n\n\nREIN-9: Fix the footer", "Looking."], [2, "go on", "Done."]]);
});

test("an edited message takes the turns it replaced out", async () => {
  const c = await chatOn("Say it again", () => {
    const lines = [you("one"), says("first")], at = last;
    lines.push(you("two"), says("second"), you("three"), says("third"));
    last = at;
    return [...lines, you("two, reworded"), says("second again")];
  });
  assert.deepEqual(pairs(await read(c.id)), [[1, "one", "first"], [2, "two, reworded", "second again"]]);
});

test("the latest turns that fit come first, and before gives the ones before them", async () => {
  const c = await chatOn("A long talk", () => Array.from({ length: 10 }, (_, n) => [you(`ask ${n + 1}`), says("x".repeat(5000))]).flat());
  const ns = (body: { turns: { n: number }[] }) => body.turns.map((t) => t.n);
  const newest = await read(c.id);
  assert.deepEqual([ns(newest), newest.earlier], [[7, 8, 9, 10], 7]);
  const middle = await read(c.id, `?before=${newest.earlier}`);
  assert.deepEqual([ns(middle), middle.earlier], [[3, 4, 5, 6], 3]);
  const first = await read(c.id, "?before=3");
  assert.deepEqual([ns(first), first.earlier], [[1, 2], null]);
  assert.deepEqual(await read(c.id, "?before=99"), newest);
  assert.deepEqual(ns(await read(c.id, "?before=1")), []);
  for (const bad of ["0", "-2", "x", "1.5", ""]) assert.equal((await get(`/api/issues/${c.id}/chat?before=${bad}`)).statusCode, 422, bad);
});

test("a long message is cut in the middle, and one turn always comes", async () => {
  const long = `${"a".repeat(9000)}${"b".repeat(21000)}`;
  const c = await chatOn("A long reply", () => [you("short"), says("y".repeat(8000)), you(long), says(long)]);
  const body = await read(c.id), [turn] = body.turns;
  assert.equal(body.turns.length, 1);
  assert.equal(body.earlier, 2);
  const cut = `${"a".repeat(4000)}\n… 22000 characters left out …\n${"b".repeat(4000)}`;
  assert.equal(turn.user, cut);
  assert.equal(turn.reply, cut);
});

test("no issue, no chat or no transcript is a 404 that says which", async () => {
  const bare = await issue("Parked");
  const none = await get(`/api/issues/${store.idOf(bare)}/chat`);
  assert.equal(none.statusCode, 404);
  assert.deepEqual(none.json(), { detail: `${store.idOf(bare)} has no chat.` });
  const c = await chatOn("Gone", () => [you("hello")]);
  rmSync(c.file);
  const gone = await get(`/api/issues/${c.id}/chat`);
  assert.equal(gone.statusCode, 404);
  assert.deepEqual(gone.json(), { detail: `The transcript of ${c.id}’s chat is gone.` });
  assert.equal((await get("/api/issues/REIN-999/chat")).statusCode, 404);
});
