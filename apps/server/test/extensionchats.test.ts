import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8997", PATH: join(home, "bin") });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts");
const { api } = await import("../src/extensions.ts");
const desk = api("tickets");
let host: Awaited<ReturnType<typeof fakeHost>>;

before(async () => {
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8997");
});
after(async () => {
  host.close();
  await db.close();
  r.drop();
});

test("a started chat begins on the message, files its issue under the title and follows its threads from its first save", async () => {
  const writes: unknown[] = [];
  const off = chats.onFollows(() => writes.push(chats.follower("jira:QA-1")?.issue));
  const started = await desk.chats.start({ message: "https://acme.atlassian.net/browse/QA-1", title: "QA-1 The export is empty", threads: ["jira:QA-1"] });
  await new Promise((done) => setTimeout(done, 300));
  off();
  assert.equal(host.started.at(-1)!.message, "https://acme.atlassian.net/browse/QA-1");
  const chat = chats.follower("jira:QA-1")!;
  assert.equal(chat.session, started.session);
  assert.equal(chat.bare, true);
  const issue = await store.load(chat.issue!);
  assert.equal(issue.title, "QA-1 The export is empty");
  assert.equal(issue.state, "running");
  assert.equal(issue.folder, "~");
  assert.deepEqual(writes, [chat.issue]);
  const seen = await db.sql().query("select value from meta where name = 'jira since QA-1'");
  assert.equal(seen.rows.length, 1);
  assert.equal(desk.chats.busy("jira:QA-1"), true);
  host.say(started.session, false);
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(desk.chats.busy("jira:QA-1"), false);
  assert.equal(desk.chats.busy("jira:QA-404"), false);
});

test("it runs in the folder given and takes the threads from a chat that had them", async () => {
  const folder = join(home, "projects", "app");
  mkdirSync(folder, { recursive: true });
  const before = chats.follower("jira:QA-1")!;
  const started = await desk.chats.start({ message: "go", title: "Again", folder: "~/projects/app", threads: ["jira:QA-1"] });
  assert.equal(host.started.at(-1)!.cwd, folder);
  assert.equal(chats.follower("jira:QA-1")!.session, started.session);
  assert.deepEqual(chats.load(before.id).threads ?? [], []);
});

test("a session that will not start leaves no chat behind", async () => {
  const count = chats.all().size;
  host.failing = true;
  await assert.rejects(desk.chats.start({ message: "go", title: "No", threads: ["jira:QA-3"] }));
  host.failing = false;
  assert.equal(chats.all().size, count);
  assert.equal(chats.follower("jira:QA-3"), null);
});
