import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), data = join(r.root, "data");
Object.assign(process.env, { HOME: r.root, DESK_DATA: data, DESK_ENV: "test" });
const config = await import("../src/config.ts"), db = await import("../src/db.ts"), store = await import("../src/issues.ts");

after(async () => {
  await db.close();
  r.drop();
});

const COLUMNS = ["slug", "num", "title", "priority", "state", "parent", "team", "project", "milestone", "due", "labels", "links", "folder", "link",
  "landing", "landed", "lands", "waiting_on", "waiting_since", "review_of", "review_since", "created", "body", "updated", "deleted_at"];

test("a database from when an issue had a due date still loads and saves that issue", async () => {
  mkdirSync(join(data, ".db"), { recursive: true });
  const old = new DatabaseSync(config.DB_FILE);
  old.exec(`create table issues (slug text primary key, num integer, title text not null, priority text not null default 'none',
      state text not null default 'backlog', parent text, team text, project text, milestone text, due text, labels json, links json,
      folder text, link text, landing text, landed text, lands text, waiting_on text, waiting_since text, review_of text,
      review_since text, created text not null, body text not null default '', updated text, deleted_at text);
    create table changed (kind text not null, key text not null, primary key (kind, key));
    create trigger issues_changed after update on issues when ${COLUMNS.map((c) => `old.${c} is not new.${c}`).join(" or ")}
      begin insert into changed values ('issues', new.slug); end;
    insert into issues (slug, num, title, due, labels, created, body)
      values ('pay-rent', 1, 'Pay the rent', '2026-12-25T20:00', '{"kind": "todo"}', '2026-12-01T09:00:00', 'By Friday.')`);
  old.close();

  await db.open();
  const i = await store.load("pay-rent");
  assert.deepEqual([i.title, i.body, i.state, i.labels], ["Pay the rent", "By Friday.", "backlog", { kind: "todo" }]);
  assert.equal("due" in i, false);
  assert.deepEqual((await db.sql().query("select 1 from pragma_table_info('issues') where name = 'due'")).rows, []);
  i.priority = "high";
  await store.save(i);
  assert.equal((await store.load("pay-rent")).priority, "high");

  await db.close();
  await db.open();
  assert.equal((await store.load("pay-rent")).title, "Pay the rent");
});
