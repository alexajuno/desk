import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { WebSocketServer, type WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, DESK_CONNECT: "1" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts");
const notices = await import("../src/notices.ts"), threads = await import("../src/threads.ts"), wakes = await import("../src/wakes.ts");
const threadkinds = await import("../src/threadkinds.ts"), silence = await import("../src/silence.ts"), pages = await import("../src/pages.ts");
const { Slack, idFrom, rawOf } = await import("../../../extensions/slack/slack.ts");
type Message = import("../../../extensions/slack/slack.ts").Message;
await db.open();
await chats.readIn();
notices.routeWith(async (thread) => chats.follower(thread)?.id ?? null);

const now = () => Date.now() / 1000;
let last = 0;
const tsOf = (at: number) => `${Math.floor(at)}.${String(++last).padStart(6, "0")}`;

class FakeSlack {
  messages: (Message & { channel: string; ts: string })[] = [];
  channels: Record<string, object> = {
    C0TEAM: { id: "C0TEAM", name: "team", is_member: true }, C0OTHER: { id: "C0OTHER", name: "other", is_member: true },
    C0AWAY: { id: "C0AWAY", name: "away", is_member: false }, D0ANN: { id: "D0ANN", is_im: true, user: "UANN" },
    C0GREW: { id: "C0GREW", name: "grew", is_mpim: true, is_member: true }, G0THREE: { id: "G0THREE", name: "mpdm-ann--bob--me-1", is_mpim: true },
  };
  token = "xoxc-good";
  calls: string[] = [];
  failing = new Set<string>();
  sockets = new Set<WebSocket>();
  site = "";
  readonly #http = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      const method = req.url!.replace("/api/", ""), p = new URLSearchParams(body);
      this.calls.push(method);
      const answer = p.get("token") !== this.token || req.headers.cookie !== "d=xoxd-good" ? { ok: false, error: "invalid_auth" }
        : this.failing.has(method) ? { ok: false, error: "internal_error" } : this.#answer(method, p);
      res.setHeader("content-type", "application/json").end(JSON.stringify(answer));
    });
  });
  readonly #ws = new WebSocketServer({ server: this.#http });

  async listen() {
    this.#ws.on("connection", (ws) => {
      this.sockets.add(ws);
      ws.on("close", () => this.sockets.delete(ws));
      ws.send(JSON.stringify({ type: "hello" }));
    });
    await new Promise<void>((done) => this.#http.listen(0, "127.0.0.1", done));
    this.site = `http://127.0.0.1:${(this.#http.address() as AddressInfo).port}`;
  }

  #answer(method: string, p: URLSearchParams): object {
    const channel = p.get("channel") ?? "", oldest = Number(p.get("oldest") ?? 0), mine = this.messages.filter((m) => m.channel === channel && !m.hidden);
    const strip = (list: Message[]) => list.map(({ channel: _, ...m }) => m);
    if (method === "auth.test") return { ok: true, user_id: "UME" };
    if (method === "rtm.connect") return { ok: true, url: this.site.replace("http", "ws") };
    if (method === "users.info") return { ok: true, user: { profile: { display_name: { UME: "me", UANN: "ann", UBOB: "bob" }[p.get("user")!] } } };
    if (method === "conversations.info") return this.channels[channel] ? { ok: true, channel: this.channels[channel] } : { ok: false, error: "channel_not_found" };
    if (method === "conversations.history") {
      const roots = mine.filter((m) => (!m.thread_ts || m.thread_ts === m.ts) && Number(m.ts) > oldest).map((m) => {
        const replies = mine.filter((x) => x.thread_ts === m.ts && x.ts !== m.ts);
        return replies.length ? { ...m, reply_count: replies.length, latest_reply: replies.at(-1)!.ts } : m;
      });
      return { ok: true, messages: strip(roots.reverse()) };
    }
    if (method === "conversations.replies") {
      const asked = mine.find((m) => m.ts === p.get("ts")), root = asked?.thread_ts ?? asked?.ts;
      if (!root) return { ok: false, error: "thread_not_found" };
      const all = mine.filter((m) => m.ts === root || (m.thread_ts === root && Number(m.ts) > oldest));
      return { ok: true, messages: strip(p.get("limit") === "1" ? all.slice(0, 1) : all) };
    }
    return { ok: false, error: "unknown_method" };
  }

  say(channel: string, user: string, text: string, more: Partial<Message> = {}, at = now()) {
    const m = { type: "message", channel, user, text, ts: tsOf(at), ...more };
    this.messages.push(m);
    for (const ws of this.sockets) ws.send(JSON.stringify(m));
    return m.ts;
  }

  push(event: object) {
    for (const ws of this.sockets) ws.send(JSON.stringify(event));
  }

  drop() {
    for (const ws of this.sockets) ws.terminate();
  }

  close() {
    this.drop();
    this.#ws.close();
    this.#http.close();
  }
}

