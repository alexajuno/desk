import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";
import { edit } from "./settingsfile.ts";

const r = new TestRepo(), home = r.root;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.REIN_SETTINGS;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8993", PATH: join(home, "bin") });
const { DB_FILE } = await import("../src/config.ts");

mkdirSync(dirname(DB_FILE), { recursive: true });
const old = new DatabaseSync(DB_FILE);
old.exec(`create table settings (name text primary key, value json not null);
  create table extensions_off (name text primary key);
  create table root_runs (id text primary key, session text not null, at double precision not null, "user" text not null, command text not null, folder text, exit integer);
  insert into settings values ('parent_auto_close', 'false');
  insert into extensions_off values ('drawio'), ('penpot');
  insert into root_runs values ('1', 's', 1, 'root', 'true', '~', 0)`);
old.close();

const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts");
const settings = await import("../src/settings.ts"), harness = await import("../src/harness.ts"), idle = await import("../src/idle.ts");
const models = await import("../src/models.ts"), { OVER } = await import("../src/agents.ts");
let host: Awaited<ReturnType<typeof fakeHost>>;
let app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;

before(async () => {
  await db.open();
  await settings.open();
  await chats.readIn();
  host = await fakeHost(home, "8993");
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
after(async () => {
  await app.close();
  host.close();
  await db.close();
  r.drop();
});

async function chat() {
  const made = await chats.newChat();
  Object.assign(made, { bare: true });
  await chats.save(made);
  const folder = join(home, ".claude", "projects", "p");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${made.session}.jsonl`), JSON.stringify({ type: "user", cwd: home, message: { role: "user", content: "hello" } }) + "\n");
  return made;
}

test("an older database opens with its rows left as they were, and no settings file is made of them", async () => {
  const rows = async (table: string) => (await db.sql().query(`select * from ${table} order by 1`)).rows.length;
  assert.deepEqual([await rows("settings"), await rows("extensions_off"), await rows("root_runs")], [1, 2, 1]);
  assert.equal(existsSync(settings.FILE), false);
});

test("closing a parent closes its open sub-issues, and the last sub-issue closed closes its parent", async () => {
  const issue = async (title: string, parent: string | null = null) => {
    const i = store.blank(await store.newSlug(title), title);
    i.parent = parent;
    await store.save(i);
    return i.slug;
  };
  const close = async (slug: string, state: string) => store.save(Object.assign(await store.load(slug), { state }));
  const states = async (...slugs: string[]) => Promise.all(slugs.map(async (s) => (await store.load(s)).state));

  const top = await issue("Top"), kid = await issue("Kid", top), grandkid = await issue("Grandkid", kid);
  await close(top, "dropped");
  assert.deepEqual(await states(kid, grandkid), ["dropped", "dropped"]);

  const parent = await issue("Parent"), one = await issue("One", parent), two = await issue("Two", parent);
  await close(one, "done");
  assert.deepEqual(await states(parent), ["backlog"]);
  await close(two, "dropped");
  assert.deepEqual(await states(parent), ["done"]);
});

test("a chat moves folder with no settings file", async () => {
  const { session } = await chat(), to = join(home, "moved");
  mkdirSync(to);
  const moved = await app.inject({ method: "POST", url: `/api/sessions/${session}/move`, payload: { folder: to } });
  assert.equal(moved.statusCode, 200);
  assert.equal(chats.runsIn(chats.agentChatOf(session)!), to);
});

test("a step's end asks for a compaction only with steps left and a long context", async () => {
  const { session } = await chat(), dir = join(home, ".claude", "tasks", session);
  assert.deepEqual(harness.openTasks(session), []);
  mkdirSync(dir, { recursive: true });
  const task = (n: number, status: string) => writeFileSync(join(dir, `${n}.json`), JSON.stringify({ id: String(n), subject: `step ${n}`, status }));
  task(1, "completed");
  task(2, "in_progress");
  task(10, "pending");
  writeFileSync(join(dir, "11.json"), "{");
  assert.deepEqual(harness.openTasks(session), ["step 2", "step 10"]);
  assert.equal(harness.noteFor(["step 2"], OVER), null);
  assert.equal(harness.noteFor([], OVER + 1), null);
  host.say(session, true);
  host.tokens = 153_400;
  await sleep(100);
  const said = await app.inject({ url: `/api/sessions/${session}/step` });
  assert.match(said.json().note, /about 153k tokens, with 2 task\(s\) left \(next: step 2\)\. Compact now/);
});

test("a long chat quiet for 55 minutes is compacted", async () => {
  const { session } = await chat();
  host.tokens = OVER + 1;
  host.rested(session, Date.now() - 56 * 60_000);
  await sleep(100);
  while (!models.context(session)) await sleep(50);
  await idle.round();
  const started = host.started.find((s) => s.id === session) as { compact?: boolean } | undefined;
  assert.equal(started?.compact, true);
});

test("a settings file that does not parse keeps the last values", async () => {
  await edit("voice.command", "say");
  writeFileSync(settings.FILE, "{");
  settings.read();
  assert.equal(settings.value("voice.command"), "say");
  writeFileSync(settings.FILE, "[]");
  settings.read();
  assert.equal(settings.value("voice.command"), "say");
});
