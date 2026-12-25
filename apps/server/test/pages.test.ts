import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Row } from "../src/inbox.ts";
import { TestRepo } from "./repo.ts";

const NOW = Date.now() / 1000;
const TONIGHT = {
  id: 4, kind: "tonight", title: "Stop at 23:00 tonight", why: "You wake near 7:00.", said: null as string | null, accept: "Park for tonight", refuse: "Stay up",
  done: "Parked until 7:00", after: "desk stays quiet.", at: NOW - 60, ends: NOW + 1800, until: NOW + 28800,
};
let decision: typeof TONIGHT | null = null;
const asked: string[] = [];
const program = createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; });
  req.on("end", () => {
    asked.push(`${req.method} ${req.url} ${body}`.trim());
    const path = req.url!.split("?")[0];
    if (path === "/api/keeper/answer") {
      const { id, said } = JSON.parse(body) as { id: number; said: string | null };
      if (id !== decision?.id) return void res.writeHead(400).end(JSON.stringify({ error: `no decision ${id}` }));
      decision = { ...decision, said };
      return void res.end(JSON.stringify({ id, said }));
    }
    res.end(JSON.stringify(path === "/api/keeper/week" ? { left: 800, allowance: 1000, until: "2026-12-27", food: 300, free: 500 }
      : { decision, next: "Tonight." }));
  });
});
await new Promise<void>((done) => program.listen(0, "127.0.0.1", done));
const address = `http://127.0.0.1:${(program.address() as AddressInfo).port}`;

const r = new TestRepo(), data = join(r.root, "data");
mkdirSync(data, { recursive: true });
Object.assign(process.env, { HOME: r.root, DESK_DATA: data, DESK_ENV: "test" });
const db = await import("../src/db.ts"), settings = await import("../src/settings.ts"), extensions = await import("../src/extensions.ts");
const chats = await import("../src/chats.ts"), inbox = await import("../src/inbox.ts"), inboxItems = await import("../src/inboxitems.ts"), pages = await import("../src/pages.ts"), push = await import("../src/push.ts");
await db.open();
await chats.readIn();
await inbox.load();
await settings.put("keeper.url", address);
for (const name of ["drawio", "pool", "seat"]) await db.write((tx) => tx.query("insert into extensions_off (name) values ($1)", [name]));
await extensions.start();
const atFirst = extensions.one("keeper").on;
await extensions.turn("keeper", true);

after(async () => {
  await extensions.turn("keeper", false);
  program.close();
  await db.close();
  r.drop();
});

const ask = (method: string, path: string, body?: unknown, query = "") => extensions.askPage("keeper", { method, path, query, body });
async function until(holds: () => unknown) {
  for (let i = 0; i < 100 && !holds(); i++) await new Promise((done) => setTimeout(done, 20));
  assert.ok(holds());
}
async function row(): Promise<Row | undefined> {
  await pages.notifications(new Map());
  return inbox.shown().find((n) => n.why === "decision");
}
const again = async () => {
  await extensions.turn("keeper", false);
  await extensions.turn("keeper", true);
};

test("an optional extension runs only once it is installed, and is there again as desk starts", async () => {
  assert.equal(atFirst, false);
  assert.deepEqual([extensions.one("keeper").optional, extensions.one("keeper").on, extensions.one("pool").optional], [true, true, false]);
  const kept = async () => (await db.sql().query<{ name: string }>("select name from extensions_installed")).rows.map((r) => r.name);
  assert.deepEqual(await kept(), ["keeper"]);
  await extensions.turn("keeper", false);
  assert.deepEqual(await kept(), []);
  await extensions.turn("keeper", true);
});

test("what the app asks an extension comes and goes with the extension", async () => {
  await until(() => extensions.drawn().bar.length);
  assert.deepEqual(extensions.drawn().pages, [{ id: "keeper", title: "Keeper" }]);
  assert.equal(extensions.drawn().bar[0].text, "Week $(ring-50) 1k");
  await extensions.turn("keeper", false);
  assert.deepEqual(extensions.drawn().pages, []);
  assert.throws(() => ask("GET", "decision"), /No running extension has the page keeper/);
  await extensions.turn("keeper", true);
  assert.deepEqual(extensions.drawn().pages, [{ id: "keeper", title: "Keeper" }]);
});

