import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const chatclients = await import("../src/chatclients.ts"), idle = await import("../src/idle.ts"), { OVER } = await import("../src/agents.ts");
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

test("a long chat compacts once it is quiet for 55 minutes, while its cache is warm", () => {
  const now = 1_000_000, at = (minutes: number) => ({ working: false, ended: now - minutes * 60, tokens: OVER + 1 });
  assert.equal(idle.due(at(54), now), false);
  assert.equal(idle.due(at(55), now), true);
  assert.equal(idle.due(at(57), now), true);
  assert.equal(idle.due(at(58), now), false);
  assert.equal(idle.due({ ...at(55), working: true }, now), false);
  assert.equal(idle.due({ ...at(55), tokens: OVER }, now), false);
  assert.equal(idle.due({ ...at(55), ended: null }, now), false);
});

test("only a chat likely to come back compacts", () => {
  for (const state of ["backlog", "running", "waiting", "landing"]) assert.equal(idle.comesBack({ issue: "a" }, state), true, state);
  for (const state of ["done", "dropped"]) assert.equal(idle.comesBack({ issue: "a" }, state), false, state);
  assert.equal(idle.comesBack({}, null), true);
  assert.equal(idle.comesBack({ agent: "sre" }, null), false);
  assert.equal(idle.comesBack({ agent: "qa", issue: "a" }, "running"), true);
  assert.equal(idle.comesBack({ issue: "a", lead: "chat-1" }, "running"), false);
  assert.equal(idle.comesBack({ deleted: "2026-12-17" }, null), false);
});

test("a chat a program keeps comes back, and compacts from a shorter context", () => {
  const now = 1_000_000, quiet = { working: false, ended: now - idle.WARM, tokens: idle.KEPT_OVER + 1 };
  assert.equal(idle.due(quiet, now), false);
  assert.equal(idle.due(quiet, now, idle.KEPT_OVER), true);
  const drop = chatclients.register("accountant", "http://127.0.0.1:9000");
  assert.equal(idle.comesBack({ agent: "accountant" }, null), true);
  assert.equal(idle.comesBack({ agent: "accountant", deleted: "2026-12-24" }, null), false);
  drop();
  assert.equal(idle.comesBack({ agent: "accountant" }, null), false);
});

test("desk shows a chat at rest while it compacts, and hears when that is over", async () => {
  const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 }), id = crypto.randomUUID(), ended = Date.now() - 55 * 60_000;
  const heard: { ended: string[]; compacted: string[] }[] = [];
  turns.onChange((_sessions, ended, compacted) => heard.push({ ended, compacted }));
  turns.connect(ws as unknown as WebSocket);
  const say = async (o: object) => {
    ws.emit("message", JSON.stringify(o));
    await sleep(100);
  };
  const state = { type: "session", id, open: true, prompted: null, replied: null, ended: null };
  await say({ type: "hello", version: "v", sessions: [{ ...state, working: false, replied: ended, ended }] });
  await say({ ...state, working: true, compacting: true });
  assert.equal(turns.working(id), false);
  await say({ ...state, working: false, compacting: false });
  assert.equal(turns.working(id), false);
  assert.equal(Math.round(turns.ended(id)! * 1000), ended);
  assert.deepEqual(heard.flatMap((h) => h.ended), []);
  assert.deepEqual(heard.flatMap((h) => h.compacted), [id]);
  await say({ ...state, working: true, compacting: false });
  assert.equal(turns.working(id), true);
  await say({ ...state, working: false, compacting: false, ended: Date.now() });
  assert.deepEqual(heard.flatMap((h) => h.ended), [id]);
});
