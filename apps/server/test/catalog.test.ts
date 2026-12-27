import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts");
const sessions = await import("../src/sessions.ts"), turns = await import("../src/turns.ts");
const transcripts = join(home, ".claude", "projects", "chat");
mkdirSync(transcripts, { recursive: true });
await db.open();
await chats.readIn();
after(async () => {
  await sessions.index();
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

async function chat(written: number, turn?: { prompted: number; ended: number }) {
  const c = await chats.newChat();
  await chats.save(c);
  const path = join(transcripts, `${c.session}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "user", cwd: home, message: { content: "hello" } })}\n`);
  utimesSync(path, written, written);
  if (turn) await say({ type: "session", id: c.session, open: true, working: false, prompted: turn.prompted * 1000, replied: null, ended: turn.ended * 1000, tasks: 0 });
  return c.session;
}

test("a chat is as old as its last turn, whatever wrote to its transcript since, and as its transcript when it had none", async () => {
  const compacted = await chat(5000, { prompted: 900, ended: 1000 }), asked = await chat(5000, { prompted: 2000, ended: 1500 }), plain = await chat(3000);
  const listed = await sessions.catalog();
  assert.deepEqual(listed.map((c) => [c.id, c.moved]), [[plain, 3000], [asked, 2000], [compacted, 1000]]);
});
