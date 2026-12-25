import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8998", PATH: join(home, "bin") });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const notices = await import("../src/notices.ts"), wakes = await import("../src/wakes.ts"), agents = await import("../src/agents.ts");
const version = (await import("../src/hosted.ts")).version();

const GATHER = 300;
const held = new Map<string, boolean>();
let sent: { id: string; content: string; at: number }[] = [], met: typeof sent = [];
let closing: Promise<unknown> = Promise.resolve();

const server = createServer((req, res) => {
  let text = "";
  req.on("data", (c) => (text += c)).on("end", async () => {
    const [, , id, act] = req.url!.split("/");
    const answer = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/version") return answer({ version });
    if (req.url === "/sessions" && req.method === "GET") {
      return answer([...held].map(([i, working]) => ({ id: i, cwd: home, working, since: 0, tasks: 0, watchers: 0 })));
    }
    if (act === "send") {
      sent.push({ id, content: JSON.parse(text).content, at: Date.now() });
      say(id, true);
    }
    if (act === "interrupt") say(id, false);
    if (act === "close") {
      await closing;
      met.push(...to(id));
      return answer({ message: "far enough" }, 500);
    }
    answer({ id });
  });
});

const host = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
function say(id: string, working: boolean) {
  held.set(id, working);
  const now = Date.now();
  host.emit("message", JSON.stringify({ type: "session", id, open: true, working, prompted: 1, replied: working ? null : now, ended: working ? null : now, tasks: 0 }));
}

async function until(done: () => unknown, what = String(done)) {
  for (let i = 0; i < 300; i++) {
    if (await done()) return;
    await sleep(10);
  }
  assert.fail(`never: ${what}`);
}

let pull = 0, notice = 0;
async function following(working: boolean) {
  const chat = await chats.newChat(), thread = `github:acme:api:${++pull}`;
  await chats.follow(chat.id, thread);
  say(chat.session, working);
  await until(() => turns.working(chat.session) === working);
  return { session: chat.session, thread };
}
const failed = (thread: string, text = "the IGH-1 preview could not start") =>
  notices.add({ id: `${thread}:${++notice}`, source: "github", thread, place: "acme/api#1", who: "genai-delivery", text, link: "", at: Date.now() / 1000 });
const to = (session: string) => sent.filter((m) => m.id === session);

before(async () => {
  await db.open();
  await chats.readIn();
  await new Promise<void>((done) => server.listen(join(home, `desk-host-8998-${version}.sock`), done));
  turns.connect(host as unknown as WebSocket);
  host.emit("message", JSON.stringify({ type: "hello", version, sessions: [] }));
  await sleep(50);
  await wakes.start(GATHER);
});
beforeEach(() => {
  sent = [];
  met = [];
});
after(async () => {
  wakes.stop();
  server.close();
  server.closeAllConnections();
  await db.close();
  r.drop();
});

test("a failed preview reaches an idle chat once the gathering is over", async () => {
  const { session, thread } = await following(false), from = Date.now();
  await failed(thread);
  await until(() => to(session).length);
  assert.ok(to(session)[0].at - from >= GATHER - 20, `${to(session)[0].at - from} ms`);
  assert.match(to(session)[0].content, /the IGH-1 preview could not start/);
});

test("what comes within the gathering is one wake", async () => {
  const { session, thread } = await following(false);
  await failed(thread, "marked it ready for review");
  await sleep(GATHER / 3);
  await failed(thread, "merged it");
  await until(() => to(session).length);
  assert.match(to(session)[0].content, /marked it ready for review[^]*merged it/);
  await sleep(GATHER * 2);
  assert.equal(to(session).length, 1);
});

test("a chat at work gets it as its turn ends, and what came during that wake as the next one ends", async () => {
  const { session, thread } = await following(true);
  await failed(thread);
  await sleep(GATHER * 2);
  assert.equal(to(session).length, 0);
  const ended = Date.now();
  say(session, false);
  await until(() => to(session).length);
  assert.ok(to(session)[0].at - ended < GATHER, `${to(session)[0].at - ended} ms`);
  await failed(thread, "the lint workflow failed");
  await sleep(GATHER * 2);
  assert.equal(to(session).length, 1);
  say(session, false);
  await until(() => to(session).length === 2);
  assert.match(to(session)[1].content, /the lint workflow failed/);
});

test("turns that end while desk wakes another chat are looked at too", async () => {
  const both = [await following(true), await following(true), await following(true)];
  for (const { thread } of both) await failed(thread);
  await sleep(GATHER * 2);
  for (const { session } of both) say(session, false);
  await until(() => both.every(({ session }) => to(session).length === 1));
});

test("an edit of a message, which cuts the turn and starts the session again, is not met by a wake", async () => {
  const { session, thread } = await following(true);
  await failed(thread);
  closing = sleep(GATHER);
  await assert.rejects(agents.resumeFrom(session, "entry", "the new words", crypto.randomUUID(), () => {}), /far enough/);
  assert.deepEqual(met, []);
});
