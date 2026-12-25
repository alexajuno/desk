import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8996", DESK_CONNECT: "1", PATH: `${join(home, "bin")}:/usr/bin:/bin` });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts"), settings = await import("../src/settings.ts");
const { api } = await import("../src/extensions.ts");
const notices = await import("../src/notices.ts"), jiraThreads = await import("../src/jira.ts");
const { Tickets } = await import("../../../extensions/tickets/tickets.ts");
const desk = api("tickets");

const EMAIL = "qa@acme.test", TOKEN = "secret-token", PAGE = 2;
const jira = {
  tickets: [] as { key: string; summary: string }[],
  status: 200,
  asked: [] as { jql: string; page: string | null; reconciled: string[] }[],
  lagging: new Set<string>(),
  comments: new Map<string, { id: string; at: string; body: string }[]>(),
  gone: new Set<string>(),
  changesStatus: 200,
  requests: [] as string[],
  site: "",
};
const idOf = (key: string) => `100${key.split("-")[1]}`;
const server = createServer((req, res) => {
  const url = new URL(req.url!, "http://x"), answer = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.method !== "GET") return answer({ errorMessages: ["not here"] }, 404);
  jira.requests.push(url.pathname);
  const commentsOf = (key: string) => jira.comments.get(key) ?? [];
  const issue = /^\/rest\/api\/2\/issue\/([A-Z]+-\d+)$/.exec(url.pathname)?.[1];
  if (issue) {
    if (jira.gone.has(issue)) return answer({ errorMessages: ["Issue does not exist"] }, 404);
    if (jira.changesStatus !== 200) return answer({}, jira.changesStatus);
    return answer({ id: idOf(issue), key: issue, changelog: { histories: [] }, fields: { comment: { comments: commentsOf(issue).map((c) => ({ id: c.id, created: c.at, updated: c.at, body: c.body, author: { displayName: "dev" } })) } } });
  }
  if (url.pathname !== "/rest/api/2/search/jql") return answer({ errorMessages: ["not here"] }, 404);
  if (req.headers.authorization !== `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`) return answer({}, 401);
  const keys = /^key in \((.*)\)$/.exec(url.searchParams.get("jql")!)?.[1]?.split(",");
  if (keys) {
    if (jira.changesStatus !== 200) return answer({}, jira.changesStatus);
    if (keys.some((k) => jira.gone.has(k))) return answer({ errorMessages: ["An issue does not exist"] }, 400);
    const from = Number(url.searchParams.get("nextPageToken") ?? 0), to = from + PAGE, isLast = to >= keys.length;
    return answer({ issues: keys.slice(from, to).map((key) => ({ key, fields: { updated: commentsOf(key).at(-1)?.at ?? "2020-01-01T00:00:00.000+0000" } })), isLast, ...(!isLast && { nextPageToken: String(to) }) });
  }
  if (jira.status !== 200) return answer({ errorMessages: [`Secret ticket text ${jira.tickets[0]?.summary}`] }, jira.status);
  const jql = url.searchParams.get("jql")!, page = url.searchParams.get("nextPageToken");
  const reconciled = url.searchParams.getAll("reconcileIssues");
  jira.asked.push({ jql, page, reconciled });
  if (jql === "bad jql") return answer({ errorMessages: ["Error in the JQL Query"] }, 400);
  const indexed = jira.tickets.filter((t) => !jira.lagging.has(t.key) || reconciled.includes(idOf(t.key)));
  const from = Number(page ?? 0), to = from + PAGE, isLast = to >= indexed.length;
  answer({ issues: indexed.slice(from, to).map((t) => ({ key: t.key, fields: { summary: t.summary } })), isLast, ...(!isLast && { nextPageToken: String(to) }) });
});

let host: Awaited<ReturnType<typeof fakeHost>>;
const kept = new Map<string, unknown>(), logged: string[] = [];
let warned: { short: string; fix: string } | null = null;
const chosen: Record<string, string> = {};
let testDesk = false, forgetting = false;

