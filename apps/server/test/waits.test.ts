import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, state = join(home, "usher"), jobs = join(home, "share", "later");
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8995", USHER_STATE: state, XDG_DATA_HOME: join(home, "share") });
const db = await import("../src/db.ts"), pages = await import("../src/pages.ts"), waits = await import("../src/waits.ts");
const { api, drawn, EventEmitter } = await import("../src/extensions.ts");
const { Usher } = await import("../../../extensions/usher/waits.ts");

const follows = join(state, "threads.json"), wakes = join(jobs, "jobs.json");
const program = (name: string, code: string) => {
  const file = join(home, name);
  writeFileSync(file, `#!${process.execPath}\nconst fs = require("node:fs"), [verb, what] = process.argv.slice(2);\n${code}`);
  chmodSync(file, 0o755);
  return file;
};
const keep = (file: string, rows: object[]) => {
  writeFileSync(`${file}.new`, JSON.stringify(rows));
  renameSync(`${file}.new`, file);
};
const usherProgram = program("usher-program", `const kept = ${JSON.stringify(follows)}, rows = JSON.parse(fs.readFileSync(kept, "utf8"));
if (verb === "follow") console.log(JSON.stringify(rows));
else if (what.includes("/locked/")) { console.error("Traceback\\nusher is busy"); process.exit(1); }
else fs.writeFileSync(kept, JSON.stringify(rows.filter((f) => f.link !== what)));`);
const laterProgram = program("later-program", `const kept = ${JSON.stringify(wakes)}, rows = JSON.parse(fs.readFileSync(kept, "utf8"));
if (verb === "list") console.log(JSON.stringify(rows));
else fs.writeFileSync(kept, JSON.stringify(rows.filter((w) => w.name !== what)));`);

const PULL = "https://github.com/acme/shop/pull/48", TICKET = "https://acme.atlassian.net/browse/SHOP-12", SLACK = "https://acme.slack.com/archives/C1/p1700000000000100";
const NEXT = Math.floor(Date.now() / 1000) + 3600;
const job = (name: string, session: string | null, next: number | null = NEXT) => ({ name, at: "09:00", every: false, next, failed: false, sending: false, session, agent: null, folder: home, message: `Look at ${name}` });

let usher: InstanceType<typeof Usher>, provided: { dispose(): unknown }, commands: { usher: string; later: string };

before(async () => {
  mkdirSync(state, { recursive: true });
  mkdirSync(jobs, { recursive: true });
  await db.open();
});
beforeEach(async () => {
  commands = { usher: usherProgram, later: laterProgram };
  keep(follows, [{ link: PULL, kind: "pr", name: "acme/shop#48", session: "a", waiting: 0 }, { link: SLACK, kind: "slack", name: "Lan: is it out", session: "a", waiting: 0 }, { link: TICKET, kind: "jira", name: "SHOP-12", session: "b", waiting: 0 }]);
  keep(wakes, [job("first-batch", "a"), job("sooner", "a", NEXT - 600), job("a-new-chat", null)]);
  const changes = new EventEmitter<void>();
  usher = new Usher({ command: () => commands.usher, laterCommand: () => commands.later, changed: () => changes.fire() });
  provided = api("usher").chats.registerWaitsProvider({
    onDidChangeWaits: changes.event, provideWaits: () => usher.waits(), unfollow: (link) => usher.unfollow(link), cancelWake: (name) => usher.cancelWake(name),
  });
  await usher.look();
});
afterEach(() => {
  usher.stop();
  provided.dispose();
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
  assert.deepEqual(drawn().waits, { a: { follows: 2, wakes: 2, next: (NEXT - 600) * 1000 }, b: { follows: 1, wakes: 0, next: null } });
});

test("a chat's page names each link by its source, and a chat that waits for nothing has none", async () => {
  const page = await pages.waitsOf("a");
  assert.deepEqual(page.follows.map((f) => [f.source, f.name, f.url]), [["github", "acme/shop#48", PULL], ["slack", "Lan: is it out", SLACK]]);
  assert.deepEqual(page.wakes.map((w) => [w.name, w.next, w.message]), [["first-batch", NEXT * 1000, "Look at first-batch"], ["sooner", (NEXT - 600) * 1000, "Look at sooner"]]);
  assert.deepEqual(await pages.waitsOf("c"), { follows: [], wakes: [] });
});

test("stopping one asks its program and leaves the rest", async () => {
  await waits.stop("a", { follow: PULL });
  await waits.stop("a", { wake: "sooner" });
  assert.deepEqual(drawn().waits, { a: { follows: 1, wakes: 1, next: NEXT * 1000 }, b: { follows: 1, wakes: 0, next: null } });
  assert.deepEqual(JSON.parse(readFileSync(wakes, "utf8")).map((w: { name: string }) => w.name), ["first-batch", "a-new-chat"]);
});

test("a chat stops only what it waits for itself", async () => {
  await assert.rejects(waits.stop("a", { follow: TICKET }), { status: 404 });
  await assert.rejects(waits.stop("a", { wake: "a-new-chat" }), { status: 404 });
  await assert.rejects(waits.stop("a", {}), { status: 404 });
  assert.equal(JSON.parse(readFileSync(follows, "utf8")).length, 3);
});

test("a program that refuses says why, and the row stays", async () => {
  const locked = "https://github.com/locked/shop/pull/1";
  keep(follows, [{ link: locked, kind: "pr", name: "locked/shop#1", session: "a", waiting: 0 }]);
  await usher.look();
  await assert.rejects(waits.stop("a", { follow: locked }), { status: 502, message: "usher is busy" });
  assert.equal(waits.of("a").follows.length, 1);
});

test("a follow made outside desk shows by itself", async () => {
  keep(follows, [{ link: TICKET, kind: "jira", name: "SHOP-12", session: "c", waiting: 0 }]);
  await until(() => waits.of("c").follows.length === 1 && !waits.of("b").follows.length);
});

test("a program that is gone takes its rows with it, and one that fails keeps them", async () => {
  commands.later = join(home, "nothing-here");
  await usher.look();
  assert.deepEqual([waits.of("a").wakes, usher.wakes.problem], [[], { missing: true, said: `There is no program ${commands.later}` }]);
  rmSync(follows);
  await usher.look();
  assert.equal(existsSync(follows), false);
  assert.deepEqual([waits.of("a").follows.length, usher.follows.problem?.missing], [2, false]);
});

test("switched off, no chat shows any", () => {
  provided.dispose();
  assert.deepEqual(drawn().waits, {});
});
