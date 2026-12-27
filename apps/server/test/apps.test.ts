import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, request, type ServerResponse } from "node:http";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home });
mkdirSync(join(home, ".claude"), { recursive: true });
const files = join(home, "garden");
mkdirSync(files);
writeFileSync(join(files, "icon.svg"), "<svg/>");
writeFileSync(join(home, "secret.svg"), "<svg/>");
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
const port = (app.server.address() as { port: number }).port, rein = `http://127.0.0.1:${port}`;
beforeEach(() => {
  asked = [];
  apps.drop("test");
  apps.register("test", "garden", { url: at, files, title: "Garden" });
});
after(async () => {
  await app.close();
  program.close();
  program.closeAllConnections();
  await db.close();
  r.drop();
});

test("rein lists itself first, then each app an extension put under its address, an icon's address changing with it", async () => {
  const listed = async () => ((await (await fetch(`${rein}/api/apps`)).json()) as { apps: { name: string; href: string; mark: string }[] }).apps;
  const [own, garden] = await listed();
  assert.deepEqual([own!.name, own!.href, own!.mark.split("?")[0]], ["rein", "/", "/favicon.svg"]);
  assert.deepEqual([garden!.name, garden!.href], ["Garden", "/garden/"]);
  assert.match(garden!.mark, /^\/garden\/icon\.svg\?v=[0-9a-f]{8}$/);
  writeFileSync(join(files, "icon.svg"), "<svg></svg>");
  assert.notEqual((await listed())[1]!.mark, garden!.mark);
  apps.drop("test");
  assert.deepEqual((await listed()).map((app) => app.name), ["rein"]);
});

test("rein draws an app's pages itself, and serves its files from its folder only", async () => {
  for (const path of ["/garden", "/garden/", "/garden/beds/3?show=all"]) assert.ok([200, 503].includes((await fetch(rein + path)).status), path);
  const icon = await fetch(`${rein}/garden/icon.svg`);
  assert.deepEqual([icon.status, icon.headers.get("content-type"), icon.headers.get("cache-control")], [200, "image/svg+xml", "no-cache"]);
  for (const path of ["/garden/none.svg", "/garden/%2e%2e%2fsecret.svg", "/garden/..%2Fsecret.svg"]) assert.equal((await fetch(rein + path)).status, 404, path);
  assert.equal(asked.length, 0);
});

test("an app's API reaches its server as it was asked, Host and Origin untouched", async () => {
  const said = await fetch(`${rein}/api/garden/plant`, { method: "POST", headers: { "content-type": "application/json", origin: rein }, body: '{ "bed": 3 }' });
  assert.equal(said.status, 200);
  assert.deepEqual(asked.map((a) => [a.method, a.url, a.body]), [["POST", "/api/garden/plant", '{ "bed": 3 }']]);
  assert.equal(asked[0]!.headers.host, `127.0.0.1:${port}`);
  assert.equal(asked[0]!.headers.origin, rein);
});

test("a stream arrives as it is written, and closes at the app when the page goes", { timeout: 5000 }, async () => {
  const words: string[] = [];
  let next!: () => void;
  const heard = () => new Promise<void>((done) => (next = done));
  let wait = heard();
  const page = request(`${rein}/api/garden/live`, (res) => res.on("data", (c) => { words.push(String(c)); next(); }));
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

test("an app may refuse a request before it leaves rein", async () => {
  apps.drop("test");
  apps.register("test", "garden", { url: at, files, title: "Garden", refuse: (method) => (method === "GET" ? null : "Only looking.") });
  const no = await fetch(`${rein}/api/garden/plant`, { method: "POST" });
  assert.deepEqual([no.status, await no.json()], [403, { error: "Only looking." }]);
  await (await fetch(`${rein}/api/garden/beds`)).text();
  assert.equal(asked.length, 1);
});

test("rein's own addresses win over an app's, and one no app has is not found", async () => {
  apps.register("test", "version", { url: at, files, title: "Version" });
  await (await fetch(`${rein}/version`)).text();
  assert.equal(asked.length, 0);
  for (const path of ["/nowhere", "/nowhere/at/all", "/api/nowhere/x", "/api/page/nowhere"]) assert.equal((await fetch(rein + path)).status, 404, path);
  assert.throws(() => apps.register("test", "garden", { url: at, files, title: "Other" }), /already exists/);
  assert.throws(() => apps.register("test", "../x", { url: at, files, title: "Other" }), /cannot name an app/);
});

test("an app that is down says so", async () => {
  apps.drop("test");
  apps.register("test", "garden", { url: "http://127.0.0.1:9", files, title: "Garden" });
  const down = await fetch(`${rein}/api/garden/beds`);
  assert.deepEqual([down.status, await down.json()], [503, { error: "Garden is not answering." }]);
});
