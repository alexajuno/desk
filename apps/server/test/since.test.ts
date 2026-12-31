import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "rein-since-"));
process.env.HOME = home;
process.env.REIN_DATA = join(home, "data");
const db = await import("../src/db.ts");
await db.open();
after(async () => {
  await db.close();
  rmSync(home, { recursive: true, force: true });
});

const chat = (id: string, title: string) => db.write((tx) => tx.query(
  `insert into chats (id, title, created) values ($1, $2, '2026-12-01T09:00:00') on conflict (id) do update set title = excluded.title`, [id, title]));

test("an app back with an older change gets each row it missed once, as it stands now", async () => {
  await chat("a", "1");
  const { log, seq } = await db.snapshot();
  assert.deepEqual(await db.since(log, seq), []);
  await chat("b", "1");
  await chat("a", "2");
  await chat("a", "3");
  await chat("b", "4");
  await db.write((tx) => tx.query("delete from chats where id = 'b'"));
  const missed = (await db.since(log, seq))!;
  assert.deepEqual(missed.map((c) => [c.kind, c.key, c.row && (c.row as { title: string }).title]), [["chats", "a", "3"], ["chats", "b", null]]);
  assert.equal(missed.at(-1)!.seq, (await db.snapshot()).seq);
});

test("an app from another run, or ahead of this one, takes every row", async () => {
  const { log, seq } = await db.snapshot();
  assert.equal(await db.since("another", seq), null);
  assert.equal(await db.since(log, seq + 1), null);
  assert.equal(await db.since(log, NaN), null);
});