const make = () => new Tickets({
  setting: (name) => chosen[name] ?? "",
  site: () => String(settings.value("jira.site") ?? ""),
  test: () => testDesk,
  search: (jql, changed) => desk.jira.search(jql, changed),
  followed: async () => (await desk.threads.followed("jira")).map((t) => t.id),
  busy: (thread) => desk.chats.busy(thread),
  catchUp: (threads) => desk.jira.catchUp(threads),
  start: (start) => desk.chats.start(start),
  state: {
    get: <T>(key: string, fallback?: T) => (kept.has(key) ? structuredClone(kept.get(key)) as T : fallback),
    async update(key, value) {
      if (forgetting && key === "seen") throw new Error("desk went away");
      kept.set(key, structuredClone(value));
    },
  },
  warn: (warning) => void (warned = warning),
  log: (line) => void logged.push(line),
});
let tickets = make();

const ticket = (n: number) => ({ key: `QA-${n}`, summary: `Ticket ${n} about billing` });
const started = () => host.started.map((s) => s.message);
const linkOf = (n: number) => `${jira.site}/browse/QA-${n}`;
const finish = () => {
  for (const s of host.started) host.say(s.id, false);
  return new Promise((done) => setTimeout(done, 50));
};

before(async () => {
  await db.open();
  await chats.readIn();
  notices.routeWith(async (thread) => chats.follower(thread)?.id ?? null);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  jira.site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await settings.put("jira.site", jira.site);
  await settings.put("jira.email", EMAIL);
  await settings.put("jira.tokenCommand", `echo ${TOKEN}`);
  host = await fakeHost(home, "8996");
});
beforeEach(async () => {
  await tickets.stop();
  await finish();
  for (const c of [...chats.all().values()]) for (const t of c.threads ?? []) await chats.letGo(c.id, t);
  host.started.length = 0;
  host.failing = false;
  kept.clear();
  logged.length = 0;
  jira.asked.length = 0;
  jira.requests.length = 0;
  jira.comments.clear();
  jira.gone.clear();
  jira.lagging.clear();
  jira.changesStatus = 200;
  await db.sql().query("delete from notices");
  await db.sql().query("delete from meta where name like 'jira since %'");
  jira.tickets = [];
  jira.status = 200;
  warned = null;
  testDesk = false;
  forgetting = false;
  for (const k of Object.keys(chosen)) delete chosen[k];
  tickets = make();
});
after(async () => {
  await tickets.stop();
  host.close();
  server.close();
  server.closeAllConnections();
  await db.close();
  r.drop();
});

test("the first look only remembers, every page of it", async () => {
  jira.tickets = [1, 2, 3, 4, 5].map(ticket);
  await tickets.look();
  await tickets.look();
  assert.deepEqual(started(), []);
  assert.deepEqual(jira.asked.slice(0, 3).map((a) => a.page), [null, "2", "4"]);
  assert.equal(jira.asked[0].jql, 'assignee = currentUser() AND status = "QA Review"');
});

test("a ticket new to the search starts one chat on the message, following it, with its issue", async () => {
  jira.tickets = [1, 2].map(ticket);
  await tickets.look();
  jira.tickets.push(ticket(3));
  await tickets.look();
  await tickets.look();
  assert.deepEqual(started(), [linkOf(3)]);
  const chat = chats.follower("jira:QA-3")!;
  const issue = await store.load(chat.issue!);
  assert.equal(issue.title, "QA-3 Ticket 3 about billing");
  assert.equal(issue.state, "running");
});

test("the message is the person's own, with key, link and title filled in once", async () => {
  chosen.message = "test {key} at {link}: {title} {key} {other}";
  chosen.search = "project = QA";
  await tickets.look();
  jira.tickets = [{ key: "QA-4", summary: "shows {link} and $& raw" }];
  await tickets.look();
  assert.deepEqual(started(), [`test QA-4 at ${linkOf(4)}: shows {link} and $& raw QA-4 {other}`]);
  assert.equal(jira.asked.at(-1)!.jql, "project = QA");
});

test("a ticket a chat already follows starts no second one, also when it left and came back", async () => {
  await tickets.look();
  const mine = await chats.newChat();
  await chats.follow(mine.id, "jira:QA-5");
  jira.tickets = [ticket(5), ticket(6)];
  await tickets.look();
  await finish();
  jira.tickets = [];
  await tickets.look();
  jira.tickets = [ticket(5), ticket(6)];
  await tickets.look();
  assert.deepEqual(started(), [linkOf(6)]);
});

