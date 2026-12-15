import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import * as branches from "../src/branches.ts";
import { between } from "../src/diff.ts";
import { numbered, TestRepo } from "./repo.ts";

let r: TestRepo;
beforeEach(() => {
  r = new TestRepo();
  r.commit("start", { "a.txt": numbered(40), "b.txt": numbered(40) });
});
afterEach(() => r.drop());

const paths = async (cwd: string, from: string, to: string) => (await between(cwd, from, to)).map((f) => f.path).sort();
const titles = async (cwd: string, span: branches.Span) => (await branches.commitsOf(cwd, await branches.ownOf(cwd, span))).map((c) => c.title);

test("a branch off main is its own commits", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  r.commit("two", { "a.txt": numbered(40, { 3: "third" }) });
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  assert.equal(span.base, "main");
  assert.deepEqual(await titles(r.top, span), ["one", "two"]);
  assert.deepEqual(await paths(r.top, await branches.startOf(r.top, span), span.tip), ["a.txt", "one.txt"]);
});

test("a branch off dev goes into dev, not main", async () => {
  r.git("checkout", "-q", "-b", "dev");
  r.commit("dev work", { "dev.txt": "d\n" });
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  assert.equal(span.base, "dev");
  assert.deepEqual(await titles(r.top, span), ["one"]);
});

test("a stacked branch shows only what it adds to the one under it", async () => {
  r.git("checkout", "-q", "-b", "feat/under");
  r.commit("under", { "under.txt": "u\n" });
  r.git("checkout", "-q", "-b", "feat/over");
  r.commit("over", { "over.txt": "o\n" });
  const span = (await branches.spanOf(r.top, "feat/over", { others: ["feat/under"] }))!;
  assert.equal(span.base, "feat/under");
  assert.deepEqual(await titles(r.top, span), ["over"]);
  assert.equal((await branches.spanOf(r.top, "feat/under", { others: ["feat/over"] }))!.base, "main");
});

test("main merged into a stacked branch adds none of main's files", async () => {
  r.git("checkout", "-q", "-b", "feat/under");
  r.commit("under", { "under.txt": "u\n" });
  r.git("checkout", "-q", "-b", "feat/over");
  r.commit("over", { "over.txt": "o\n" });
  r.git("checkout", "-q", "main");
  r.commit("someone else", { "else.txt": "e\n", "b.txt": numbered(40, { 30: "theirs" }) });
  r.git("checkout", "-q", "feat/over");
  r.merge("main");
  r.commit("over again", { "b.txt": numbered(40, { 2: "ours", 30: "theirs" }) });
  const span = (await branches.spanOf(r.top, "feat/over", { into: "feat/under" }))!;
  assert.equal(span.base, "feat/under");
  assert.deepEqual(await titles(r.top, span), ["over", "over again"]);
  const files = await between(r.top, await branches.startOf(r.top, span), span.tip);
  assert.deepEqual(files.map((f) => [f.path, f.added, f.deleted]).sort(), [["b.txt", 1, 1], ["over.txt", 1, 0]]);
});

test("a branch landed by a merge keeps its commits and files", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  r.git("checkout", "-q", "main");
  r.merge("feat/one");
  r.git("branch", "-q", "-D", "feat/one");
  const landed = (await branches.landedOf(r.top, span))!;
  assert.equal(landed.tip, span.tip);
  assert.deepEqual(await titles(r.top, landed), ["one"]);
  assert.deepEqual(await paths(r.top, await branches.startOf(r.top, landed), landed.tip), ["one.txt"]);
});

test("a branch landed by a rebase is found as main now holds it", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  r.commit("two", { "two.txt": "2\n" });
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  r.git("checkout", "-q", "main");
  r.commit("someone else", { "else.txt": "e\n" });
  r.git("checkout", "-q", "feat/one");
  r.git("rebase", "-q", "main");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--ff-only", "feat/one");
  r.git("branch", "-q", "-D", "feat/one");
  const landed = (await branches.landedOf(r.top, span))!;
  assert.equal(landed.tip, r.git("rev-parse", "main"));
  assert.deepEqual(await titles(r.top, landed), ["one", "two"]);
  assert.deepEqual(await paths(r.top, await branches.startOf(r.top, landed), landed.tip), ["one.txt", "two.txt"]);
});

test("a branch not landed is not called landed", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  assert.equal(await branches.landedOf(r.top, span), null);
});

test("picked commits show each file from before the first to after the last", async () => {
  const one = r.commit("one", { "a.txt": numbered(40, { 3: "mine" }) });
  r.commit("someone else", { "else.txt": "e\n" });
  const two = r.commit("two", { "a.txt": numbered(40, { 3: "mine", 20: "mine too" }), "new.txt": "n\n" });
  const trees = (await branches.treesOf(r.top, [one, two]))!;
  const files = await between(r.top, trees.from, trees.to);
  assert.deepEqual(files.map((f) => [f.path, f.added, f.deleted]).sort(), [["a.txt", 2, 2], ["new.txt", 1, 0]]);
  assert.equal(files.find((f) => f.path === "a.txt")!.blob, r.blob(two, "a.txt"));
  const only = (await branches.treesOf(r.top, [one]))!;
  assert.deepEqual((await between(r.top, only.from, only.to)).map((f) => [f.path, f.added, f.deleted]), [["a.txt", 1, 1]]);
});

