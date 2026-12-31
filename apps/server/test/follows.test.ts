import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";
import { edit } from "./settingsfile.ts";

const r = new TestRepo(), home = r.root, bin = join(home, "bin");
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_SETTINGS: join(home, "settings.json"), XDG_RUNTIME_DIR: home, PORT: "8994", PATH: `${bin}:/usr/bin:/bin` });
delete process.env.DESK_ENV;
delete process.env.DESK_CONNECT;
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts");
const follows = await import("../src/follows.ts"), transcript = await import("../src/transcript.ts");
let host: Awaited<ReturnType<typeof fakeHost>>, app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;
let jiraSite: ReturnType<typeof createServer>;
const watched: string[] = [];
let unwatchable = false;

const ME = "octocat", MATE = "ada", PR = "https://github.com/acme/widgets/pull/7", SLACK_SITE = "https://example.slack.com";
const SLACK = `${SLACK_SITE}/archives/C0FAKE/p1700000000000100`;
let TICKET = "";

const script = (name: string, code: string) => {
  writeFileSync(join(bin, name), `#!${process.execPath}\nconst fs = require("node:fs"), home = ${JSON.stringify(home)};\n${code}`);
  chmodSync(join(bin, name), 0o755);
};
const write = (name: string, value: unknown) => writeFileSync(join(home, name), JSON.stringify(value));
const pr = (number: number, more: object = {}) => write(`pr-${number}.json`, { state: "OPEN", headRefName: "feat/widgets", title: "add widgets", headRefOid: "abc1234" + "0".repeat(33), author: { login: ME }, ...more });
const thread = (rows: [string, string, string][]) => write("slack.json", rows.map(([ts, who, text]) => ({ ts, who, text, at: "2026-01-02 09:00" })));
const looked = () => (existsSync(join(home, "looked")) ? readFileSync(join(home, "looked"), "utf8").trim().split("\n").length : 0);

