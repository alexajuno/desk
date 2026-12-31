import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), data = join(r.root, "data");
Object.assign(process.env, { HOME: r.root, REIN_DATA: data, REIN_ENV: "test", XDG_RUNTIME_DIR: r.root });
const config = await import("../src/config.ts"), db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts");

after(async () => {
  await db.close();
  r.drop();
});

// A database as rein left it while each chat filed an issue: the tables as they are now, less the chats' state.
async function before(fill: (old: DatabaseSync) => void) {
  mkdirSync(join(data, ".db"), { recursive: true });
  await db.open();
  await db.close();
  const old = new DatabaseSync(config.DB_FILE);
  old.exec("drop trigger chats_changed; alter table chats drop column state");
  fill(old);
  old.close();
}

test("each issue goes into its chat, once", async () => {
  await before((old) => {
    const issue = old.prepare("insert into issues (slug, title, state, labels, links, created, deleted_at) values (?, ?, ?, ?, ?, '2026-12-01T09:00:00', ?)");
    issue.run("one", "One chat", "done", '{"project":"rein","epic":"fold"}', '["jira:ABC-1","jira:ABC-9"]', null);
    issue.run("two", "Two chats", "running", null, null, null);
    issue.run("waits", "Waits", "waiting", null, null, null);
    old.exec("update issues set waiting_on = 'QA' where slug = 'waits'");
    issue.run("none", "No chat", "backlog", '{"project":"rein"}', null, null);
    issue.run("landing", "Landing", "landing", null, null, null);
    issue.run("trashed", "Trashed", "running", '{"project":"rein"}', null, "2026-12-02T09:00:00");
    const chat = old.prepare(`insert into chats (id, kind, title, created, updated, session, issue, bare, named, threads, lead)
      values (?1, 'panel', 'Chat', '2026-12-01T09:00:00', ?2, 's-' || ?1, ?3, 1, ?4, ?5, ?6)`);
    chat.run("a", "2026-12-01T10:00:00", "one", null, '["github:acme:api:1","jira:ABC-1"]', null);
    chat.run("mate", "2026-12-05T10:00:00", "one", null, null, "a");
    chat.run("earlier", "2026-12-01T10:00:00", "two", "Mine", null, null);
    chat.run("later", "2026-12-03T10:00:00", "two", null, null, null);
    chat.run("lands", "2026-12-01T10:00:00", "landing", null, null, null);
    chat.run("waiting", "2026-12-01T10:00:00", "waits", null, null, null);
    chat.run("orphan", "2026-12-01T10:00:00", "trashed", null, null, null);
    chat.run("plain", "2026-12-01T10:00:00", null, "Named", '["jira:ABC-9"]', null);
  });
  await db.open();
  await chats.readIn();
  const told = (id: string) => { const c = chats.load(id); return [c.issue, c.state, c.named, c.labels, c.threads]; };
  const none = undefined;
  assert.deepEqual(told("a"), ["one", "done", "One chat", { project: "rein", epic: "fold" }, ["github:acme:api:1", "jira:ABC-1"]], "a link another chat holds stays there");
  assert.deepEqual(told("mate"), ["one", "done", none, none, none]);
  assert.deepEqual(told("later"), ["two", "running", "Two chats", none, none]);
  assert.deepEqual(told("earlier"), [none, "done", "Mine", none, none]);
  assert.deepEqual(told("lands"), ["landing", "running", "Landing", none, none]);
  assert.deepEqual([chats.load("waiting").state, chats.load("waiting").waiting_on], ["waiting", "QA"]);
  assert.deepEqual(told("orphan"), ["trashed", "done", none, none, none]);
  assert.deepEqual(told("plain"), [none, "done", "Named", none, ["jira:ABC-9"]]);
  assert.equal((await store.load("one")).links?.length, 2);
  assert.equal((await store.load("none")).state, "backlog");

  await chats.setState("a", "running");
  await db.close();
  await db.open();
  await chats.readIn();
  assert.equal(chats.load("a").state, "running");
});

test("what an agent changes on an issue moves on its chat, and nothing else", async () => {
  const i = await store.load("one");
  i.priority = "high";
  await store.save(i);
  assert.equal(chats.load("a").state, "running");
  Object.assign(i, { state: "dropped", labels: { project: "luic" } });
  await store.save(i);
  assert.deepEqual([chats.load("a").state, chats.load("a").labels, chats.load("a").named], ["dropped", { project: "luic" }, "One chat"]);
});
