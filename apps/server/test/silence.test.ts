import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts"), turns = await import("../src/turns.ts");
const silence = await import("../src/silence.ts"), activity = await import("../src/activity.ts"), inbox = await import("../src/inbox.ts");
await db.open();
await chats.readIn();
await inbox.load();
after(async () => {
  await db.close();
  r.drop();
});

const DAY = silence.SILENT;
const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
const say = async (o: object) => {
  ws.emit("message", JSON.stringify(o));
  await sleep(50);
};
turns.connect(ws as unknown as WebSocket);
await say({ type: "hello", version: "v", sessions: [] });

async function quietIssue(title: string, days: number, more: object = {}, threads: string[] = []) {
  const at = Date.now() - days * DAY * 1000, i = store.blank(await store.newSlug(title), title);
  Object.assign(i, { state: "running", ...more });
  await store.save(i);
  await db.sql().query("update issues set updated = $1 where slug = $2", [String(at / 1000), i.slug]);
  const chat = await chats.newChat();
  Object.assign(chat, { bare: true, issue: i.slug, ...(threads.length && { threads }) });
  await chats.save(chat);
  await say({ type: "session", id: chat.session, open: true, working: false, prompted: at, replied: at, ended: at });
  return { slug: i.slug, session: chat.session };
}
const stateOf = async (slug: string) => (await store.load(slug)).state;
const never = async () => false;

test("only an issue In progress with nothing pending settles, a day after the last word", () => {
  const now = 1_000_000, quiet = { state: "running", due: null, lands: false, subIssuesOpen: false, working: false, unread: false, asked: false, last: now - DAY };
  assert.equal(silence.settled(quiet, now), true);
  assert.equal(silence.settled({ ...quiet, last: now - DAY + 1 }, now), false);
  assert.equal(silence.settled({ ...quiet, last: null }, now), false);
  for (const state of ["backlog", "waiting", "landing", "done", "dropped"]) assert.equal(silence.settled({ ...quiet, state }, now), false, state);
  for (const held of ["lands", "subIssuesOpen", "working", "unread", "asked"]) assert.equal(silence.settled({ ...quiet, [held]: true }, now), false, held);
  assert.equal(silence.settled({ ...quiet, due: "2026-12-24" }, now), false);
});

test("a reply asks when its last paragraph holds a question", () => {
  assert.equal(silence.asks("Done.\n\nShall I push it?"), true);
  assert.equal(silence.asks("Why did it fail? The port was taken.\n\nIt is fixed now."), false);
  assert.equal(silence.asks(null), false);
});

test("a day of silence closes the issue, as desk, and a fresh one stays", async () => {
  const old = await quietIssue("Old", 2), fresh = await quietIssue("Fresh", 0.5);
  assert.deepEqual(await silence.round(never), [old.slug]);
  assert.equal(await stateOf(old.slug), "done");
  assert.equal(await stateOf(fresh.slug), "running");
  const last = (await activity.eventsOf((await store.load(old.slug)).num!)).at(-1)!;
  assert.deepEqual([last.kind, last.who, last.now], ["state", "desk", "done"]);
});

test("an open pull request or ticket, and an open sub-issue, hold it", async () => {
  const pr = await quietIssue("With a PR", 2, {}, ["github:acme:api:1"]), parent = await quietIssue("Parent", 2);
  await quietIssue("Child", 0, { parent: parent.slug });
  assert.deepEqual(await silence.round(async () => true), []);
  assert.deepEqual(await silence.round(never), [pr.slug]);
  assert.equal(await stateOf(parent.slug), "running");
});

test("writing in a done chat reopens it, keeping where it landed, and the day starts again", async () => {
  const { slug, session } = await quietIssue("Landed", 3, { state: "done", landed: "abc123 on main" });
  assert.equal(await silence.reopen(session), true);
  const now = await store.load(slug);
  assert.deepEqual([now.state, now.landed], ["running", "abc123 on main"]);
  assert.deepEqual(await silence.round(never), []);
  assert.equal(await silence.reopen(session), false);
});

test("writing in a dropped or waiting chat leaves its state", async () => {
  for (const state of ["dropped", "waiting"]) {
    const { slug, session } = await quietIssue(`Is ${state}`, 3, { state });
    assert.equal(await silence.reopen(session), false);
    assert.equal(await stateOf(slug), state);
  }
});