test("a restart between starting a chat and remembering the ticket starts no second chat", async () => {
  await tickets.look();
  jira.tickets = [ticket(7)];
  forgetting = true;
  await tickets.look();
  assert.equal(started().length, 1);
  forgetting = false;
  tickets = make();
  await tickets.look();
  assert.equal(started().length, 1);
});

test("at most 3 of its chats run a turn at once, and the others come later", async () => {
  await tickets.look();
  jira.tickets = [11, 12, 13, 14, 15].map(ticket);
  await tickets.look();
  assert.deepEqual(started(), [11, 12, 13].map(linkOf));
  tickets = make();
  await tickets.look();
  assert.equal(started().length, 3);
  host.say(host.started[0].id, false);
  await new Promise((done) => setTimeout(done, 50));
  await tickets.look();
  assert.deepEqual(started(), [11, 12, 13, 14].map(linkOf));
  await finish();
  await tickets.look();
  await finish();
  await tickets.look();
  assert.deepEqual(started(), [11, 12, 13, 14, 15].map(linkOf));
});

test("a chat that will not start is tried again at a later look", async () => {
  await tickets.look();
  jira.tickets = [ticket(16)];
  host.failing = true;
  await tickets.look();
  await tickets.look();
  host.failing = false;
  await tickets.look();
  assert.deepEqual(started(), [linkOf(16)]);
  assert.equal(logged.length, 1);
});

for (const [what, break_, warning] of [
  ["a 401", () => void (jira.status = 401), /tokenCommand/],
  ["a 429", () => void (jira.status = 429), null],
  ["a 500", () => void (jira.status = 500), null],
  ["a refused JQL", () => void (chosen.search = "bad jql"), /tickets\.search/],
] as const) {
  test(`${what} changes nothing remembered, waits longer each time and is logged once`, async () => {
    jira.tickets = [ticket(1)];
    assert.equal(await tickets.look(), 60_000);
    const before = structuredClone([...kept]);
    jira.tickets.push(ticket(2));
    break_();
    const waits: (number | null)[] = [];
    for (let i = 0; i < 6; i++) waits.push(await tickets.look());
    assert.deepEqual(waits, [2, 4, 8, 15, 15, 15].map((m) => m * 60_000));
    assert.deepEqual([...kept], before);
    assert.deepEqual(started(), []);
    assert.equal(logged.length, 1);
    for (const secret of [TOKEN, EMAIL, "billing", "QA-"]) assert.ok(!logged[0].includes(secret), logged[0]);
    if (warning) assert.match(warned!.fix, warning);
    else assert.equal(warned, null);
  });
}

test("a Jira that cannot be reached is logged without the command that gives the token, and a good look clears the warning", async () => {
  await tickets.look();
  jira.status = 401;
  await tickets.look();
  assert.ok(warned);
  jira.status = 200;
  assert.equal(await tickets.look(), 60_000);
  assert.equal(warned, null);
  logged.length = 0;
  await settings.put("jira.site", "http://127.0.0.1:1");
  await tickets.look();
  await settings.put("jira.site", jira.site);
  assert.equal(logged.length, 1);
  assert.ok(!logged[0].includes(TOKEN) && !logged[0].includes(EMAIL), logged[0]);
});

test("a test desk starts nothing and asks nothing unless jira.site is 127.0.0.1", async () => {
  testDesk = true;
  jira.tickets = [ticket(1)];
  await tickets.look();
  jira.tickets.push(ticket(2));
  await tickets.look();
  assert.deepEqual(started(), [linkOf(2)]);
  await settings.put("jira.site", jira.site.replace("127.0.0.1", "localhost"));
  jira.tickets.push(ticket(3));
  jira.asked.length = 0;
  await tickets.look();
  await settings.put("jira.site", jira.site);
  assert.equal(jira.asked.length, 0);
  assert.equal(started().length, 1);
});

