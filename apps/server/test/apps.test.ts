import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, request, type ServerResponse } from "node:http";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home });
mkdirSync(join(home, ".claude"), { recursive: true });
const db = await import("../src/db.ts"), apps = await import("../src/apps.ts");

let asked: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [];
let stream: ServerResponse | null = null, left = 0;
const program = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c)).on("end", () => {
    asked.push({ method: req.method!, url: req.url!, headers: req.headers, body });
    if (req.url === "/api/garden/live") {
      stream = res;
      res.on("close", () => left++);
      return void res.writeHead(200, { "content-type": "text/event-stream" }).write("data: one\n\n");
    }
    if (req.url === "/garden/old") return void res.writeHead(302, { location: "/garden/new" }).end();
    res.writeHead(req.url === "/garden/none" ? 404 : 200, { "content-type": "text/plain", etag: '"7"', connection: "close" }).end("grown");
  });
});
await new Promise<void>((done) => program.listen(0, "127.0.0.1", done));
const at = `http://127.0.0.1:${(program.address() as { port: number }).port}`;
await db.open();
const app = await (await import("../src/app.ts")).create();
await app.listen({ port: 0, host: "127.0.0.1" });
const port = (app.server.address() as { port: number }).port, desk = `http://127.0.0.1:${port}`;
beforeEach(() => {
  asked = [];
  apps.drop("test");
  apps.register("test", "garden", { url: at, title: "Garden" });
});
after(async () => {
  await app.close();
  program.close();
  program.closeAllConnections();
  await db.close();
  r.drop();
});

test("desk lists itself first, then each app an extension put under its address", async () => {
  const listed = async () => ((await (await fetch(`${desk}/api/apps`)).json()) as { apps: unknown[] }).apps;
  const own = { name: "desk", href: "/", mark: "/favicon.svg" };
  assert.deepEqual(await listed(), [own, { name: "Garden", href: "/garden/", mark: "/garden/icon.svg" }]);
  apps.drop("test");
  assert.deepEqual(await listed(), [own]);
});

test("an app's page and its API reach its server as they were asked, Host and Origin untouched", async () => {
  const page = await fetch(`${desk}/garden/beds/3?show=all`);
  assert.equal(await page.text(), "grown");
  assert.equal(page.headers.get("etag"), '"7"');
  const said = await fetch(`${desk}/api/garden/plant`, { method: "POST", headers: { "content-type": "application/json", origin: desk }, body: '{ "bed": 3 }' });
  assert.equal(said.status, 200);
  assert.deepEqual(asked.map((a) => [a.method, a.url, a.body]), [["GET", "/garden/beds/3?show=all", ""], ["POST", "/api/garden/plant", '{ "bed": 3 }']]);
  assert.equal(asked[1]!.headers.host, `127.0.0.1:${port}`);
  assert.equal(asked[1]!.headers.origin, desk);
});

test("an app's own answers come back as they are, a missing page and a redirect too", async () => {
  assert.equal((await fetch(`${desk}/garden/none`)).status, 404);
  const moved = await fetch(`${desk}/garden/old`, { redirect: "manual" });
  assert.deepEqual([moved.status, moved.headers.get("location")], [302, "/garden/new"]);
  const bare = await fetch(`${desk}/garden?a=1`, { redirect: "manual" });
  assert.deepEqual([bare.status, bare.headers.get("location")], [308, "/garden/?a=1"]);
});

test("a stream arrives as it is written, and closes at the app when the page goes", { timeout: 5000 }, async () => {
  const words: string[] = [];
  let next!: () => void;
  const heard = () => new Promise<void>((done) => (next = done));
  let wait = heard();
  const page = request(`${desk}/api/garden/live`, (res) => res.on("data", (c) => { words.push(String(c)); next(); }));
  page.on("error", () => {});
  page.end();
  await wait;
  wait = heard();
  stream!.write("data: two\n\n");
  await wait;
  assert.deepEqual(words, ["data: one\n\n", "data: two\n\n"]);
  page.destroy();
  while (!left) await new Promise((done) => setTimeout(done, 5));
});

test("an app may refuse a request before it leaves desk", async () => {
  apps.drop("test");
  apps.register("test", "garden", { url: at, title: "Garden", refuse: (method) => (method === "GET" ? null : "Only looking.") });
  const no = await fetch(`${desk}/api/garden/plant`, { method: "POST" });
  assert.deepEqual([no.status, await no.json()], [403, { error: "Only looking." }]);
  assert.equal((await fetch(`${desk}/garden/`)).status, 200);
  assert.equal(asked.length, 1);
});

test("desk's own addresses win over an app's, and one no app has is not found", async () => {
  apps.register("test", "version", { url: at, title: "Version" });
  await (await fetch(`${desk}/version`)).text();
  assert.equal(asked.length, 0);
  for (const path of ["/nowhere", "/nowhere/at/all", "/api/nowhere/x", "/api/page/nowhere"]) assert.equal((await fetch(desk + path)).status, 404, path);
  assert.throws(() => apps.register("test", "garden", { url: at, title: "Other" }), /already exists/);
  assert.throws(() => apps.register("test", "../x", { url: at, title: "Other" }), /cannot name an app/);
});

test("an app that is down says so", async () => {
  apps.drop("test");
  apps.register("test", "garden", { url: "http://127.0.0.1:9", title: "Garden" });
  const down = await fetch(`${desk}/api/garden/beds`);
  assert.deepEqual([down.status, await down.json()], [503, { error: "Garden is not answering." }]);
});
