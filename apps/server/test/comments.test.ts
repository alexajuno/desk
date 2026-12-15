import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import * as branches from "../src/branches.ts";
import { sit, where, type Side, type Thread } from "../src/comments.ts";
import { between } from "../src/diff.ts";
import { weigh } from "../src/reviews.ts";
import { numbered, TestRepo } from "./repo.ts";

let r: TestRepo;
beforeEach(() => {
  r = new TestRepo();
  r.commit("start", { "a.txt": numbered(40) });
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "a.txt": numbered(40, { 20: "mine", 21: "mine too" }) });
});
afterEach(() => r.drop());

const files = async () => {
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  return between(r.top, await branches.startOf(r.top, span), span.tip);
};
const on = async (start: number, end = start, side: Side = "new", startSide: Side = side): Promise<Thread> => {
  const [f] = await files();
  return { id: "t-000001", change: "ch-1", path: f.path, blob: f.blob ?? null, old: f.old ?? null, start_side: startSide, start_line: start, side, line: end,
    quote: "", created: 0, resolved: null, resolved_by: null, fixed_in: null };
};
const seen = async (t: Thread) => (await sit(r.top, [t], await files(), true))[0].threads;

test("a thread stays on its line while the file does", async () => {
  assert.deepEqual(await seen(await on(20)), [{ id: "t-000001", start_line: 20, line: 20 }]);
});

test("lines added above move a thread down with its line", async () => {
  const t = await on(20, 21);
  r.commit("two", { "a.txt": `new\nnew\nnew\n${numbered(40, { 20: "mine", 21: "mine too" })}` });
  assert.deepEqual(await seen(t), [{ id: "t-000001", start_line: 23, line: 24 }]);
});

test("a change to its lines makes a thread outdated", async () => {
  const t = await on(20, 21);
  r.commit("two", { "a.txt": numbered(40, { 20: "mine", 21: "redone" }) });
  assert.deepEqual(await seen(t), [{ id: "t-000001", outdated: true }]);
});

test("a line put between its lines makes a thread outdated, one put just after does not", async () => {
  const t = await on(20, 21);
  r.commit("two", { "a.txt": numbered(40, { 20: "mine\nbetween", 21: "mine too" }) });
  assert.deepEqual(await seen(t), [{ id: "t-000001", outdated: true }]);
  r.commit("three", { "a.txt": numbered(40, { 20: "mine", 21: "mine too\nafter" }) });
  assert.deepEqual(await seen(t), [{ id: "t-000001", start_line: 20, line: 21 }]);
});

test("a thread on a deleted line sits on the old side, as it was before the branch", async () => {
  const t = await on(20, 20, "old");
  r.commit("two", { "a.txt": `new\n${numbered(40, { 20: "mine", 21: "mine too" })}` });
  assert.deepEqual(await seen(t), [{ id: "t-000001", start_line: 20, line: 20 }]);
});

test("a thread from a deleted line to an added one moves each end on its own side", async () => {
  const t = await on(20, 21, "new", "old");
  r.commit("two", { "a.txt": `new\n${numbered(40, { 20: "mine", 21: "mine too" })}` });
  assert.deepEqual(await seen(t), [{ id: "t-000001", start_line: 20, line: 22 }]);
});

test("a thread follows its file through a rename", async () => {
  const t = await on(20);
  r.git("mv", "a.txt", "b.txt");
  r.commit("two", {});
  assert.deepEqual(await seen(t), [{ id: "t-000001", start_line: 20, line: 20 }]);
});

test("the diff since a review holds the threads on its own lines", async () => {
  const [was] = await files();
  const tick = { path: "a.txt", old: was.old ?? null, blob: was.blob ?? null }, t = await on(21);
  r.commit("two", { "a.txt": numbered(40, { 2: "top\nmore", 20: "mine", 21: "mine too" }) });
  const [f] = await sit(r.top, [t], (await weigh(r.top, [tick], await files())).files, true);
  assert.deepEqual(f.since!.threads, [{ id: "t-000001", start_line: 22, line: 22 }]);
});

test("picked commits hold no outdated threads", async () => {
  const t = await on(20);
  r.commit("two", { "a.txt": numbered(40, { 20: "redone" }) });
  assert.deepEqual((await sit(r.top, [t], await files(), false))[0].threads, []);
});

test("a message names the repository only when there are several", async () => {
  const t = await on(20, 21);
  assert.equal(where(t), "a.txt:20-21");
  assert.equal(where(t, "api"), "api/a.txt:20-21");
});
