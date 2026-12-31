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
await db.open();
await chats.readIn();
const app = await (await import("../src/app.ts")).create();
await app.ready();
after(async () => {
  await app.close();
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
const state = (id: string, working: boolean, more: object = {}) => say({ type: "session", id, open: true, working, prompted: Date.now(), replied: null, ended: null, tasks: 0, ...more });
const wait = (session: string, on: unknown) => app.inject({ method: "POST", url: `/api/sessions/${session}/waiting`, payload: { on } });
const of = (id: string) => chats.load(id);

test("a chat waits on what its agent says, through the turn that says it, until the next one starts", async () => {
  const { id, session } = await chats.newChat();
  await state(session, true);
  assert.equal((await wait(session, "  QA on\n#570 ")).statusCode, 200);
  assert.deepEqual([of(id).state, of(id).waiting_on], ["waiting", "QA on #570"]);
  await state(session, true, { tasks: 1 });
  await state(session, false, { tasks: 1 });
  assert.equal(of(id).state, "waiting");
  await state(session, false, { compacting: true });
  await state(session, true, { compacting: true });
  await state(session, false);
  assert.equal(of(id).state, "waiting");
  await state(session, true);
  assert.deepEqual([of(id).state, of(id).waiting_on], ["running", undefined]);
  const row = (await db.sql().query<{ waiting_on: string | null }>("select waiting_on from chats where id = $1", [id])).rows[0];
  assert.equal(row.waiting_on, null);
});

test("the reason goes with the state, and a chat the user closed stays closed", async () => {
  const { id, session } = await chats.newChat();
  await wait(session, "a release");
  await chats.setState(id, "done");
  assert.equal(of(id).waiting_on, undefined);
  assert.deepEqual((await wait(session, "QA")).json(), { waiting: false });
  assert.equal(of(id).state, "done");
});

test("a wait with nothing named, or from no chat of rein's, is refused", async () => {
  const { session } = await chats.newChat();
  assert.equal((await wait(session, " ")).statusCode, 422);
  assert.equal((await wait(crypto.randomUUID(), "QA")).statusCode, 404);
});

test("writing in a done or waiting chat reopens it, and in a dropped one does not", async () => {
  const { id, session } = await chats.newChat();
  for (const from of ["done", "waiting"]) {
    await chats.setState(id, from);
    assert.equal(await chats.reopen(session), true);
    assert.equal(of(id).state, "running");
    assert.equal(await chats.reopen(session), false);
  }
  await chats.setState(id, "dropped");
  assert.equal(await chats.reopen(session), false);
  assert.equal(of(id).state, "dropped");
});

test("an agent's call never sets a chat done, and the user's own does", async () => {
  const made = await app.inject({ method: "POST", url: "/api/issues", payload: { title: "Widgets break" } });
  const slug = made.json().slug as string;
  const chat = await chats.newChat();
  chat.issue = slug;
  await chats.save(chat);
  const agent = await app.inject({ method: "PATCH", url: `/api/issues/${slug}`, payload: { state: "done" } });
  assert.equal(agent.statusCode, 200, agent.body);
  assert.equal(of(chat.id).state, "running");
  assert.deepEqual((await wait(chat.session, "QA")).json(), { waiting: true });
  assert.equal(of(chat.id).state, "waiting");

  const store = await import("../src/issues.ts"), activity = await import("../src/activity.ts");
  const issue = await store.load(slug);
  await store.save({ ...issue, state: "running" });
  await activity.as("you", async () => store.save({ ...(await store.load(slug)), state: "done" }));
  assert.equal(of(chat.id).state, "done");
});
