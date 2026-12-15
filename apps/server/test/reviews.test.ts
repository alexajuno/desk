import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import * as branches from "../src/branches.ts";
import { between } from "../src/diff.ts";
import { weigh, type Tick } from "../src/reviews.ts";
import { numbered, TestRepo } from "./repo.ts";

let r: TestRepo;
beforeEach(() => {
  r = new TestRepo();
  r.commit("start", { "a.txt": numbered(40), "b.txt": numbered(40) });
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "a.txt": numbered(40, { 3: "mine" }), "new.txt": "n\n" });
});
afterEach(() => r.drop());

const files = async () => {
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  return between(r.top, await branches.startOf(r.top, span), span.tip);
};
const tickOf = async (path: string): Promise<Tick> => {
  const f = (await files()).find((f) => f.path === path)!;
  return { path, old: f.old ?? null, blob: f.blob ?? null };
};

test("a file ticked and left alone stays reviewed", async () => {
  const got = await weigh(r.top, [await tickOf("a.txt")], await files());
  const f = got.files.find((f) => f.path === "a.txt")!;
  assert.equal(got.reviewed["a.txt"], f.blob);
  assert.equal(f.since, undefined);
  assert.equal(got.reviewed["new.txt"], undefined);
});

test("a later commit on the file gives what changed since the tick", async () => {
  const tick = await tickOf("a.txt");
  r.commit("two", { "a.txt": numbered(40, { 3: "mine", 30: "later" }) });
  const got = await weigh(r.top, [tick], await files()), f = got.files.find((f) => f.path === "a.txt")!;
  assert.equal(got.reviewed["a.txt"], tick.blob);
  assert.deepEqual([f.added, f.deleted], [2, 2]);
  assert.deepEqual([f.since!.path, f.since!.added, f.since!.deleted, f.since!.length], ["a.txt", 1, 1, 40]);
  assert.deepEqual(f.since!.hunks.flatMap((h) => h.lines).filter((l) => l[0] === "+").map((l) => [l[2], l[3]]), [[30, "later"]]);
});

test("main merged in keeps the tick on a file whose own edits are the same", async () => {
  const tick = await tickOf("a.txt");
  r.git("checkout", "-q", "main");
  r.commit("someone else", { "a.txt": numbered(40, { 30: "theirs" }) });
  r.git("checkout", "-q", "feat/one");
  r.merge("main");
  const got = await weigh(r.top, [tick], await files()), f = got.files.find((f) => f.path === "a.txt")!;
  assert.notEqual(f.blob, tick.blob);
  assert.equal(got.reviewed["a.txt"], f.blob);
  assert.equal(f.since, undefined);
});

test("a file ticked, then deleted, is to be read again", async () => {
  const tick = await tickOf("a.txt");
  r.git("rm", "-q", "a.txt");
  r.commit("gone", {});
  const got = await weigh(r.top, [tick], await files());
  assert.equal(got.reviewed["a.txt"], undefined);
  const again = await weigh(r.top, [await tickOf("a.txt")], await files());
  assert.equal(again.reviewed["a.txt"], "gone");
});

test("a tick whose blob git no longer holds is dropped", async () => {
  const got = await weigh(r.top, [{ path: "a.txt", old: null, blob: "1234567890123456789012345678901234567890" }], await files());
  assert.deepEqual(got.reviewed, {});
});
