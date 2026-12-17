import assert from "node:assert/strict";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), ic = await import("../src/issuecomments.ts"), activity = await import("../src/activity.ts");
const chats = await import("../src/chats.ts");
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

let time = 1_000_000;
activity.clock.now = () => time;
const stubbed = { started: [] as string[] };
const open = {
  find: () => null as string | null,
  open: async (_i: unknown, message: string) => {
    stubbed.started.push(message);
    return "new-session";
  },
};
const chatted = { ...open, find: () => "sess" as string | null };
let n = 0;
const make = async (title = `Issue ${++n}`, as: "you" | "claude" | "desk" = "you") => {
  const i = store.blank(await store.newSlug(title), title);
  await activity.as(as, () => store.save(i));
  return i;
};
const kinds = async (num: number) => (await activity.eventsOf(num)).map((e) => `${e.who}:${e.kind}:${e.was ?? ""}>${e.now ?? ""}`);

beforeEach(() => {
  stubbed.started.length = 0;
  time += 1000;
});

test("a comment with no @claude is a note and sends nothing", async () => {
  const i = await make();
  const got = await ic.start(i.slug, "just a note", open);
  assert.equal(got.message, null);
  assert.equal(got.thread.asked, null);
  assert.equal(got.thread.issue, i.num);
  assert.match(got.thread.id, /^t-[0-9a-f]{6}$/);
  assert.match(got.comment.id, /^c-[0-9a-f]{6}$/);
  assert.deepEqual(stubbed.started, []);
});

test("@claude in any case sends the message, and later comments before it are quoted on a first ask", async () => {
  const i = await make();
  const a = await ic.start(i.slug, "first thought", chatted);
  const b = await ic.reply(a.thread.id, "ask @Claude to look", chatted);
  assert.match(b.message!, new RegExp(`^Reply on DESK-${i.num}, thread ${a.thread.id}\n> The user: first thought\n\nask @Claude to look\n\nAnswer it there: curl -s "http://127.0.0.1:\\d+/api/issues/DESK-${i.num}/comments/${a.thread.id}" --json '\\{"body": "\\.\\.\\."\\}', with "resolve": true only once you did what it asks, never for an answer alone$`));
  assert.equal(b.to, "sess");
});

test("a first comment with @claude gives the Comment message", async () => {
  const i = await make();
  const got = await ic.start(i.slug, "hey @claude fix this", chatted);
  assert.match(got.message ?? "", new RegExp(`^Comment on DESK-${i.num}, thread ${got.thread.id}\nhey @claude fix this\n\nAnswer it there: curl`));
  assert.notEqual(got.thread.asked, null);
});

test("@claude must be a word", async () => {
  const i = await make();
  assert.equal((await ic.start(i.slug, "mail me at a@claude.example or @claudette", open)).message, null);
});

test("a reply in an asked thread goes without @claude, and one in a note does not", async () => {
  const i = await make();
  const asked = await ic.start(i.slug, "@claude look", chatted);
  const reply = await ic.reply(asked.thread.id, "and also this", chatted);
  assert.match(reply.message ?? "", /^Reply on /);
  assert.doesNotMatch(reply.message ?? "", /^Reply on [^\n]*\n>/);
  const note = await ic.start(i.slug, "a note", chatted);
  assert.equal((await ic.reply(note.thread.id, "more notes", chatted)).message, null);
});

test("an issue with no chat gets one, started with the message and the issue's text", async () => {
  const i = await make();
  const got = await ic.start(i.slug, "@claude go", open);
  assert.equal(got.message, null);
  assert.equal(got.to, "new-session");
  assert.equal(stubbed.started.length, 1);
  assert.match(stubbed.started[0], /^Comment on DESK-\d+, thread t-/);
});

test("a chat that could not start keeps the comment, says why, and the next ask quotes it", async () => {
  const i = await make();
  const broken = { ...open, open: async () => { throw new Error("the host is down"); } };
  const got = await ic.start(i.slug, "@claude go", broken);
  assert.equal(got.failed, "the host is down");
  assert.equal(got.to, null);
  assert.equal(got.thread.asked, null);
  assert.deepEqual((await ic.list(i.slug))[0].comments.map((c) => c.body), ["@claude go"]);
  const again = await ic.reply(got.thread.id, "@claude once more", chatted);
  assert.match(again.message!, /> The user: @claude go/);
});

test("an answer comes under the comment, and one that only resolves is allowed", async () => {
  const i = await make();
  const asked = await ic.start(i.slug, "@claude look", open);
  const t = await ic.answer(i.slug, asked.thread.id, { body: "done it" });
  assert.deepEqual(t.comments.map((c) => `${c.author}:${c.body}`), ["you:@claude look", "claude:done it"]);
  assert.equal(t.resolved, null);
  const closed = await ic.answer(i.slug, asked.thread.id, { resolve: true });
  assert.equal(closed.comments.length, 2);
  assert.equal(closed.resolved_by, "claude");
  await assert.rejects(ic.answer(i.slug, asked.thread.id, {}), /empty/);
  assert.equal((await ic.list(i.slug)).length, 1);
});

