import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, projects = join(home, ".claude", "projects");
fs.mkdirSync(join(projects, "chat"), { recursive: true });
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8790" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const transcript = await import("../src/transcript.ts");
await db.open();
await chats.readIn();

const host = createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(req.url === "/version" ? { version: "0123456789ab" } : []));
});
await new Promise<void>((done) => host.listen(join(home, "desk-host-8790-0123456789ab.sock"), done));

after(async () => {
  host.close();
  await db.close();
  r.drop();
});

function listings(run: () => Promise<unknown>): Promise<number> {
  const real = fs.readdirSync;
  let n = 0;
  fs.readdirSync = ((path: string, ...rest: unknown[]) => {
    if (path === projects) n++;
    return (real as (...args: unknown[]) => unknown)(path, ...rest);
  }) as typeof fs.readdirSync;
  syncBuiltinESMExports();
  return run().then(() => n).finally(() => {
    fs.readdirSync = real;
    syncBuiltinESMExports();
  });
}

test("chats with no transcript cost a start one listing of the folders", async () => {
  for (let i = 0; i < 40; i++) await chats.newChat();
  assert.ok((await listings(() => chats.readIn())) <= 1);
});

test("a transcript written since the last listing is found at once", () => {
  assert.equal(transcript.pathOf("late"), null);
  fs.writeFileSync(join(projects, "chat", "late.jsonl"), "");
  assert.equal(transcript.pathOf("late"), join(projects, "chat", "late.jsonl"));
});

test("until a host says hello, desk answers from what the hosts said before it restarted", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    await db.write((tx) => tx.query("insert into sessions (id, open, working, asks, prompted, replied, ended, updated) values ('s1', true, true, 0, 100, 90, 90, 100)"));
    await turns.load();
    assert.equal(turns.reports(), false);
    assert.deepEqual([turns.prompted("s1"), turns.replied("s1"), turns.ended("s1"), turns.working("s1")], [100, 90, 90, true]);
    mock.timers.tick(5000);
    assert.deepEqual([turns.prompted("s1"), turns.replied("s1"), turns.ended("s1"), turns.working("s1")], [null, null, null, false]);
  } finally {
    mock.timers.reset();
  }
});
