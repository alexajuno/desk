import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root, bin = join(home, "bin");
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8993", PATH: `${bin}:/usr/bin:/bin` });
delete process.env.REIN_CONNECT;
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts");
const follows = await import("../src/follows.ts");
let host: Awaited<ReturnType<typeof fakeHost>>;

const PR = "https://github.com/acme/widgets/pull/7", SLACK = "https://example.slack.com/archives/C0FAKE/p1700000000000100";
let copied = "";

before(async () => {
  mkdirSync(bin);
  for (const name of ["gh", "slack-cli"]) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho x >> ${home}/ran\necho '{}'\n`);
    chmodSync(join(bin, name), 0o755);
  }
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8993");
  copied = (await chats.newChat()).session;
  const due = Date.now() - 1000;
  for (const [link, kind, about] of [[PR, "pr", { repo: "acme/widgets", number: 7, branch: "b", author: "bo" }], [SLACK, "slack", { channel: "C0FAKE", ts: "1700000000.000100", mark: "1700000000.000100", name: "bo: hi" }]] as const)
    await db.sql().query("insert into follows (link, kind, session, made, about, items) values ($1, $2, $3, $4, $5, $6)",
      [link, kind, copied, 1, about, [{ id: "old", line: "waiting since before", wake: true, due }]]);
  await db.sql().query("insert into follow_events (id, event, queued) values ('q', $1, $2)", [{ id: "q", type: "github.check_suite", data: { repo: "acme/widgets" } }, 1]);
  await db.sql().query("insert into meta (name, value) values ('follows look', $1)", [String(due)]);
  Object.assign(follows.timing, { delay: 100, settle: 200 });
  await follows.open();
});
after(async () => {
  follows.close();
  host.close();
  await db.close();
  r.drop();
});

test("follows a test copy was copied with never deliver, read or set a timer", async () => {
  await follows.news({ id: "n1", type: "github.pull.comment", data: { repo: "acme/widgets", number: 7, sender: "ada", comment_id: 1 } });
  await follows.news({ id: "n2", type: "phone.notification", subject: "com.Slack", data: {} });
  await new Promise((done) => setTimeout(done, 800));
  assert.deepEqual([host.sent, host.started, existsSync(join(home, "ran"))], [[], [], false]);
  assert.equal((await db.sql().query("select 1 from meta where name = 'follows look'")).rows.length, 0);
});
