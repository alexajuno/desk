import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const WEEK = { started: true, allowance: 1000, spent: 200, held: 0, food: 300, free: 500 };
const asked: string[] = [];
const program = createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; });
  req.on("end", () => {
    asked.push(`${req.method} ${req.url} ${body}`.trim());
    const refused = req.url === "/api/life/number";
    res.writeHead(refused ? 400 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(refused ? { error: "no number named rent" } : req.url === "/api/life/week" ? WEEK : { today: "2026-12-17" }));
  });
});
await new Promise<void>((done) => program.listen(0, "127.0.0.1", done));
const address = `http://127.0.0.1:${(program.address() as AddressInfo).port}`;

const r = new TestRepo(), data = join(r.root, "data");
mkdirSync(data, { recursive: true });
Object.assign(process.env, { HOME: r.root, DESK_DATA: data, DESK_ENV: "test" });
const db = await import("../src/db.ts"), settings = await import("../src/settings.ts"), extensions = await import("../src/extensions.ts");
await db.open();
await settings.put("life.url", address);
for (const name of ["drawio", "pool", "seat"]) await db.write((tx) => tx.query("insert into extensions_off (name) values ($1)", [name]));
await extensions.start();

after(async () => {
  await extensions.turn("life", false);
  program.close();
  await db.close();
  r.drop();
});

const ask = (method: string, path = "", body?: unknown, query = "") => extensions.askPage("life", { method, path, query, body });
async function until(holds: () => unknown) {
  for (let i = 0; i < 100 && !holds(); i++) await new Promise((done) => setTimeout(done, 20));
  assert.ok(holds());
}

test("the page comes once its program has answered, and goes with its extension", async () => {
  await until(() => extensions.drawn().pages.length);
  assert.deepEqual(extensions.drawn().pages, [{ id: "life", title: "Life" }]);
  assert.equal(extensions.drawn().bar[0].text, "Week $(ring-50) 1k");
  await extensions.turn("life", false);
  assert.deepEqual(extensions.drawn().pages, []);
  assert.throws(() => ask("GET"), /No running extension has the page life/);
  await extensions.turn("life", true);
  assert.deepEqual(extensions.drawn().pages, [{ id: "life", title: "Life" }]);
});

test("a request goes to the program as it was asked", async () => {
  asked.length = 0;
  assert.deepEqual(await ask("GET"), { status: 200, body: { today: "2026-12-17" } });
  assert.equal((await ask("GET", "judge", undefined, "price=5000")).status, 200);
  assert.equal((await ask("POST", "buy", { what: "socks", price: 5000 })).status, 200);
  for (const line of ["GET /api/life", "GET /api/life/judge?price=5000", 'POST /api/life/buy {"what":"socks","price":5000}']) assert.ok(asked.includes(line), line);
});

test("what the program refuses comes back as desk says a refusal", async () => {
  assert.deepEqual(await ask("POST", "number", { name: "rent", value: 1 }), { status: 400, body: { detail: "no number named rent" } });
});

test("a test desk changes nothing in the user's own program", async () => {
  await extensions.configure("life", { "life.url": null });
  assert.equal((await ask("POST", "nothing")).status, 403);
  await extensions.configure("life", { "life.url": address });
});

test("a program that is down says so", async () => {
  await extensions.configure("life", { "life.url": "http://127.0.0.1:9" });
  assert.deepEqual(await ask("GET"), { status: 503, body: { detail: "life-calc is not answering." } });
});
