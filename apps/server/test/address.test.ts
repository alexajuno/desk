import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, DESK_ADDRESS: "https://desk.example.com" });
mkdirSync(join(home, ".claude"), { recursive: true });

const db = await import("../src/db.ts");
await db.open();
const app = await (await import("../src/app.ts")).create();
await app.listen({ port: 0, host: "127.0.0.1" });
const port = (app.server.address() as { port: number }).port;

after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

const send = (host: string, origin?: string) => new Promise<number>((resolve, reject) => {
  const req = request({ port, host: "127.0.0.1", path: "/api/live/00000000-0000-4000-8000-000000000000/send", method: "POST",
    headers: { host, "content-type": "application/json", ...(origin ? { origin } : {}) } }, (res) => { res.resume(); resolve(res.statusCode!); });
  req.on("error", reject);
  req.end("{}");
});

const syncs = (host: string, origin: string) => new Promise<boolean>((resolve) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/sync`, { headers: { host, origin } });
  socket.on("open", () => { socket.terminate(); resolve(true); });
  socket.on("error", () => resolve(false));
});

test("desk's page at its public address writes and syncs", async () => {
  assert.equal(await send("desk.example.com", "https://desk.example.com"), 422);
  assert.equal(await syncs("desk.example.com", "https://desk.example.com"), true);
});

test("another site, a plain http origin or another host does not", async () => {
  assert.equal(await send("desk.example.com", "https://evil.example.com"), 403);
  assert.equal(await send("desk.example.com", "http://desk.example.com"), 403);
  assert.equal(await send("evil.example.com", "https://evil.example.com"), 403);
  assert.equal(await send("desk.example.com"), 403);
  assert.equal(await syncs("desk.example.com", "https://evil.example.com"), false);
  assert.equal(await syncs("evil.example.com", "https://desk.example.com"), false);
});