test("installing again, or changing the search, only remembers what is there", async () => {
  await tickets.look();
  await tickets.stop();
  await tickets.forget();
  jira.tickets = [ticket(21)];
  tickets = make();
  await tickets.look();
  assert.deepEqual(started(), []);
  chosen.search = "project = QA";
  jira.tickets.push(ticket(22));
  await tickets.look();
  assert.deepEqual(started(), []);
});

const comment = (n: number, body: string) => {
  const key = `QA-${n}`;
  jira.comments.set(key, [...(jira.comments.get(key) ?? []), { id: `${n}0${jira.comments.get(key)?.length ?? 0}`, at: new Date().toISOString(), body }]);
};
const noticed = async () => (await db.sql().query<{ chat: string; thread: string; text: string }>("select chat, thread, text from notices order by id")).rows;

test("a comment on a ticket it started a chat for becomes one notice for that chat at the next look", async () => {
  await tickets.look();
  jira.tickets = [ticket(31)];
  await tickets.look();
  assert.deepEqual(await noticed(), []);
  comment(31, "fixed, please test again");
  await tickets.look();
  await tickets.look();
  assert.deepEqual(await noticed(), [{ chat: chats.follower("jira:QA-31")!.id, thread: "jira:QA-31", text: "commented\nfixed, please test again" }]);
});

test("the same change arriving through jira.take as well gives one notice", async () => {
  await tickets.look();
  jira.tickets = [ticket(32)];
  await tickets.look();
  comment(32, "deployed");
  await Promise.all([tickets.look(), jiraThreads.take([{ source: "jira", key: "QA-32" }], new Set(["jira:QA-32"]))]);
  await jiraThreads.take([{ source: "jira", key: "QA-32" }], new Set(["jira:QA-32"]));
  assert.equal((await noticed()).length, 1);
});

test("a failed read of the changes keeps what the search found and backs off like a failed look", async () => {
  await tickets.look();
  jira.tickets = [ticket(33)];
  jira.changesStatus = 500;
  assert.equal(await tickets.look(), 120_000);
  comment(33, "one more");
  assert.equal(await tickets.look(), 240_000);
  assert.deepEqual(started(), [linkOf(33)]);
  assert.equal(logged.length, 1);
  jira.changesStatus = 200;
  assert.equal(await tickets.look(), 60_000);
  assert.deepEqual(started(), [linkOf(33)]);
  assert.equal((await noticed()).length, 1);
});

test("with no followed ticket a look asks Jira only the search", async () => {
  await tickets.look();
  await tickets.look();
  assert.deepEqual(jira.requests, ["/rest/api/2/search/jql", "/rest/api/2/search/jql"]);
});

test("every followed ticket is read, past one page, and a deleted one does not fail the look", async () => {
  await tickets.look();
  const mine = await chats.newChat();
  await chats.follow(mine.id, "jira:QA-40");
  jira.gone.add("QA-40");
  assert.equal(await tickets.look(), 60_000);
  assert.equal(warned, null);
  for (const n of [41, 42, 43]) await chats.follow(mine.id, `jira:QA-${n}`);
  jira.gone.clear();
  await tickets.look();
  comment(43, "the last one");
  await tickets.look();
  assert.deepEqual((await noticed()).map((n) => n.thread), ["jira:QA-43"]);
});

const settle = () => new Promise((done) => setTimeout(done, 150));

test("a Jira event starts the new ticket's chat at once, and the look each minute stops for good", async () => {
  assert.equal(await tickets.look(), 60_000);
  jira.tickets = [ticket(51)];
  tickets.told(["QA-51"]);
  await settle();
  assert.deepEqual(started(), [linkOf(51)]);
  assert.equal(await tickets.look(), null);
  tickets = make();
  assert.equal(await tickets.look(), null);
  await tickets.stop();
  await tickets.forget();
  tickets = make();
  assert.equal(await tickets.look(), 60_000);
});

test("Jira's events reach a listener by their tickets, followed or not, each once, until it is disposed", async () => {
  const heard: string[][] = [];
  const listening = desk.jira.onDidReceiveEvents((keys) => void heard.push(keys));
  const event = (key: string) => ({ source: "jira" as const, key });
  await jiraThreads.take([event("QA-52"), event("QA-53"), event("QA-52"), event("not a key")], new Set(["jira:QA-53"]));
  await jiraThreads.take([], new Set());
  await jiraThreads.take([event("not a key")], new Set());
  listening.dispose();
  await jiraThreads.take([event("QA-54")], new Set());
  assert.deepEqual(heard, [["QA-52", "QA-53"]]);
});

