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
const pages = await import("../src/pages.ts"), inbox = await import("../src/inbox.ts");
await db.open();
await chats.readIn();
await inbox.load();
after(async () => {
  await db.close();
  r.drop();
});

const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
const say = async (o: object) => {
  ws.emit("message", JSON.stringify(o));
  await sleep(50);
};
turns.connect(ws as unknown as WebSocket);
await say({ type: "hello", version: "v", sessions: [] });

const state = (id: string, more: object = {}) => ({ type: "session", id, open: true, working: false, prompted: Date.now(), replied: null, ended: null, tasks: 0, ...more });
const listed = async () => (await pages.framePage()).sessions.map((s) => s.session);

async function chat(more: object = {}) {
  const c = await chats.newChat();
  Object.assign(c, { bare: true, ...more });
  await chats.save(c);
  return c;
}

test("a chat runs while its turn does or anything it left in the background does", async () => {
  const id = (await chat()).session!;
  await say(state(id, { working: true }));
  assert.equal(turns.running(id), true);
  assert.ok((await listed()).includes(id));
  await say(state(id, { tasks: 1 }));
  assert.equal(turns.running(id), true);
  assert.ok((await listed()).includes(id));
  await say(state(id));
  assert.equal(turns.running(id), false);
  assert.ok(!(await listed()).includes(id));
  await say(state(id, { open: false }));
  assert.equal(turns.running(id), false);
});

test("a teammate at work runs its lead, which the bar lists in its place, its own process closed or not", async () => {
  const lead = await chat(), mate = await chat({ lead: lead.id, teammate: "mate" });
  await say(state(lead.session!));
  await say(state(mate.session!, { working: true }));
  assert.equal(turns.running(lead.session!), true);
  assert.deepEqual((await listed()).filter((s) => s === lead.session || s === mate.session), [lead.session]);
  await say(state(lead.session!, { open: false }));
  assert.deepEqual((await listed()).filter((s) => s === lead.session || s === mate.session), [lead.session]);
  await say(state(mate.session!));
  assert.equal(turns.running(lead.session!), false);
  assert.deepEqual((await listed()).filter((s) => s === lead.session || s === mate.session), []);
});