const fake = new FakeSlack();
await fake.listen();
const kept = new Map<string, unknown>();
const settings = { site: fake.site, tokenCommand: "echo xoxc-good", cookieCommand: "echo xoxd-good" };
let slack: InstanceType<typeof Slack>;

function makeSlack() {
  slack = new Slack({
    setting: (name) => settings[name],
    followed: () => threads.followed("slack"),
    add: (message) => threads.take("slack", message),
    state: { get: <T>(key: string, fallback?: T) => (kept.has(key) ? structuredClone(kept.get(key)) as T : fallback), update: async (key, value) => void kept.set(key, structuredClone(value)) },
    refuse: (why) => new threadkinds.Refused(why),
  }, { tick: 40, retry: 20, retryMost: 60, retrySignIn: 40, save: 0 });
  const off = chats.onFollows(() => slack.look()), drop = threadkinds.register("slack", slack);
  slack.start();
  return async () => {
    off();
    drop();
    await slack.stop();
  };
}
let stop = makeSlack();

afterEach(async () => {
  for (const c of [...chats.all().values()]) for (const t of c.threads ?? []) await chats.letGo(c.id, t);
  await db.sql().query("delete from notices");
  Object.assign(settings, { site: fake.site, tokenCommand: "echo xoxc-good", cookieCommand: "echo xoxd-good" });
  fake.token = "xoxc-good";
  fake.failing.clear();
  fake.messages = [];
  await until(() => fake.sockets.size === 0);
  kept.clear();
});
after(async () => {
  await stop();
  fake.close();
  await db.close();
  r.drop();
});

async function until(done: () => unknown, what = String(done)) {
  for (let i = 0; i < 300; i++) {
    if (await done()) return;
    await new Promise((next) => setTimeout(next, 10));
  }
  assert.fail(`never: ${what}`);
}
const settle = () => new Promise((done) => setTimeout(done, 150));
async function chat(more: object = {}) {
  const c = await chats.newChat();
  Object.assign(c, more);
  await chats.save(c);
  return c;
}
const texts = async () => (await notices.forChats()).map((n) => n.text);
async function following(given: string, more: object = {}) {
  const c = await chat(more), id = await threads.idOf(given, true);
  await chats.follow(c.id, id);
  await until(() => slack.connected && !fake.failing.size);
  return { chat: c, id };
}
const linkTo = (channel: string, ts?: string) => `${fake.site}/archives/${channel}${ts ? `/p${ts.replace(".", "")}` : ""}`;

