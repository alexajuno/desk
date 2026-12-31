import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), data = join(r.root, "data");
Object.assign(process.env, { HOME: r.root, REIN_DATA: data, REIN_ENV: "test", XDG_RUNTIME_DIR: r.root });
const config = await import("../src/config.ts"), db = await import("../src/db.ts"), store = await import("../src/issues.ts");
const chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts"), inbox = await import("../src/inbox.ts");
const pages = await import("../src/pages.ts"), sessions = await import("../src/sessions.ts");

after(async () => {
  await sessions.index();
  await db.close();
  r.drop();
});

const COLUMNS = ["slug", "num", "title", "priority", "state", "parent", "team", "project", "milestone", "due", "labels", "links", "folder", "link",
  "landing", "landed", "lands", "waiting_on", "waiting_since", "review_of", "review_since", "created", "body", "updated", "deleted_at"];
const CHAT_COLUMNS = ["id", "kind", "title", "created", "updated", "session", "issue", "folder", "cwd", "agent", "bare", "auto", "named", "from",
  "automation", "threads", "unsubscribed", "seen", "deleted", "noted", "labels", "lead", "teammate"];
const ROW_COLUMNS = ["id", "slug", "issue", "session", "title", "agent", "why", "says", "kind", "waits", "at", "read", "gone", "marked", "source", "who"];

const NOW = Math.floor(Date.now() / 1000), BEFORE = NOW - 2900, WOKEN = NOW - 600, ANSWERED = NOW - 500;
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const WAKE_LAST = uuid(1), NEWS = uuid(2), NO_ROW = uuid(3), WROTE_SINCE = uuid(4);

const changedWhen = (table: string, columns: string[]) => `create trigger ${table}_changed after update on ${table}
  when ${columns.map((c) => `old."${c}" is not new."${c}"`).join(" or ")} begin insert or ignore into changed values ('${table}', new.id); end;`;