test("an event's ticket is found before Jira's search has caught up with it", async () => {
  await tickets.look();
  jira.tickets = [54, 55, 56].map(ticket);
  jira.lagging.add("QA-56");
  await tickets.look();
  assert.deepEqual(started(), [54, 55].map(linkOf));
  jira.gone.add("QA-404");
  jira.asked.length = 0;
  tickets.told(["QA-56", "QA-404"]);
  await settle();
  assert.deepEqual(started(), [54, 55, 56].map(linkOf));
  assert.deepEqual(jira.asked.map((a) => a.reconciled), [[idOf("QA-56")], [idOf("QA-56")]]);
  assert.equal(warned, null);
});

test("a look that failed, or could not start the chat, still finds the event's ticket when it tries again", async () => {
  await tickets.look();
  jira.tickets = [ticket(59)];
  jira.lagging.add("QA-59");
  jira.status = 500;
  tickets.told(["QA-59"]);
  await settle();
  jira.status = 200;
  host.failing = true;
  assert.equal(await tickets.look(), 60_000);
  host.failing = false;
  jira.requests.length = 0;
  await tickets.look();
  assert.deepEqual(started(), [linkOf(59)]);
  assert.deepEqual(jira.requests.filter((path) => path.endsWith("/issue/QA-59")), []);
});

test("an event that arrives while it looks makes it look once more", async () => {
  await tickets.look();
  tickets.told(["QA-57"]);
  await new Promise((done) => setTimeout(done, 1));
  jira.tickets = [ticket(58)];
  jira.lagging.add("QA-58");
  tickets.told(["QA-58"]);
  tickets.told(["QA-58"]);
  await settle();
  assert.deepEqual(started(), [linkOf(58)]);
  assert.ok(jira.asked.length <= 3, String(jira.asked.length));
});

test("a ticket held back starts as one of its chats ends its turn, and another chat's turn brings no look", async () => {
  const listening = desk.chats.onDidEndTurn((threads) => tickets.ended(threads));
  await tickets.look();
  const other = await desk.chats.start({ message: "go", title: "Not a ticket of its own", threads: ["jira:QA-60"] });
  jira.tickets = [61, 62, 63, 64].map(ticket);
  tickets.told(["QA-61"]);
  await settle();
  assert.deepEqual(started().slice(1), [61, 62, 63].map(linkOf));
  jira.asked.length = 0;
  host.say(other.session, false);
  await settle();
  assert.equal(jira.asked.length, 0);
  host.say(host.started[1].id, false);
  await settle();
  assert.deepEqual(started().slice(1), [61, 62, 63, 64].map(linkOf));
  jira.asked.length = 0;
  host.say(host.started[2].id, false);
  await settle();
  listening.dispose();
  assert.equal(jira.asked.length, 0);
});

test("a ticket held back starts once a chat that held it back lets its ticket go", async () => {
  const listening = desk.threads.onDidChangeFollowed(() => tickets.freed());
  await tickets.look();
  jira.tickets = [71, 72, 73, 74].map(ticket);
  tickets.told(["QA-71"]);
  await settle();
  assert.equal(started().length, 3);
  await chats.letGo(chats.follower("jira:QA-72")!.id, "jira:QA-72");
  await new Promise((done) => setTimeout(done, 500));
  listening.dispose();
  assert.deepEqual(started(), [71, 72, 73, 74].map(linkOf));
});

test("with events, a failed look and a chat that will not start are still tried again", async () => {
  await tickets.look();
  tickets.told(["QA-65"]);
  await settle();
  jira.tickets = [ticket(65)];
  jira.status = 500;
  assert.equal(await tickets.look(), 120_000);
  assert.equal(await tickets.look(), 240_000);
  jira.status = 200;
  host.failing = true;
  assert.equal(await tickets.look(), 60_000);
  host.failing = false;
  assert.equal(await tickets.look(), null);
  assert.deepEqual(started(), [linkOf(65)]);
});