test("Slack's links are read as a thread or a channel, and another site's are not", () => {
  const site = "https://acme.slack.com";
  assert.equal(idFrom(`${site}/archives/C0TEAM/p1700000000123456`, site), "slack:C0TEAM:1700000000.123456");
  assert.equal(idFrom(`${site}/archives/C0TEAM/p1700000099123456?thread_ts=1700000000.123456&cid=C0TEAM`, site), "slack:C0TEAM:1700000000.123456");
  assert.equal(idFrom(`${site}/archives/C0TEAM`, site), "slack:C0TEAM");
  assert.equal(idFrom("https://app.slack.com/client/T0ACME/C0TEAM", site), "slack:C0TEAM");
  assert.equal(idFrom("slack:C0TEAM:1700000000.123456", site), "slack:C0TEAM:1700000000.123456");
  for (const other of ["https://evil.slack.com/archives/C0TEAM", "https://github.com/acme/api/pull/7", "ABC-12", "slack:nope", `${site}/files/U1/F1`]) assert.equal(idFrom(other, site), null, other);
});

test("an app's message is read from its blocks when they say more than its text", () => {
  assert.equal(rawOf({ bot_id: "B1", text: "off today", blocks: [{ type: "section", text: { text: "<@UANN> off today" } }] }), "<@UANN> off today");
  assert.equal(rawOf({ text: "hello", blocks: [{ type: "section", text: { text: "hello, longer" } }] }), "hello");
});

test("only a followed thread's messages are kept, and an edit, a join or another thread's is not", async () => {
  const root = fake.say("C0TEAM", "UANN", "who builds the hub?", {}, now() - 500), other = fake.say("C0TEAM", "UANN", "lunch?", {}, now() - 400);
  const { id } = await following(linkTo("C0TEAM", root));
  assert.equal(id, `slack:C0TEAM:${root}`);
  fake.say("C0TEAM", "UBOB", "not this one", { thread_ts: other });
  fake.say("C0OTHER", "UBOB", "nor this one");
  fake.push({ type: "message", subtype: "message_changed", hidden: true, channel: "C0TEAM", ts: tsOf(now()), message: { text: "edited" } });
  fake.say("C0TEAM", "UBOB", "<@UANN> I do &amp; ann reviews", { thread_ts: root });
  await until(async () => (await texts()).length);
  await settle();
  const [n, ...more] = await notices.forChats();
  assert.equal(more.length, 0);
  assert.deepEqual([n.text, n.who, n.place, n.mine], ["@ann I do & ann reviews", "bob", "#team", false]);
  assert.match(n.link, /\/archives\/C0TEAM\/p\d{16}\?thread_ts=/);
  assert.equal(threads.kindOf(n), "the Slack thread in #team");
  assert.equal((await db.sql().query("select 1 from notices")).rows.length, 1);
});

test("a whole channel brings its messages and the replies under them, saying what a reply is under", async () => {
  const root = fake.say("C0TEAM", "UANN", "who builds the hub?", {}, now() - 500);
  await following(linkTo("C0TEAM"));
  fake.say("C0TEAM", "UBOB", "new topic");
  fake.say("C0TEAM", "UBOB", "me", { thread_ts: root });
  await until(async () => (await texts()).length === 2);
  assert.deepEqual(await texts(), ["new topic", "me\n(a reply under “who builds the hub?”)"]);
  assert.equal(threads.kindOf((await notices.forChats())[0]), "the Slack channel #team");
});

test("a message Slack gives no name for still arrives, under what is known of it", async () => {
  await following(linkTo("C0TEAM"));
  fake.failing.add("users.info");
  fake.say("C0TEAM", "UGONE", "from a deleted account");
  await until(async () => (await texts()).length === 1);
  assert.equal((await notices.forChats())[0].who, "UGONE");
});

test("the user's own message is kept as theirs", async () => {
  await following(linkTo("C0TEAM"));
  fake.say("C0TEAM", "UME", "mine");
  await until(async () => (await notices.forChats()).some((n) => n.mine));
});

test("the socket is open only while something is followed", async () => {
  await settle();
  assert.equal(fake.sockets.size, 0);
  const { chat: c, id } = await following(linkTo("C0TEAM"));
  assert.equal(fake.sockets.size, 1);
  await chats.letGo(c.id, id);
  await until(() => fake.sockets.size === 0);
});

