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
const { Tickets } = await import("../../../extensions/tickets/tickets.ts");
const desk = api("tickets");

const EMAIL = "qa@acme.test", TOKEN = "secret-token", PAGE = 2;
const jira = {
  tickets: [] as { key: string; summary: string }[],
  status: 200,
  asked: [] as { jql: string; page: string | null }[],
  site: "",
};
const server = createServer((req, res) => {
  const url = new URL(req.url!, "http://x"), answer = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.method !== "GET") return answer({ errorMessages: ["not here"] }, 404);
  if (url.pathname !== "/rest/api/2/search/jql") return answer({ errorMessages: ["not here"] }, 404);
  if (req.headers.authorization !== `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`) return answer({}, 401);
  if (jira.status !== 200) return answer({ errorMessages: [`Secret ticket text ${jira.tickets[0]?.summary}`] }, jira.status);
  const jql = url.searchParams.get("jql")!, page = url.searchParams.get("nextPageToken");
  jira.asked.push({ jql, page });
  if (jql === "bad jql") return answer({ errorMessages: ["Error in the JQL Query"] }, 400);
  const from = Number(page ?? 0), to = from + PAGE, isLast = to >= jira.tickets.length;
  answer({ issues: jira.tickets.slice(from, to).map((t) => ({ key: t.key, fields: { summary: t.summary } })), isLast, ...(!isLast && { nextPageToken: String(to) }) });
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
  search: (jql) => desk.jira.search(jql),
  holds: (thread) => desk.chats.holds(thread),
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

test("every new ticket starts its chat at once, however many came together", async () => {
  await tickets.look();
  jira.tickets = [11, 12, 13, 14, 15, 16, 17, 18].map(ticket);
  await tickets.look();
  assert.deepEqual(started(), [11, 12, 13, 14, 15, 16, 17, 18].map(linkOf));
  await tickets.look();
  assert.equal(started().length, 8);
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

const settle = () => new Promise((done) => setTimeout(done, 150));

test("new settings that arrive while it looks make it look once more", async () => {
  await tickets.look();
  tickets.renewed();
  await new Promise((done) => setTimeout(done, 1));
  jira.tickets = [ticket(58)];
  tickets.renewed();
  tickets.renewed();
  await settle();
  assert.deepEqual(started(), [linkOf(58)]);
  assert.ok(jira.asked.length <= 3, String(jira.asked.length));
});
