import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts");
const transcripts = join(home, ".claude", "projects", "chat");
mkdirSync(transcripts, { recursive: true });
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function chat(more: Partial<import("../src/chats.ts").Chat> = {}, said = true) {
  const c = await chats.newChat();
  Object.assign(c, more);
  await chats.save(c);
  if (said) writeFileSync(join(transcripts, `${c.session}.jsonl`), "");
  await wait(5);
  return c;
}

test("the latest chat is the one that moved last, with something said in it, neither deleted nor a teammate's", async () => {
  assert.equal(chats.latest(), undefined);
  const older = await chat(), newer = await chat();
  await chat({ deleted: "2026-12-25 23:00" });
  await chat({ lead: newer.id, teammate: "tests" });
  await chat({}, false);
  await wait(1100);
  assert.equal(chats.latest()?.session, newer.session);
  chats.moved(older.session);
  assert.equal(chats.latest()?.session, older.session);
});
