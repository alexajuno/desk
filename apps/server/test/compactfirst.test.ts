import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket, WebSocketServer } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, bin = join(home, "bin"), socket = join(home, "host.sock"), log = join(home, "read.log");
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test" });
const { compactsFirst, AWAY, OVER } = await import("../src/agents.ts");

const CLAUDE = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const queue = [];
let busy = false, cut;
async function next() {
  if (busy || !queue.length) return;
  busy = true;
  const text = queue.shift();
  appendFileSync(${JSON.stringify(log)}, text + "\\n");
  const how = await new Promise((r) => {
    cut = () => r("aborted_streaming");
    setTimeout(() => r("completed"), text === "/compact" ? 700 : 200);
  });
  say({ type: "result", subtype: how === "completed" ? "success" : "error_during_execution", terminal_reason: how, is_error: how !== "completed", ...(how !== "completed" && { errors: ["cut"] }), duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: "", session_id: "s", total_cost_usd: 1, usage: {}, modelUsage: {}, permission_denials: [], uuid: "u" });
  busy = false;
  next();
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") return say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { commands: [], models: [], account: {} } } });
  if (m.type !== "user") return;
  const text = typeof m.message.content === "string" ? m.message.content : m.message.content.map((b) => b.text).join("");
  if (m.priority === "now" && busy) {
    queue.unshift(text);
    return cut();
  }
  queue.push(text);
  next();
}).on("close", () => process.exit(0));
`;

type State = { id: string; open: boolean; working: boolean; replied: number | null; ended: number | null; compacting?: boolean };
const states: State[] = [];
let host: ChildProcess, rein: WebSocketServer;

const post = (path: string, body: unknown) => new Promise<{ status: number; body: Record<string, unknown> }>((done, fail) => {
  const data = JSON.stringify(body);
  const req = request({ socketPath: socket, path, method: "POST", headers: { "content-type": "application/json" } }, (res) => {
    let text = "";
    res.on("data", (c) => (text += c)).on("end", () => done({ status: res.statusCode!, body: JSON.parse(text) }));
  });
  req.on("error", fail);
  req.end(data);
});
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (ok()) return;
    await sleep(50);
  }
  assert.fail(`never: ${what}`);
};
const read = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : []);
const of = (id: string) => states.filter((s) => s.id === id).map((s) => s.working);
const turnsOf = (id: string) => of(id).filter((w, i, all) => w !== (all[i - 1] ?? false));
const repliedAtWork = (id: string) => states.some((s) => s.id === id && s.working && s.replied !== null);
const fresh = () => {
  writeFileSync(log, "");
  return crypto.randomUUID();
};

before(async () => {
  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), CLAUDE);
  chmodSync(join(bin, "claude"), 0o755);
  rein = new WebSocketServer({ port: 0 });
  rein.on("connection", (ws) => ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    if (m.type === "session") states.push(m);
  }));
  const port = (rein.address() as { port: number }).port;
  host = spawn(process.execPath, [join(import.meta.dirname, "../src/host.ts"), "--socket", socket, "--rein", `http://127.0.0.1:${port}`],
    { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdio: "inherit" });
  await until("the host connects", () => rein.clients.size > 0);
});
after(() => {
  host.kill();
  rein.close();
  r.drop();
});

test("a session started cold compacts, then reads the message, as one turn", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "<rein-thread>moved</rein-thread>", compact: true });
  await until("both read", () => read().length === 2);
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["/compact", "<rein-thread>moved</rein-thread>"]);
  assert.deepEqual(turnsOf(id), [true, false]);
  assert.equal(states.some((s) => s.id === id && s.working && s.replied !== null), false);
});

test("a session held idle compacts first too, and what comes meanwhile stays in order", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "one" });
  await until("the first turn ends", () => of(id).at(-1) === false);
  await post(`/sessions/${id}/send`, { content: "two", compact: true });
  await post(`/sessions/${id}/send`, { content: "three" });
  await until("all read", () => read().length === 4);
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["one", "/compact", "two", "three"]);
});

test("a message that waits for the compaction can be taken back", async () => {
  const id = fresh(), uuid = crypto.randomUUID();
  await post("/sessions", { id, cwd: home, message: "never mind", uuid, compact: true });
  assert.deepEqual((await post(`/sessions/${id}/withdraw`, { uuid })).body, { withdrawn: true });
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["/compact"]);
});

test("a message to a session at work compacts nothing", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "one" });
  await post(`/sessions/${id}/send`, { content: "two", compact: true });
  await until("both read", () => read().length === 2);
  assert.deepEqual(read(), ["one", "two"]);
});