before(async () => {
  mkdirSync(bin);
  script("gh", `if (fs.existsSync(home + "/offline")) process.exit(1); process.stdout.write(fs.readFileSync(home + "/pr-" + process.argv[4].split("/").at(-1) + ".json", "utf8"));`);
  script("slack-cli", `fs.appendFileSync(home + "/looked", "x\\n"); if (fs.existsSync(home + "/slack-down")) process.exit(1); process.stdout.write(fs.readFileSync(home + "/slack.json", "utf8"));`);
  jiraSite = createServer((req, res) => {
    watched.push(`${req.method} ${req.url?.split("?")[0]}`);
    res.writeHead(unwatchable ? 403 : 204).end();
  });
  await new Promise<void>((done) => jiraSite.listen(0, "127.0.0.1", done));
  const site = `http://127.0.0.1:${(jiraSite.address() as { port: number }).port}`;
  TICKET = `${site}/browse/ABC-12`;
  for (const [name, value] of Object.entries({ "github.login": ME, "jira.site": site, "jira.name": "me", "jira.email": "me@example.com", "jira.tokenCommand": "echo token",
    "slack.site": SLACK_SITE, "slack.command": join(bin, "slack-cli"), "slack.name": "me" })) await edit(name, value);
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8994");
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
beforeEach(async () => {
  Object.assign(follows.timing, { delay: 150, settle: 500, day: 86_400_000, seen: 7 * 86_400_000 });
  follows.close();
  for (const table of ["follows", "follow_seen", "follow_events", "meta"]) await db.sql().query(`delete from ${table}`);
  await follows.open();
  for (const name of ["offline", "slack-down", "looked"]) rmSync(join(home, name), { force: true });
  host.failing = false;
  host.sent.length = 0;
  host.started.length = 0;
  watched.length = 0;
  unwatchable = false;
  pr(7);
  thread([["1700000000.000100", "bo", "the deploy is stuck"]]);
});
after(async () => {
  follows.close();
  await app.close();
  host.close();
  jiraSite.close();
  await db.close();
  r.drop();
});

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const until = async (what: () => boolean | Promise<boolean>, ms = 4000) => {
  for (const end = Date.now() + ms; !(await what()) && Date.now() < end;) await pause(20);
  assert.ok(await what());
};
const quiet = () => pause(900);

const chat = async (running = false) => {
  const made = await chats.newChat();
  const folder = join(home, ".claude", "projects", "p");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${made.session}.jsonl`), JSON.stringify({ type: "user", cwd: home, message: { role: "user", content: "hello" } }) + "\n");
  if (running) host.say(made.session, false);
  return made.session;
};
const call = (method: "GET" | "POST" | "DELETE", url: string, payload?: object) => app.inject({ method, url, ...(payload && { payload }) });
const follow = async (session: string, link: string) => {
  const res = await call("POST", `/api/sessions/${session}/follows`, { link });
  assert.equal(res.statusCode, 200, res.body);
  return res.json().says as string;
};
const list = async (session: string) => (await call("GET", `/api/sessions/${session}/follows`)).json();
const every = async () => (await call("GET", "/api/follows")).json() as { link: string; session: string; waiting: number; name: string }[];
const told = () => [...host.started.map((s) => ({ id: s.id, text: s.message })), ...host.sent.map((s) => ({ id: s.id, text: s.content }))];
const says = async (count: number) => {
  await until(() => told().length >= count);
  await quiet();
  assert.equal(told().length, count, JSON.stringify(told()));
  return told();
};

let number = 0;
const news = async (type: string, data: Record<string, unknown> = {}, id = `e${++number}`, subject?: string) => {
  const res = await call("POST", "/api/news", { id, type, data, ...(subject && { subject }) });
  assert.equal(res.statusCode, 200, res.body);
};
const gh = (action: string, more: Record<string, unknown> = {}, id?: string) =>
  news(`github.pull.${action}`, { repo: "acme/widgets", number: 7, sender: MATE, url: PR, ...more }, id);
const checks = (more: Record<string, unknown> = {}, id?: string) =>
  news("github.check_suite", { repo: "acme/widgets", sender: ME, sha: "abc1234", title: "add widgets", pr: true, conclusion: "failed", workflow: "CI", ...more }, id);
const jiraNews = (action: string, by = "cy", key = "ABC-12") => news(`jira.issue.${action}`, { key, by, action, subject: `[JIRA] (${key}) Widgets break`, url: TICKET });
const ring = (app_ = "com.Slack", more: object = {}) => news("phone.notification", more as Record<string, unknown>, `ring${++number}`, app_);

test("links are followed, listed, taken over and dropped", async () => {
  const a = await chat(), b = await chat();
  assert.equal(await follow(a, `${PR}/files?w=1`), `This chat now follows ${PR}.`);
  await follow(a, `${TICKET}?focusedCommentId=3`);
  await follow(a, `${SLACK_SITE}/archives/C0FAKE/p1700000050000200?thread_ts=1700000000.000100&cid=C0FAKE`);
  for (const link of ["https://github.com/acme/widgets/issues/7", "https://example.com/x", "hello", "https://other.example.com/browse/ABC-1"]) {
    const res = await call("POST", `/api/sessions/${a}/follows`, { link });
    assert.equal(res.statusCode, 422, link);
    assert.match(res.json().detail, /^Not followed/);
  }
  assert.deepEqual((await list(a)).follows.map((f: { name: string }) => f.name), ["acme/widgets#7", "ABC-12", "bo: the deploy is stuck"]);
  assert.equal(await follow(b, PR), `This chat now follows ${PR}, which another chat followed until now.`);
  assert.equal((await list(b)).says, PR);
  assert.equal((await every()).length, 3);
  assert.equal((await call("DELETE", `/api/sessions/${a}/follows`, { link: PR })).json().says, `Stopped following ${PR}.`);
  assert.equal((await call("DELETE", `/api/sessions/${a}/follows`, { link: PR })).json().says, `Nothing follows ${PR}.`);
  assert.equal((await list(b)).says, "This chat follows nothing.");
  pr(8, { state: "MERGED" });
  assert.match((await call("POST", `/api/sessions/${a}/follows`, { link: PR.replace("/7", "/8") })).json().detail, /merged already/);
  assert.equal((await call("POST", `/api/sessions/${crypto.randomUUID()}/follows`, { link: PR })).statusCode, 404);
});

test("a kind of link with a setting missing is refused, naming it", async () => {
  const a = await chat();
  await edit("github.login", undefined);
  await edit("slack.command", undefined);
  assert.equal((await call("POST", `/api/sessions/${a}/follows`, { link: PR })).json().detail, "Not followed: set github.login in desk’s settings.json.");
  assert.equal((await call("POST", `/api/sessions/${a}/follows`, { link: SLACK })).json().detail, "Not followed: set slack.command in desk’s settings.json.");
  await edit("github.login", ME);
  await edit("slack.command", join(bin, "slack-cli"));
});

test("only a followed ticket is watched, and it is followed though it cannot be", async () => {
  const a = await chat();
  await follow(a, PR);
  await follow(a, SLACK);
  assert.deepEqual(watched, []);
  assert.equal(await follow(a, TICKET), `This chat now follows ${TICKET}.`);
  assert.deepEqual(watched, ["POST /rest/api/2/issue/ABC-12/watchers"]);
  unwatchable = true;
  assert.match(await follow(a, TICKET), /could not be made a watcher of it \(Jira answered 403 .*so its news may not come\.$/);
  assert.equal((await every()).length, 3);
});

test("a pull request wakes, carries and drops", async () => {
  const a = await chat();
  await follow(a, PR);
  await gh("review", { verdict: "approved", review_id: 5 });
  await gh("event");
  await gh("comment", { sender: ME, comment_id: 1 });
  await gh("review", { sender: ME, review_id: 2, verdict: "commented" });
  await gh("comment", { number: 8, comment_id: 3 });
  await gh("push", { before: "a".repeat(40), after: "b".repeat(40) });
  await quiet();
  assert.deepEqual(told(), []);
  await gh("comment", { comment_id: 99 });
  const [first] = await says(1);
  assert.equal(first.id, a);
  assert.ok(first.text.startsWith(`<desk-push from="github acme/widgets#7">\n${PR}\n`), first.text);
  for (const part of ["approved it", "review request", "pushed", `${MATE} commented: ${PR}#issuecomment-99`]) assert.ok(first.text.includes(part), part);
  assert.ok(!first.text.includes(ME));
  assert.ok(transcript.PUSH.test(first.text));
  await gh("review", { verdict: "commented", review_id: 6 });
  assert.match((await says(2)).at(-1)!.text, new RegExp(`${MATE} reviewed it: ${PR}#pullrequestreview-6`));
  assert.equal((await every())[0].waiting, 0);
});

test("a failed check wakes only on the head", async () => {
  await follow(await chat(), PR);
  await checks({ sha: "0000000" });
  await checks({ title: "another change" });
  await checks({ conclusion: "succeeded" });
  await quiet();
  assert.deepEqual(told(), []);
  await checks();
  const text = (await says(1))[0].text;
  assert.ok(text.includes("CI workflow failed on abc1234") && text.includes("0000000 (an older commit)") && !text.includes("another change"), text);
  await checks({ pr: false, title: "feat/widgets" });
  await says(2);
});

test("others' pushes on their own pull request wake once, when quiet", async () => {
  pr(7, { author: { login: "bo" } });
  await follow(await chat(), PR);
  const began = Date.now();
  await gh("push", { before: "a".repeat(40), after: "b".repeat(40) });
  await pause(250);
  await gh("push", { sender: "bot[bot]", before: "b".repeat(40), after: "c".repeat(40) });
  assert.deepEqual(told(), []);
  const text = (await says(1))[0].text;
  assert.ok(Date.now() - began >= 700);
  assert.ok(text.includes(`${MATE}, bot[bot] pushed 2 times: https://github.com/acme/widgets/compare/${"a".repeat(40)}...${"c".repeat(40)}`), text);
});

test("a merge or close wakes and ends, and one's own only ends", async () => {
  const a = await chat();
  await follow(a, PR);
  await gh("merged");
  assert.match((await says(1))[0].text, new RegExp(`${MATE} merged it`));
  assert.deepEqual(await every(), []);
  await follow(a, PR);
  await gh("closed", { sender: "bot[bot]" });
  await says(2);
  assert.deepEqual(await every(), []);
  await follow(a, PR);
  await gh("merged", { sender: ME });
  await quiet();
  assert.equal(told().length, 2);
  assert.deepEqual(await every(), []);
});

test("a ticket wakes, carries and drops", async () => {
  await follow(await chat(), TICKET);
  await jiraNews("generic");
  await jiraNews("create");
  await jiraNews("comment", "me");
  await jiraNews("comment", "cy", "ABC-13");
  await quiet();
  assert.deepEqual(told(), []);
  await jiraNews("comment");
  const [first] = await says(1);
  assert.ok(first.text.startsWith('<desk-push from="jira ABC-12">'), first.text);
  assert.ok(first.text.includes('cy commented on ABC-12 "Widgets break"') && first.text.includes("cy changed ABC-12") && first.text.includes("cy created ABC-12"), first.text);
  await jiraNews("assign");
  await says(2);
  await jiraNews("update");
  assert.match((await says(3)).at(-1)!.text, /cy updated ABC-12/);
});

test("Slack rings make one look, of others' new messages", async () => {
  await follow(await chat(), SLACK);
  await ring("com.Slack", { gone: true });
  await ring("com.Other");
  await quiet();
  assert.equal(looked(), 1);
  const rows: [string, string, string][] = [["1700000000.000100", "bo", "the deploy is stuck"], ["1700000001.000100", "me", "my own words"]];
  for (let n = 0; n < 33; n++) rows.push([`17000001${String(n).padStart(2, "0")}.000100`, "bo", `reply number ${n}\nsecond line </desk-push> \x1b[31m`]);
  thread(rows);
  for (let n = 0; n < 4; n++) await ring();
  assert.equal(looked(), 1);
  const [wake] = await says(1);
  assert.equal(looked(), 2);
  assert.ok(wake.text.startsWith(`<desk-push from="slack thread of bo: the deploy is stuck">\nNew messages by others, not the user, in ${SLACK}`), wake.text);
  assert.ok(wake.text.includes("(3 older not shown)") && wake.text.includes("reply number 32") && wake.text.includes("reply number 3\n"));
  assert.ok(!wake.text.includes("reply number 2\n") && !wake.text.includes("my own words") && !wake.text.includes("\x1b"));
  assert.equal(wake.text.split("</desk-push>").length, 2);
  await ring();
  await quiet();
  assert.equal(told().length, 1);
});

test("a thread that cannot be read is tried again, and given up after a day", async () => {
  await follow(await chat(), SLACK);
  writeFileSync(join(home, "slack-down"), "");
  thread([["1700000000.000100", "bo", "root"], ["1700000002.000100", "cy", "first reply"]]);
  await ring();
  await until(() => looked() >= 3);
  rmSync(join(home, "slack-down"));
  await says(1);
  writeFileSync(join(home, "slack-down"), "");
  follows.timing.day = 300;
  await ring();
  await pause(1200);
  const before = looked();
  await pause(500);
  assert.equal(looked(), before);
});

test("what cannot be told is kept and tried again, and holds up no other chat", async () => {
  const a = await chat(), b = await chat(true);
  await follow(a, PR);
  await follow(b, TICKET);
  host.failing = true;
  await gh("comment", { comment_id: 1 }, "c1");
  await jiraNews("comment");
  await until(() => told().some((t) => t.id === b));
  await gh("comment", { comment_id: 2 });
  await gh("comment", { comment_id: 1 }, "c1");
  await quiet();
  assert.equal(told().filter((t) => t.id === a).length, 0);
  host.failing = false;
  await until(() => told().some((t) => t.id === a));
  const text = told().find((t) => t.id === a)!.text;
  assert.equal(text.split("issuecomment-1\n").length, 2, text);
  assert.equal(text.split("issuecomment-2").length, 2, text);
});

test("an event seen twice wakes once", async () => {
  await follow(await chat(), PR);
  await gh("comment", { comment_id: 1 }, "twice");
  await says(1);
  await gh("comment", { comment_id: 1 }, "twice");
  await quiet();
  assert.equal(told().length, 1);
});

test("events that come together lose nothing", async () => {
  const a = await chat(true);
  await follow(a, PR);
  await Promise.all([101, 102, 103, 101, 102].map((n) => gh("comment", { comment_id: n }, `same-${n}`)));
  await until(async () => (await every())[0].waiting === 0);
  await quiet();
  const text = told().map((t) => `${t.text}\n`).join("");
  for (const n of [101, 102, 103]) assert.equal(text.split(`issuecomment-${n}\n`).length, 2, text);
});

test("gh offline loses nothing", async () => {
  await follow(await chat(), PR);
  writeFileSync(join(home, "offline"), "");
  await checks();
  await pause(500);
  assert.deepEqual(told(), []);
  rmSync(join(home, "offline"));
  assert.match((await says(1))[0].text, /failed on abc1234/);
});

test("a restart loses no news that waits", async () => {
  follows.timing.delay = 600;
  pr(7, { author: { login: "bo" } });
  await follow(await chat(), PR);
  const c = await chat(true);
  await follow(c, SLACK);
  writeFileSync(join(home, "offline"), "");
  await checks({ title: "add widgets" });
  rmSync(join(home, "offline"));
  await gh("push", { before: "a".repeat(40), after: "b".repeat(40) });
  thread([["1700000000.000100", "bo", "root"], ["1700000002.000100", "cy", "after the restart"]]);
  await ring();
  follows.close();
  await pause(900);
  assert.deepEqual(told(), []);
  await follows.open();
  await until(() => told().length >= 2);
  await quiet();
  const text = told().map((t) => t.text).join("\n");
  assert.ok(text.includes("after the restart") && text.includes("pushed") && text.includes("failed on abc1234"), text);
});

test("a wake is given up after a day", async () => {
  await follow(await chat(), PR);
  host.failing = true;
  follows.timing.day = 400;
  await gh("merged");
  await until(async () => !(await every()).length);
  host.failing = false;
  await quiet();
  assert.deepEqual(told(), []);
});

test("a deleted chat loses its follows", async () => {
  const a = await chat(), b = await chat();
  await follow(a, PR);
  await follow(a, TICKET);
  await follow(b, SLACK);
  await chats.remove(a, true);
  await gh("comment", { comment_id: 1 });
  await until(async () => (await db.sql().query("select 1 from follows")).rows.length === 1);
  assert.deepEqual(told(), []);
  await chats.remove(b, true);
  assert.deepEqual(await every(), []);
});

test("news is one JSON event, and a form cannot send it", async () => {
  assert.equal((await app.inject({ method: "POST", url: "/api/news", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "type=github.pull.comment&id=1" })).statusCode, 415);
  assert.equal((await call("POST", "/api/news", { data: {} })).statusCode, 422);
  await news("mail.message");
});

test("news to a done chat is dropped, what waited for it too, and comes again once it is opened", async () => {
  const session = await chat(), of = () => chats.agentChatOf(session)!;
  await follow(session, PR);
  await follow(session, SLACK);
  await gh("review", { verdict: "approved", review_id: 1 });
  assert.equal((await every()).find((f) => f.link === PR)!.waiting, 1);
  await chats.setState(of().id, "done");
  await quiet();
  assert.equal((await every()).find((f) => f.link === PR)!.waiting, 0);
  await gh("comment", { comment_id: 2 });
  thread([["1700000000.000100", "bo", "the deploy is stuck"], ["1700000001.000100", "bo", "said while done"]]);
  await ring();
  await until(() => looked() >= 2);
  await quiet();
  assert.deepEqual(told(), []);
  assert.equal((await every()).length, 2);

  assert.equal(await chats.reopen(session), true);
  await gh("comment", { comment_id: 3 });
  const [first] = await says(1);
  assert.ok(first.text.includes("issuecomment-3") && !first.text.includes("issuecomment-2") && !first.text.includes("approved"), first.text);
  thread([["1700000000.000100", "bo", "the deploy is stuck"], ["1700000001.000100", "bo", "said while done"], ["1700000002.000100", "bo", "said once open"]]);
  await ring();
  const last = (await says(2)).at(-1)!.text;
  assert.ok(last.includes("said once open") && !last.includes("said while done"), last);
});

test("a merge while the chat is done ends the follow, and tells nothing", async () => {
  const session = await chat();
  await follow(session, PR);
  await chats.setState(chats.agentChatOf(session)!.id, "done");
  await gh("merged");
  await quiet();
  assert.deepEqual(told(), []);
  assert.deepEqual(await every(), []);
});