test("an issue coming to Done closes the socket, and reopening it reads back what was said meanwhile", async () => {
  const i = store.blank(await store.newSlug("Hub"), "Hub");
  i.state = "running";
  await store.save(i);
  await following(linkTo("C0TEAM"), { issue: i.slug });
  await store.move(await store.load(i.slug), { state: "done" });
  await until(() => fake.sockets.size === 0);
  fake.say("C0TEAM", "UBOB", "said while done");
  await settle();
  assert.deepEqual(await texts(), []);
  await store.move(await store.load(i.slug), { state: "running" });
  await until(async () => (await texts()).includes("said while done"));
});

test("a muted thread on an open issue still gathers its messages", async () => {
  const { chat: c, id } = await following(linkTo("C0TEAM"));
  await chats.setSubscribed(c.id, id, false);
  await settle();
  fake.say("C0TEAM", "UBOB", "while muted");
  await until(async () => (await texts()).includes("while muted"));
});

test("what was said while the socket was closed is read back once", async () => {
  const root = fake.say("C0TEAM", "UANN", "who builds the hub?", {}, now() - 500);
  await following(linkTo("C0TEAM"));
  fake.failing.add("rtm.connect");
  fake.drop();
  await until(() => !slack.connected);
  fake.say("C0TEAM", "UBOB", "missed");
  fake.say("C0TEAM", "UBOB", "missed reply", { thread_ts: root });
  await settle();
  assert.deepEqual(await texts(), []);
  fake.failing.clear();
  await until(async () => (await texts()).length === 2);
  await settle();
  assert.deepEqual((await texts()).map((t) => t.split("\n")[0]).sort(), ["missed", "missed reply"]);
});

test("a read-back that fails is tried again, and loses nothing", async () => {
  await following(linkTo("C0TEAM"));
  fake.failing.add("rtm.connect");
  fake.drop();
  await until(() => !slack.connected);
  fake.say("C0TEAM", "UBOB", "missed");
  fake.failing.add("conversations.history");
  fake.failing.delete("rtm.connect");
  await until(() => slack.connected);
  await settle();
  assert.deepEqual(await texts(), []);
  fake.failing.clear();
  await until(async () => (await texts()).includes("missed"));
});

test("a restart of desk reads back from where it stopped", async () => {
  await following(linkTo("C0TEAM"));
  await stop();
  fake.say("C0TEAM", "UBOB", "while desk was down");
  stop = makeSlack();
  await until(async () => (await texts()).includes("while desk was down"));
});

test("a login that ended wakes one chat, once, and a renewed one reads back what it missed", async () => {
  const { id } = await following(linkTo("C0TEAM"));
  await following(linkTo("C0OTHER"));
  fake.token = "xoxc-new";
  fake.drop();
  await until(async () => (await texts()).length === 1);
  const calls = fake.calls.length;
  await settle();
  assert.equal(fake.calls.length, calls);
  const told = await notices.forChats();
  assert.equal(told.length, 1);
  assert.match(told[0].text, /Slack ended the login/);
  fake.say("C0TEAM", "UBOB", "missed");
  settings.tokenCommand = "echo xoxc-new";
  await until(async () => (await notices.forChats()).some((n) => n.thread === id && n.text === "missed"));
  assert.equal(kept.get("ended"), null);
});

