import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, jobs = join(home, "share", "later");
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8995", XDG_DATA_HOME: join(home, "share") });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), pages = await import("../src/pages.ts");
const follows = await import("../src/follows.ts"), waits = await import("../src/waits.ts");
const { drawn } = await import("../src/extensions.ts");

const wakes = join(jobs, "jobs.json"), later = join(home, ".claude", "skills", "later", "later");
const program = () => {
  writeFileSync(later, `#!${process.execPath}\nconst fs = require("node:fs"), [verb, what] = process.argv.slice(2), kept = ${JSON.stringify(wakes)}, rows = JSON.parse(fs.readFileSync(kept, "utf8"));
if (verb === "list") console.log(JSON.stringify(rows));
else if (what === "locked") { console.error("Traceback\\nlater is busy"); process.exit(1); }
else fs.writeFileSync(kept, JSON.stringify(rows.filter((w) => w.name !== what)));`);
  chmodSync(later, 0o755);
};
const keep = (rows: object[]) => {
  writeFileSync(`${wakes}.new`, JSON.stringify(rows));
  renameSync(`${wakes}.new`, wakes);
};

const PULL = "https://github.com/acme/widgets/pull/48", TICKET = "https://example.atlassian.net/browse/SHOP-12", SLACK = "https://example.slack.com/archives/C1/p1700000000000100";
const NEXT = Math.floor(Date.now() / 1000) + 3600;
const job = (name: string, session: string | null, next: number | null = NEXT) => ({ name, at: "09:00", every: false, next, failed: false, sending: false, session, agent: null, folder: home, message: `Look at ${name}` });

let a = "", b = "", c = "";
const followed = async (link: string, kind: string, session: string, about: object) =>
  db.sql().query("insert into follows (link, kind, session, made, about, items) values ($1, $2, $3, 0, $4, '[]')", [link, kind, session, about]);

before(async () => {
  mkdirSync(jobs, { recursive: true });
  mkdirSync(join(home, ".claude", "skills", "later"), { recursive: true });
  await db.open();
  await chats.readIn();
  [a, b, c] = [(await chats.newChat()).session, (await chats.newChat()).session, (await chats.newChat()).session];
});
beforeEach(async () => {
  program();
  await db.sql().query("delete from follows");
  await followed(PULL, "pr", a, { repo: "acme/widgets", number: 48 });
  await followed(SLACK, "slack", a, { name: "Lan: is it out" });
  await followed(TICKET, "jira", b, { key: "SHOP-12" });
  keep([job("first-batch", a), job("sooner", a, NEXT - 600), job("a-new-chat", null)]);
  await follows.open();
  await waits.open();
});
afterEach(() => {
  waits.close();
  follows.close();
});
after(async () => {
  await db.close();
  r.drop();
});

const until = async (what: () => boolean) => {
  for (const end = Date.now() + 5000; !what() && Date.now() < end;) await new Promise((done) => setTimeout(done, 50));
  assert.ok(what());
};

test("the app is told how much each chat waits for, and when it wakes first", () => {
  assert.deepEqual(drawn().waits, { [a]: { follows: 2, wakes: 2, next: (NEXT - 600) * 1000 }, [b]: { follows: 1, wakes: 0, next: null } });
});

test("a chat's page names each link by its source, and a chat that waits for nothing has none", async () => {
  const page = await pages.waitsOf(a);
  assert.deepEqual(page.follows.map((f) => [f.source, f.name, f.url]), [["github", "acme/widgets#48", PULL], ["slack", "Lan: is it out", SLACK]]);
  assert.deepEqual(page.wakes.map((w) => [w.name, w.next, w.message]), [["first-batch", NEXT * 1000, "Look at first-batch"], ["sooner", (NEXT - 600) * 1000, "Look at sooner"]]);
  assert.deepEqual(await pages.waitsOf(c), { follows: [], wakes: [] });
});

test("stopping one unfollows it or asks later, and leaves the rest", async () => {
  await waits.stop(a, { follow: PULL });
  await waits.stop(a, { wake: "sooner" });
  assert.deepEqual(drawn().waits, { [a]: { follows: 1, wakes: 1, next: NEXT * 1000 }, [b]: { follows: 1, wakes: 0, next: null } });
  assert.deepEqual(JSON.parse(readFileSync(wakes, "utf8")).map((w: { name: string }) => w.name), ["first-batch", "a-new-chat"]);
  assert.equal((await db.sql().query("select 1 from follows")).rows.length, 2);
});

test("a chat stops only what it waits for itself", async () => {
  await assert.rejects(waits.stop(a, { follow: TICKET }), { status: 404 });
  await assert.rejects(waits.stop(a, { wake: "a-new-chat" }), { status: 404 });
  await assert.rejects(waits.stop(a, {}), { status: 404 });
});

test("later refusing says why, and the row stays", async () => {
  keep([job("locked", a)]);
  await until(() => waits.of(a).wakes[0]?.name === "locked");
  await assert.rejects(waits.stop(a, { wake: "locked" }), { status: 502, message: "later is busy" });
  assert.equal(waits.of(a).wakes.length, 1);
});

test("a wake set outside rein shows by itself", async () => {
  keep([job("elsewhere", c)]);
  await until(() => waits.of(c).wakes.length === 1 && !waits.of(a).wakes.length);
});

test("later failing keeps its rows and says so in the window's bar, and later gone takes them", async () => {
  writeFileSync(later, `#!${process.execPath}\nprocess.exit(1);`);
  keep([]);
  await until(() => drawn().bar.length === 1);
  assert.equal(waits.of(a).wakes.length, 2);
  rmSync(later);
  keep([job("x", a)]);
  await until(() => !waits.of(a).wakes.length);
  assert.deepEqual(drawn().bar, []);
});

test("a test copy that shares the user's jobs never runs later", async () => {
  waits.close();
  const kept = process.env.XDG_DATA_HOME!;
  for (const shared of [undefined, join(home, ".local", "share")]) {
    if (shared) process.env.XDG_DATA_HOME = shared;
    else delete process.env.XDG_DATA_HOME;
    writeFileSync(later, `#!/bin/sh\ntouch ${home}/ran\n`);
    await waits.open();
    assert.deepEqual([waits.of(a).wakes, existsSync(join(home, "ran"))], [[], false]);
    await assert.rejects(waits.stop(a, { wake: "first-batch" }), { status: 404 });
  }
  process.env.XDG_DATA_HOME = kept;
});