function chatsThatWereWoken(old: DatabaseSync) {
  old.exec(`create table chats (id text primary key, kind text, title text not null, created text not null, updated text,
      session text not null default '', issue text, folder text, cwd text, agent text, bare boolean not null default false,
      auto boolean not null default false, named text, "from" text, automation text, threads json, unsubscribed json,
      seen double precision, deleted text, noted double precision, labels json, lead text, teammate text);
    create table sessions (id text primary key, open boolean not null default false, working boolean not null default false,
      asks integer not null default 0, prompted double precision, replied double precision, ended double precision,
      cost double precision, tokens double precision, context_tokens double precision, context_max double precision,
      context_parts json, context_at double precision, updated double precision not null);
    create table inbox (id text primary key, slug text not null, issue boolean not null, session text, title text not null,
      agent text, why text not null, says text not null, kind text not null, waits boolean not null, at double precision not null,
      read double precision, gone double precision, marked double precision, source text, who text);
    create table meta (name text primary key, value text not null);
    create table notices (id text primary key, source text not null, thread text not null, place text not null, who text not null,
      text text not null, link text not null default '', at double precision not null, verdict text,
      why text not null default '', chat text, wake text, mine integer not null default 0);
    create table wakes (id text primary key, chat text not null, session text not null, thread text not null,
      messages integer not null, at double precision not null, before double precision, verdict text,
      why text not null default '', answered double precision, error text not null default '', spent double precision,
      spent_tokens double precision, cost double precision, tokens double precision, gate text,
      gate_why text not null default '', gate_cost double precision, gate_ms double precision);
    ${changedWhen("chats", CHAT_COLUMNS)}
    ${changedWhen("inbox", ROW_COLUMNS)}
    insert into meta values ('inbox', 'filled'), ('jira since ABC-1', '1'), ('github events', '{}'), ('closed issues unsubscribed', 'x');`);
  const projects = join(r.root, ".claude", "projects", "-tmp");
  mkdirSync(projects, { recursive: true });
  const chat = (session: string, n: number, unsubscribed: string | null = null) => {
    old.prepare(`insert into chats (id, kind, title, created, session, cwd, bare, threads, unsubscribed)
      values (?, 'panel', 'Chat', ?, ?, ?, 1, ?, ?)`).run(`chat-${n}`, `2026-12-0${n}T09:00:00`, session, r.root, `["jira:ABC-${n}"]`, unsubscribed);
    const path = join(projects, `${session}.jsonl`);
    writeFileSync(path, `${JSON.stringify({ type: "user", cwd: r.root, message: { content: "hello" } })}\n`);
    utimesSync(path, BEFORE, BEFORE);
  };
  const turn = (session: string, prompted: number, replied: number) =>
    old.prepare("insert into sessions (id, prompted, replied, ended, updated) values (?, ?, ?, ?, ?)").run(session, prompted, replied, replied, NOW);
  const row = (session: string, at: number, why: string, says: string, source: string | null = null) =>
    old.prepare(`insert into inbox (id, slug, issue, session, title, why, says, kind, waits, at, read, source, who)
      values (?, 'chat', 0, ?, 'Chat', ?, ?, 'needs', 0, ?, ?, ?, ?)`).run(session, session, why, says, at, at + 10, source, source && "mai");
  const wake = (session: string, n: number) =>
    old.prepare("insert into wakes (id, chat, session, thread, messages, at, before) values (?, ?, ?, ?, 1, ?, ?)")
      .run(`wake-${n}`, `chat-${n}`, session, `jira:ABC-${n}`, WOKEN, BEFORE);
  chat(WAKE_LAST, 1, `["jira:ABC-1"]`);
  turn(WAKE_LAST, BEFORE - 100, ANSWERED);
  row(WAKE_LAST, BEFORE, "agent replied", "replied");
  wake(WAKE_LAST, 1);
  chat(NEWS, 2);
  turn(NEWS, BEFORE - 100, ANSWERED);
  row(NEWS, WOKEN + 50, "later", "mai in ABC-2: still failing", "jira");
  wake(NEWS, 2);
  chat(NO_ROW, 3);
  turn(NO_ROW, BEFORE - 100, ANSWERED);
  wake(NO_ROW, 3);
  chat(WROTE_SINCE, 4);
  turn(WROTE_SINCE, WOKEN + 30, ANSWERED);
  row(WROTE_SINCE, BEFORE, "agent replied", "replied");
  wake(WROTE_SINCE, 4);
  old.prepare("insert into notices (id, source, thread, place, who, text, at, verdict, chat, wake) values ('n1', 'jira', 'jira:ABC-2', 'ABC-2', 'mai', 'still failing', ?, 'later', 'chat-2', 'wake-2')").run(WOKEN);
}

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
  chatsThatWereWoken(old);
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

test("a database from when rein woke chats loads them and their list, and no past wake's reply turns unread", async () => {
  const columns = async (table: string) => (await db.sql().query<{ name: string }>(`select name from pragma_table_info('${table}')`)).rows.map((c) => c.name);
  assert.deepEqual([await columns("notices"), await columns("wakes")], [[], []]);
  assert.equal((await columns("chats")).includes("unsubscribed"), false);
  assert.deepEqual((await columns("inbox")).filter((c) => c === "source" || c === "who"), []);
  assert.deepEqual((await db.sql().query("select name from meta where name like 'jira since %' or name in ('github events', 'closed issues unsubscribed')")).rows, []);

  await chats.readIn();
  await turns.load();
  await inbox.load();
  assert.deepEqual(chats.load("chat-1").threads, ["jira:ABC-1"]);
  const unread = () => inbox.shown().filter((row) => row.read === null).map((row) => row.session);
  const listed = async () => (await pages.framePage()).chats.map((c) => c.session).sort();

  assert.deepEqual(await listed(), [WAKE_LAST, NEWS, NO_ROW, WROTE_SINCE]);
  assert.deepEqual((await sessions.catalog()).map((c) => c.id).sort(), [WAKE_LAST, NEWS, NO_ROW, WROTE_SINCE]);
  assert.deepEqual(unread(), [WROTE_SINCE]);
  assert.deepEqual(inbox.shown().filter((row) => row.session !== WROTE_SINCE).map((row) => [row.session, row.why, row.says, row.at, row.read !== null]).sort(),
    [[WAKE_LAST, "done", "replied: it is done", ANSWERED, true], [NEWS, "done", "replied: it is done", ANSWERED, true]]);

  await listed();
  assert.deepEqual(unread(), [WROTE_SINCE]);
});