test("a link Slack does not show, or a channel the user is not in, is refused with the reason", async () => {
  await assert.rejects(threads.idOf(linkTo("C0GONE"), true), (e: Error) => e instanceof threads.Refused && /channel_not_found/.test(e.message));
  await assert.rejects(threads.idOf(linkTo("C0AWAY"), true), (e: Error) => e instanceof threads.Refused && /You are not in #away/.test(e.message));
  await assert.rejects(threads.idOf(linkTo("C0TEAM", "1700000000.000009"), true), threads.Refused);
});

test("a thread is read whole with the user's own messages named as theirs, and a channel with its replies under each", async () => {
  const root = fake.say("C0TEAM", "UANN", "who builds the hub?", {}, now() - 500);
  fake.say("C0TEAM", "UME", "I can", { thread_ts: root }, now() - 400);
  fake.say("C0TEAM", "UBOB", "later topic", {}, now() - 300);
  assert.deepEqual((await threads.whole(`slack:C0TEAM:${root}`)).map((s) => [s.who, s.text]), [["ann", "who builds the hub?"], ["me (the user)", "I can"]]);
  assert.deepEqual((await threads.whole("slack:C0TEAM")).map((s) => s.who), ["ann", "↳ me (the user)", "bob"]);
});

const at = (minutesAgo: number, more: object = {}) => ({ source: "slack", at: now() - minutesAgo * 60, ...more }) as import("../src/notices.ts").Notice;

test("Slack wakes a chat after ten quiet minutes, or thirty after the first new message", () => {
  assert.equal(wakes.ready([at(5)]), false);
  assert.equal(wakes.ready([at(11)]), true);
  assert.equal(wakes.ready([at(20), at(2)]), false);
  assert.equal(wakes.ready([at(31), at(1)]), true);
  assert.equal(wakes.ready([at(0, { source: "jira" })]), true);
});

test("the user's own messages wake nothing, and go along with someone else's", () => {
  assert.equal(wakes.ready([at(60, { mine: true })]), false);
  assert.equal(wakes.ready([at(60, { mine: true }), at(5)]), false);
  assert.equal(wakes.ready([at(60, { mine: true }), at(12)]), true);
});

test("a chat that takes an issue over gets the messages still waiting for the one before it", async () => {
  const { chat: before, id } = await following(linkTo("C0TEAM"));
  fake.say("C0TEAM", "UBOB", "waiting");
  await until(async () => (await texts()).length === 1);
  const next = await chat();
  await chats.follow(next.id, id);
  await wakes.sort(await notices.forChats());
  assert.deepEqual((await notices.forChats()).map((n) => [n.chat, n.text]), [[next.id, "waiting"]]);
  await chats.letGo(next.id, id);
  await wakes.sort(await notices.forChats());
  assert.deepEqual(await texts(), []);
  assert.notEqual(before.id, next.id);
});

test("what an attach's answer already gave does not wake the chat again", async () => {
  const { id } = await following(linkTo("C0TEAM"));
  const early = Number(fake.say("C0TEAM", "UBOB", "in the answer"));
  await until(async () => (await texts()).length === 1);
  await notices.readUpTo(id, early);
  assert.deepEqual(await texts(), []);
});

test("a conversation is named by what it is, a group DM that became a channel included", async () => {
  const named = async (id: string) => { const { title, name } = await slack.summarize(id); return [title, name]; };
  assert.deepEqual(await named("slack:C0GREW"), ["#grew", "whole channel"]);
  assert.deepEqual(await named("slack:G0THREE"), ["group DM ann, bob, me", "every message"]);
  assert.deepEqual(await named("slack:D0ANN"), ["DM with ann", "every message"]);
});

test("a followed Slack thread does not hold an issue open, and is listed under Slack", async () => {
  assert.equal(await silence.threadOpen("slack:C0TEAM"), false);
  const i = store.blank(await store.newSlug("Listed"), "Listed");
  await store.save(i);
  const root = fake.say("C0TEAM", "UANN", "who builds the hub?\nsecond line", {}, now() - 500);
  const { id } = await following(linkTo("C0TEAM", root), { issue: i.slug });
  const { threads: [row] } = await pages.issueThreads(i.slug);
  assert.deepEqual([row.id, row.group, row.name, (row as { title?: string }).title, row.url], [id, "slack", "#team", "who builds the hub?", linkTo("C0TEAM", root)]);
});
