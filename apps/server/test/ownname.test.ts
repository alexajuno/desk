import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo();
Object.assign(process.env, { HOME: r.root, DESK_DATA: join(r.root, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: r.root, DESK_NAME: "Desk.Example.com" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), { create } = await import("../src/app.ts");
await db.open();
await chats.readIn();
const app = await create();
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

const NAME = "desk.example.com", ELSEWHERE = "203.0.113.7";
const OWN = Object.values(networkInterfaces()).flatMap((all) => all ?? []).map((a) => a.address);

// A request as the proxy passes it on: from loopback, unless told, with the client's address in X-Forwarded-For.
const through = (forwarded?: string, more: Record<string, string> = {}) => ({ host: NAME, ...(forwarded === undefined ? {} : { "x-forwarded-for": forwarded }), ...more });
const programs = async (headers: Record<string, string>, remoteAddress = "127.0.0.1") => {
  const res = await app.inject({ url: "/api/programs", headers, remoteAddress });
  assert.equal(res.statusCode, 200);
  return res.json() as string[];
};
// An empty command is refused once past the gate (422), so nothing here ever opens a window.
const run = async (headers: Record<string, string>) =>
  (await app.inject({ method: "POST", url: "/api/live/00000000-0000-0000-0000-000000000000/run", headers, payload: { command: "" } })).statusCode;

test("desk answers at DESK_NAME, and to nothing near it", async () => {
  const asked = async (host: string) => (await app.inject({ url: "/api/page/latest", headers: { host } })).statusCode;
  for (const host of [NAME, "DESK.example.com", `${NAME}:443`, "127.0.0.1:8790", "laptop.tail1234.ts.net"]) assert.equal(await asked(host), 200, host);
  for (const host of ["example.com", `a.${NAME}`, `x${NAME}`, `${NAME}.evil.example`, "desk.example.co"]) assert.equal(await asked(host), 403, host);
});

test("its page writes over HTTPS alone", async () => {
  const wrote = async (origin: string) => (await app.inject({ method: "POST", url: "/api/page/slow-open", headers: { host: NAME, origin }, payload: {} })).statusCode;
  assert.equal(await wrote(`https://${NAME}`), 200);
  for (const origin of [`http://${NAME}`, `https://a.${NAME}`, "https://evil.example"]) assert.equal(await wrote(origin), 403, origin);
});

test("the programs are listed to this machine's own addresses", async () => {
  for (const own of [...OWN, "::ffff:127.0.0.1", `${ELSEWHERE}, 127.0.0.1`]) assert.ok((await programs(through(own))).length, own);
  for (const other of [ELSEWHERE, `127.0.0.1, ${ELSEWHERE}`, "", "unknown"]) assert.deepEqual(await programs(through(other)), [], other);
  assert.deepEqual(await programs(through()), []);
  assert.deepEqual(await programs(through("127.0.0.1"), ELSEWHERE), []);
});

test("Run takes this machine's page alone", async () => {
  const origin = `https://${NAME}`;
  assert.equal(await run(through("127.0.0.1", { origin })), 422);
  for (const headers of [through(ELSEWHERE, { origin }), through(`127.0.0.1, ${ELSEWHERE}`, { origin }), through(undefined, { origin }),
    through("127.0.0.1"), through("127.0.0.1", { origin: `http://${NAME}` })]) assert.equal(await run(headers), 403, JSON.stringify(headers));
});