test("a request goes to the program as it was asked, and its refusal comes back as desk says one", async () => {
  asked.length = 0;
  assert.deepEqual(await ask("GET", "decision", undefined, "at=2026-12-22"), { status: 200, body: { decision: null, next: "Tonight." } });
  assert.ok(asked.includes("GET /api/keeper/decision?at=2026-12-22"));
  assert.deepEqual(await ask("POST", "answer", { id: 9, said: "accept" }), { status: 400, body: { detail: "no decision 9" } });
});

test("only a decision and its answer are asked through desk", async () => {
  asked.length = 0;
  for (const [method, path] of [["GET", "now"], ["GET", "money"], ["GET", "answer"], ["POST", "event"], ["POST", "decision"]]) assert.equal((await ask(method, path)).status, 404, `${method} ${path}`);
  assert.deepEqual(asked.filter((line) => !/^GET \/api\/keeper\/(week|decision)$/.test(line)), []);
});

test("a decision waits unread in the Inbox with an answer on each button, and is read once answered", async () => {
  assert.equal(await row(), undefined);
  decision = { ...TONIGHT };
  await again();
  await until(() => inboxItems.all().length);
  const waiting = (await row())!;
  assert.deepEqual([waiting.slug, waiting.title, waiting.says, waiting.read, waiting.waits], ["keeper", TONIGHT.title, TONIGHT.why, null, true]);
  const { url, tag, actions } = JSON.parse(push.message(waiting));
  assert.deepEqual([url, tag], ["/inbox?i=keeper", "keeper"]);
  assert.deepEqual(actions, [
    { action: "0", title: "Park for tonight", url: "/api/pages/keeper/answer", body: { id: 4, said: "accept" }, done: { title: "Parked until 7:00", body: "desk stays quiet." } },
    { action: "1", title: "Stay up", url: "/api/pages/keeper/answer", body: { id: 4, said: "refuse" } },
  ]);
  assert.ok(Math.abs(push.ttl(waiting) - 1800) <= 5);

  assert.equal((await ask("POST", "answer", { id: 4, said: "accept" })).status, 200);
  const answered = (await row())!;
  assert.deepEqual([answered.title, answered.waits, answered.at], ["Parked until 7:00", false, TONIGHT.at]);
  assert.ok(answered.read);
});

test("parked, only an alarm set for that minute reaches the phone, until the answer is taken back", async () => {
  const rows = [{ why: "chat replied" }, { why: "due now" }] as Row[];
  assert.deepEqual(await push.passing(rows), [rows[1]]);
  assert.equal((await ask("POST", "answer", { id: 4, said: null })).status, 200);
  assert.deepEqual(await push.passing(rows), rows);
  assert.ok((await row())!.read);
});

test("a decision that comes back hours later waits in the Inbox and stays off the phone", async () => {
  const rows = [{ why: "decision", at: NOW - 60 }, { why: "decision", at: NOW - 8 * 3600 }, { why: "chat replied", at: NOW - 8 * 3600 }] as Row[];
  assert.deepEqual(await push.passing(rows), [rows[0], rows[2]]);
});

test("a restart keeps the decision that waits, so it is not new again", async () => {
  const kept = inboxItems.all();
  await inboxItems.load();
  assert.deepEqual(inboxItems.all(), kept);
  decision = null;
  await again();
  await until(() => inboxItems.all().length === 0);
  assert.equal(await row(), undefined);
});

test("a test desk runs an engine of its own, on a folder of its own, and asks the user's nothing", async () => {
  await until(() => asked.at(-1) === "GET /api/keeper/decision");
  await extensions.configure("keeper", { "keeper.url": null });
  asked.length = 0;
  let said: Awaited<ReturnType<typeof ask>> | undefined;
  for (let i = 0; i < 200 && said?.status !== 200; i++) {
    said = await ask("GET", "decision");
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(said?.status, 200);
  assert.ok(existsSync(join(data, "keeper", "keeper.db")));
  assert.deepEqual(asked, []);
  await extensions.configure("keeper", { "keeper.url": address });
  assert.equal((await ask("GET", "decision")).status, 200);
  assert.ok(asked.length > 0);
});

test("a program that is down says so", async () => {
  await extensions.configure("keeper", { "keeper.url": "http://127.0.0.1:9" });
  assert.deepEqual(await ask("GET", "decision"), { status: 503, body: { detail: "keeper is not answering." } });
});