test("an answer on another issue's thread is refused", async () => {
  const one = await make(), two = await make();
  const t = await ic.start(one.slug, "@claude x", open);
  await assert.rejects(ic.answer(two.slug, t.thread.id, { body: "no" }), (e: { status?: number }) => e.status === 404);
});

test("a reply opens a resolved thread again", async () => {
  const i = await make();
  const t = await ic.start(i.slug, "note", open);
  await ic.resolve(t.thread.id, true);
  assert.notEqual((await ic.list(i.slug))[0].resolved, null);
  await ic.reply(t.thread.id, "more", open);
  assert.equal((await ic.list(i.slug))[0].resolved, null);
});

test("edit sends nothing, delete is the user's own only, and the first comment's goes with its thread", async () => {
  const i = await make();
  const t = await ic.start(i.slug, "@claude one", open);
  const mine = await ic.reply(t.thread.id, "two", open);
  const edited = await ic.edit(mine.comment.id, "two, changed");
  assert.equal(edited.body, "two, changed");
  assert.notEqual(edited.edited, null);
  const theirs = (await ic.answer(i.slug, t.thread.id, { body: "mine" })).comments.at(-1)!;
  await assert.rejects(ic.edit(theirs.id, "x"), (e: { status?: number }) => e.status === 403);
  await assert.rejects(ic.drop(theirs.id), (e: { status?: number }) => e.status === 403);
  await ic.drop(mine.comment.id);
  assert.equal((await ic.list(i.slug))[0].comments.length, 2);
  await ic.drop(t.comment.id);
  assert.deepEqual(await ic.list(i.slug), []);
});

test("a thread survives its issue's rename", async () => {
  const i = await make("Before the rename");
  const t = await ic.start(i.slug, "note", open);
  i.title = "After the rename";
  await store.save(i);
  assert.notEqual(i.slug, "before-the-rename");
  const [kept] = await ic.list(i.slug);
  assert.equal(kept.id, t.thread.id);
});

test("events carry who, and the page's data holds a created one for an issue from before", async () => {
  const i = await make("Eventful", "claude");
  i.state = "running";
  await activity.as("desk", () => store.save(i));
  i.priority = "high";
  i.due = "2026-12-31";
  i.title = "Eventful again";
  i.labels = { project: "desk" };
  await activity.as("you", () => store.save(i));
  i.labels = { epic: "x" };
  await activity.as("you", () => store.save(i));
  const got = await kinds(i.num!);
  assert.deepEqual(got.slice(0, 3), ["claude:created:>", "desk:state:backlog>running", "you:priority:none>high"]);
  assert.ok(got.includes("you:due:>2026-12-31"));
  assert.ok(got.includes("you:title:Eventful>Eventful again"));
  assert.ok(got.includes("you:label:>project:desk"));
  assert.ok(got.includes("you:label:project:desk>"));
  assert.ok(got.includes("you:label:>epic:x"));
});

test("a parent's events hold DESK ids", async () => {
  const p = await make(), c = await make();
  c.parent = p.slug;
  await activity.as("you", () => store.save(c));
  assert.ok((await kinds(c.num!)).includes(`you:parent:>DESK-${p.num}`));
});

test("a state that flips within 5 minutes by the same who updates one event, and deletes it on its return", async () => {
  const i = await make();
  i.state = "running";
  await activity.as("desk", () => store.save(i));
  time += 60;
  i.state = "waiting";
  await activity.as("desk", () => store.save(i));
  assert.deepEqual((await kinds(i.num!)).filter((k) => k.includes("state")), ["desk:state:backlog>waiting"]);
  time += 60;
  i.state = "backlog";
  await activity.as("desk", () => store.save(i));
  assert.deepEqual((await kinds(i.num!)).filter((k) => k.includes("state")), []);
});

test("a change later than 5 minutes, by another who, or after a comment is a new event", async () => {
  const i = await make();
  i.state = "running";
  await activity.as("desk", () => store.save(i));
  time += 400;
  i.state = "waiting";
  await activity.as("desk", () => store.save(i));
  time += 10;
  i.state = "running";
  await activity.as("you", () => store.save(i));
  time += 10;
  await ic.start(i.slug, "note", open);
  time += 10;
  i.state = "done";
  await activity.as("you", () => store.save(i));
  assert.deepEqual((await kinds(i.num!)).filter((k) => k.includes("state")),
    ["desk:state:backlog>running", "desk:state:running>waiting", "you:state:waiting>running", "you:state:running>done"]);
});

test("events of an issue before this table get a created one in the page data", async () => {
  const i = await make();
  await db.sql().query("delete from issue_events where issue = $1", [i.num]);
  const events = await activity.pageEvents(i);
  assert.equal(events[0].kind, "created");
  assert.equal(events[0].who, null);
});

test("an artifact is noted once, at its file's birth", async () => {
  const i = await make();
  await activity.noteFiles(i.num!, [{ name: "a.drawio.svg", at: 5 }]);
  await activity.noteFiles(i.num!, [{ name: "a.drawio.svg", at: 9 }, { name: "b.drawio.svg", at: 7 }]);
  const files = (await activity.eventsOf(i.num!)).filter((e) => e.kind === "file");
  assert.deepEqual(files.map((e) => [e.now, e.at, e.who]), [["a.drawio.svg", 5, null], ["b.drawio.svg", 7, null]]);
});
