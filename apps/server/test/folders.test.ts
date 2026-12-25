import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "", DESK_CONNECT: "0", XDG_RUNTIME_DIR: home, PORT: "8790" });
delete process.env.INVOCATION_ID;
const many = Array.from({ length: 40 }, (_, n) => `many/f${String(n).padStart(2, "0")}`);
const worktree = "projects/site/.claude/worktrees/site-header";
for (const path of ["Documents", "drafts", ".config/nvim", "projects/site/.git", worktree, ...many]) mkdirSync(join(home, path), { recursive: true });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), inbox = await import("../src/inbox.ts"), store = await import("../src/issues.ts");
await db.open();
await chats.readIn();
await inbox.load();
const app = await (await import("../src/app.ts")).create();
await app.ready();
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

const folders = async (q: string) =>
  (await app.inject({ url: `/api/folders?q=${encodeURIComponent(q)}`, headers: { host: "127.0.0.1:8790" } })).json() as string[];

test("a path completes whatever its case, and shows hidden folders once the dot is typed", async () => {
  assert.deepEqual(await folders("~/d"), ["~/Documents", "~/data", "~/drafts"]);
  assert.deepEqual(await folders("~/DOC"), ["~/Documents"]);
  assert.deepEqual(await folders("~/projects/site/"), ["~/projects/site"]);
  assert.deepEqual(await folders("~/projects/site/.c"), ["~/projects/site/.claude"]);
});

test("a path ending in / gives that folder, then every folder it holds", async () => {
  assert.deepEqual(await folders("~/many/"), ["~/many", ...many.map((path) => `~/${path}`)]);
  assert.equal((await folders("~/"))[0], "~");
  assert.deepEqual(await folders("~/gone/"), []);
});

test("a name finds repos, and no worktree or folder that is gone", async () => {
  for (const folder of [worktree, "projects/site-old"]) {
    const i = store.blank(await store.newSlug(folder), folder);
    await store.save(Object.assign(i, { folder: `~/${folder}` }));
  }
  assert.deepEqual(await folders("site"), ["~/projects/site"]);
});