test("a session that asks compacts as its turn ends, then reads its note", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "one" });
  await post(`/sessions/${id}/compact`, { focus: "the plan", note: "carry on" });
  await until("all read", () => read().length === 3);
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["one", "/compact the plan", "carry on"]);
  assert.deepEqual(turnsOf(id), [true, false]);
  assert.equal(repliedAtWork(id), false);
});

test("a session that moves goes on in the new folder as one turn", async () => {
  const id = fresh(), moved = join(home, "moved"), seen: Record<string, unknown>[] = [];
  mkdirSync(moved);
  await post("/sessions", { id, cwd: home, message: "one" });
  await until("the turn starts", () => read().length === 1);
  const events = new WebSocket(`ws+unix://${socket}:/sessions/${id}/events`);
  events.on("message", (d) => seen.push(JSON.parse(String(d))));
  assert.equal((await post(`/sessions/${id}/move`, { cwd: moved })).status, 200);
  const { body } = await post(`/sessions/${id}/send`, { content: "<rein-push>moved</rein-push>" });
  await until("both read", () => read().length === 2);
  const row = (await post(`/sessions/${id}/send`, { content: "three" })).body;
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["one", "<rein-push>moved</rein-push>", "three"]);
  assert.deepEqual([row.cwd, row.since], [moved, body.since]);
  assert.deepEqual(turnsOf(id), [true, false]);
  assert.equal(states.some((s) => s.id === id && !s.open), false);
  assert.equal(repliedAtWork(id), false);
  assert.equal(seen.some((e) => e.type === "working" && !e.working), false);
  assert.equal(seen.find((e) => e.type === "closed")?.goesOn, true);
});

test("a move stopped before the turn ends leaves the session at rest", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "one" });
  await until("the turn starts", () => read().length === 1);
  await post(`/sessions/${id}/move`, { cwd: bin });
  await until("the turn ends", () => of(id).at(-1) === false);
  await until("its process ends", () => states.some((s) => s.id === id && !s.open));
  assert.deepEqual(read(), ["one"]);
  assert.equal(states.filter((s) => s.id === id).at(-1)!.replied !== null, true);
});

test("a message sent now and the turn it cuts short are one turn", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, message: "one" });
  await until("the turn starts", () => read().length === 1);
  await post(`/sessions/${id}/send`, { content: "two", priority: "now" });
  await until("both read", () => read().length === 2);
  await sleep(100);
  assert.equal(of(id).at(-1), true);
  await until("the turn ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["one", "two"]);
  assert.deepEqual(turnsOf(id), [true, false]);
});

test("an idle compaction is told apart from a turn", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, compact: true });
  await until("it compacts", () => read().length === 1);
  await until("it ends", () => of(id).at(-1) === false);
  assert.deepEqual(read(), ["/compact"]);
  const mine = states.filter((s) => s.id === id);
  assert.equal(mine.every((s) => !s.working || s.compacting), true);
  assert.equal(mine.every((s) => s.replied === null && s.ended === null), true);
});

test("a message during an idle compaction makes it a turn", async () => {
  const id = fresh();
  await post("/sessions", { id, cwd: home, compact: true });
  await until("it compacts", () => read().length === 1);
  await post(`/sessions/${id}/send`, { content: "hello" });
  await until("the message is told", () => states.some((s) => s.id === id && s.working && !s.compacting));
  await until("both read", () => read().length === 2);
  await until("the turn ends", () => states.filter((s) => s.id === id).at(-1)!.replied !== null);
  assert.deepEqual(read(), ["/compact", "hello"]);
});

test("only a long session quiet for over an hour compacts, whoever writes to it", () => {
  const now = 1_000_000, cold = { working: false, ended: now - AWAY - 1, tokens: OVER + 1 };
  assert.equal(compactsFirst("<rein-thread>moved</rein-thread>", cold, now), true);
  assert.equal(compactsFirst("carry on", cold, now), true);
  assert.equal(compactsFirst([{ type: "image" }], cold, now), true);
  assert.equal(compactsFirst("/compact", cold, now), false);
  assert.equal(compactsFirst([{ type: "text", text: "/model opus" }], cold, now), false);
  assert.equal(compactsFirst("carry on", { ...cold, working: true }, now), false);
  assert.equal(compactsFirst("carry on", { ...cold, ended: now - AWAY }, now), false);
  assert.equal(compactsFirst("carry on", { ...cold, ended: null }, now), false);
  assert.equal(compactsFirst("carry on", { ...cold, tokens: OVER }, now), false);
});
