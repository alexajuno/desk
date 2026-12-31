import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo();
Object.assign(process.env, { HOME: r.root, REIN_DATA: join(r.root, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: r.root });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), { create } = await import("../src/app.ts");
await db.open();
await chats.readIn();
const app = await create();
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

const asked = async (host: string) => (await app.inject({ url: "/api/page/latest", headers: { host } })).statusCode;

test("rein answers at its own names, and to no other site's", async () => {
  for (const host of ["127.0.0.1:8790", "localhost:8790", "[::1]:8790", "laptop.tail1234.ts.net"]) assert.equal(await asked(host), 200, host);
  for (const host of ["evil.example", "evil.example:8790", "127.0.0.1.evil.example", "ts.net.evil.example", "evilts.net"]) assert.equal(await asked(host), 403, host);
});
