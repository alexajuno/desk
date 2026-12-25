import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "desk-since-"));
process.env.HOME = home;
process.env.DESK_DATA = join(home, "data");
const db = await import("../src/db.ts");
await db.open();
after(async () => {
  await db.close();
  rmSync(home, { recursive: true, force: true });
});

const thread = (id: string, line: number) => db.write((tx) => tx.query(
  `insert into diff_threads (id, change, path, start_side, start_line, side, line, quote, created) values ($1, 'c', 'p', 'new', $2, 'new', $2, '', 1)
   on conflict (id) do update set line = excluded.line`, [id, line]));

test("an app back with an older change gets each row it missed once, as it stands now", async () => {
  await thread("a", 1);
  const { log, seq } = await db.snapshot();
  assert.deepEqual(await db.since(log, seq), []);
  await thread("b", 1);
  await thread("a", 2);
  await thread("a", 3);
  await thread("b", 4);
  await db.write((tx) => tx.query("delete from diff_threads where id = 'b'"));
  const missed = (await db.since(log, seq))!;
  assert.deepEqual(missed.map((c) => [c.kind, c.key, c.row && (c.row as { line: number }).line]), [["diff_threads", "a", 3], ["diff_threads", "b", null]]);
  assert.equal(missed.at(-1)!.seq, (await db.snapshot()).seq);
});

test("an app from another run, or ahead of this one, takes every row", async () => {
  const { log, seq } = await db.snapshot();
  assert.equal(await db.since("another", seq), null);
  assert.equal(await db.since(log, seq + 1), null);
  assert.equal(await db.since(log, NaN), null);
});