test("a file deleted, renamed or left uncommitted is in the tree", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.git("mv", "a.txt", "moved.txt");
  r.commit("move", { "c.txt": "c\n" });
  r.git("rm", "-q", "b.txt");
  r.write("c.txt", "c\nmore\n");
  r.write("fresh.txt", "f\n");
  const span = (await branches.spanOf(r.top, "feat/one"))!;
  const top = (await branches.repoOf(r.top))!;
  const dirty = await branches.dirtyIn({ ...top, linked: true }, []);
  const tree = (await branches.treeWith(r.top, span.tip, dirty))!;
  const files = await between(r.top, await branches.startOf(r.top, span), tree);
  assert.deepEqual(files.map((f) => [f.path, f.was ?? "", Boolean(f.gone), f.added]).sort(), [
    ["b.txt", "", true, 0], ["c.txt", "", false, 2], ["fresh.txt", "", false, 1], ["moved.txt", "a.txt", false, 0]]);
  assert.equal(r.git("status", "--porcelain").includes("?? fresh.txt"), true);
});

test("a worktree's folder leads to its repository and its branch", async () => {
  const tree = join(r.root, "tree");
  r.git("worktree", "add", "-q", "-b", "feat/tree", tree);
  const repo = (await branches.repoOf(join(tree, "deep", "gone")))!;
  assert.equal(repo.linked, true);
  assert.equal(repo.name, "app");
  assert.equal(repo.common, join(r.top, ".git"));
  assert.equal(await branches.branchAt(tree), "feat/tree");
  assert.deepEqual([...(await branches.worktreesOf(r.top))].sort(), [["feat/tree", tree], ["main", r.top]]);
});

const none = { span: null, landed: false };

test("a branch that went on after it landed shows only what came since", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const open = await branches.follow(r.top, "feat/one", none);
  assert.equal(open.landed, false);
  r.git("checkout", "-q", "main");
  r.merge("feat/one");
  const landed = await branches.follow(r.top, "feat/one", open);
  assert.equal(landed.landed, true);
  assert.deepEqual(await titles(r.top, landed.span!), ["one"]);
  assert.deepEqual(await branches.follow(r.top, "feat/one", landed), landed);
  r.git("checkout", "-q", "feat/one");
  r.commit("two", { "two.txt": "2\n" });
  const again = await branches.follow(r.top, "feat/one", landed);
  assert.equal(again.landed, false);
  assert.deepEqual(await titles(r.top, again.span!), ["two"]);
});

test("a branch deleted before it landed keeps what it was", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const open = await branches.follow(r.top, "feat/one", none);
  r.git("checkout", "-q", "main");
  r.git("branch", "-q", "-D", "feat/one");
  assert.deepEqual(await branches.follow(r.top, "feat/one", open), open);
});

test("a pull request seen first once merged shows what it merged", async () => {
  r.git("checkout", "-q", "-b", "feat/one");
  r.commit("one", { "one.txt": "1\n" });
  const head = r.commit("two", { "two.txt": "2\n" });
  r.git("checkout", "-q", "main");
  r.commit("someone else", { "else.txt": "e\n" });
  const merge = r.merge("feat/one");
  r.git("branch", "-q", "-D", "feat/one");
  const seen = await branches.follow(r.top, "feat/one", none, { pr: { base: "main", head, merge, merged: true } });
  assert.equal(seen.landed, true);
  assert.equal(seen.span!.base, "main");
  assert.deepEqual(await titles(r.top, seen.span!), ["one", "two"]);
  assert.deepEqual(await paths(r.top, await branches.startOf(r.top, seen.span!), seen.span!.tip), ["one.txt", "two.txt"]);
});

test("the commits a chat's commands made are told from everyone else's", async () => {
  const mine = r.commit("mine", { "mine.txt": "m\n" });
  r.commit("someone else", { "else.txt": "e\n" });
  const at = Number(r.git("log", "-1", "--format=%at", mine));
  const repo = (await branches.repoOf(r.top))!;
  const call = { from: at - 1, to: at + 1, said: "git commit", dirs: [r.top] };
  assert.deepEqual((await branches.madeIn(repo, [call], () => true)).map((c) => c.subject), ["mine"]);
  assert.deepEqual(await branches.madeIn(repo, [call], () => false), []);
  assert.deepEqual((await branches.madeIn(repo, [{ ...call, said: 'git commit -m "mine"' }], () => false)).map((c) => c.subject), ["mine"]);
  assert.deepEqual([...(await branches.onTrunk(r.top, [mine]))], [mine]);
  r.git("checkout", "-q", "-b", "feat/one");
  const off = r.commit("off", { "off.txt": "o\n" });
  r.git("checkout", "-q", "-b", "feat/over");
  r.commit("over", { "over.txt": "o\n" });
  assert.deepEqual([...(await branches.onTrunk(r.top, [mine, off]))], [mine]);
  assert.equal(await branches.holding(r.top, off), "feat/one");
});

test("a repository with one branch of another name has that branch as its trunk", async () => {
  r.git("branch", "-q", "-m", "main", "build");
  const sha = r.commit("one", { "one.txt": "1\n" });
  assert.deepEqual([...(await branches.onTrunk(r.top, [sha]))], [sha]);
});
