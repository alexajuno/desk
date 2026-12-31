import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const silence = await import("../src/silence.ts"), inbox = await import("../src/inbox.ts");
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

async function quietChat(days: number, more: object = {}) {
  const at = Date.now() - days * DAY * 1000, chat = await chats.newChat();
  Object.assign(chat, { bare: true, ...more });
  await chats.save(chat);
  await db.sql().query("update chats set updated = $1 where id = $2", [new Date(at).toISOString(), chat.id]);
  await chats.readIn();
  await say({ type: "session", id: chat.session, open: true, working: false, prompted: at, replied: at, ended: at });
  return chat;
}
const stateOf = (id: string) => chats.load(id).state;
const never = async () => false;

test("only a chat In progress with nothing pending settles, a day after the last word", () => {
  const now = 1_000_000, quiet = { state: "running", working: false, unread: false, asked: false, last: now - DAY };
  assert.equal(silence.settled(quiet, now), true);
  assert.equal(silence.settled({ ...quiet, last: now - DAY + 1 }, now), false);
  assert.equal(silence.settled({ ...quiet, last: null }, now), false);
  for (const state of ["backlog", "waiting", "done", "dropped"]) assert.equal(silence.settled({ ...quiet, state }, now), false, state);
  for (const held of ["working", "unread", "asked"]) assert.equal(silence.settled({ ...quiet, [held]: true }, now), false, held);
});

test("a reply asks when its last paragraph holds a question", () => {
  assert.equal(silence.asks("Done.\n\nShall I push it?"), true);
  assert.equal(silence.asks("Why did it fail? The port was taken.\n\nIt is fixed now."), false);
  assert.equal(silence.asks(null), false);
});

test("a day of silence closes the chat, and a fresh one stays", async () => {
  const old = await quietChat(2), fresh = await quietChat(0.5), gone = await quietChat(2, { deleted: "2026-12-25T09:00:00" });
  assert.deepEqual(await silence.round(never), [old.id]);
  assert.deepEqual([old, fresh, gone].map((c) => stateOf(c.id)), ["done", "running", "running"]);
});

test("a chat relabelled within the day stays, and one only opened does not", async () => {
  const labelled = await quietChat(2), opened = await quietChat(2);
  await chats.save(chats.load(labelled.id));
  await chats.opened(opened.session);
  assert.deepEqual(await silence.round(never), [opened.id]);
  await chats.setState(labelled.id, "done");
});

test("an open pull request or ticket holds it, a teammate's too", async () => {
  const pr = await quietChat(2, { threads: ["github:acme:api:1"] }), lead = await quietChat(2);
  await quietChat(2, { lead: lead.id, teammate: "tess", threads: ["jira:ABC-1"] });
  assert.deepEqual(await silence.round(async () => true), []);
  assert.deepEqual(await silence.round(never), [pr.id, lead.id]);
});

test("writing in a done or waiting chat reopens it, and the day starts again", async () => {
  for (const state of ["done", "waiting"]) {
    const { id, session } = await quietChat(3, { state });
    assert.equal(await silence.reopen(session), true);
    assert.equal(stateOf(id), "running");
    assert.deepEqual(await silence.round(never), []);
    assert.equal(await silence.reopen(session), false);
  }
});

test("writing in a dropped chat leaves its state", async () => {
  const { id, session } = await quietChat(3, { state: "dropped" });
  assert.equal(await silence.reopen(session), false);
  assert.equal(stateOf(id), "dropped");
});
