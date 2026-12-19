import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const voice = await import("../src/voice.ts"), settings = await import("../src/settings.ts");

const app = Fastify();
await app.register(websocket);
app.get("/api/voice", { websocket: true }, (socket) => voice.connect(socket));
await app.listen({ port: 0, host: "127.0.0.1" });
const { port } = app.server.address() as { port: number };
after(async () => {
  await app.close();
  r.drop();
});

async function run(command: string | undefined, sound: string[] = []) {
  await settings.put("voice.command", command);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/voice`), lines: string[] = [];
  ws.on("message", (data) => lines.push(String(data)));
  ws.on("open", () => { for (const part of sound) ws.send(Buffer.from(part)); });
  const closed = new Promise<{ code: number; reason: string }>((done) => ws.on("close", (code, reason) => done({ code, reason: String(reason) })));
  return { ws, lines, closed };
}

test("the sound goes to the command, and each line it prints comes back", async () => {
  const { lines, closed } = await run("head -c 6; echo; echo done", ["abc", "def"]);
  assert.equal((await closed).code, 1000);
  assert.deepEqual(lines, ["abcdef", "done"]);
});

test("with no command the socket says how to set one", async () => {
  const { code, reason } = await (await run(undefined)).closed;
  assert.equal(code, 4004);
  assert.match(reason, /voice\.command/);
});

test("a command that fails closes the socket with its last words, cut to what a close holds", async () => {
  const { code, reason } = await (await run(`echo first >&2; printf 'quota %0200d' 0 >&2; exit 3`)).closed;
  assert.equal(code, 4001);
  assert.match(reason, /^quota 0+$/);
  assert.ok(Buffer.byteLength(reason) <= 123);
});

test("closing the socket ends the command", async () => {
  const mark = join(home, "ended");
  const { ws, lines } = await run(`echo ready; cat > /dev/null; echo yes > ${mark}`);
  while (!lines.length) await new Promise((done) => setTimeout(done, 10));
  ws.close();
  for (let i = 0; i < 100 && !existsSync(mark); i++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(readFileSync(mark, "utf8"), "yes\n");
});
