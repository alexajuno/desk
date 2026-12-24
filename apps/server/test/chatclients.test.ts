import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSocket } from "node:net";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const port = await new Promise<number>((done) => {
  const s = createSocket().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => done(port));
  });
});
const r = new TestRepo(), home = r.root, url = `http://127.0.0.1:${port}`, program = "http://127.0.0.1:9000";
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: String(port) });
mkdirSync(join(home, ".claude", "agents"), { recursive: true });
for (const name of ["accountant", "cook"]) writeFileSync(join(home, ".claude", "agents", `${name}.md`), `---\nname: ${name}\ndescription: Does it.\n---\nDo it.\n`);
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), hosted = await import("../src/hosted.ts");
const chatclients = await import("../src/chatclients.ts");

const version = hosted.version(), held = new Set<string>();
let started: { id: string; agent?: string; message?: string }[] = [], sent: { id: string; content: string }[] = [], stopped: string[] = [];
const host = createServer((req, res) => {
  let text = "";
  req.on("data", (c) => (text += c)).on("end", () => {
    const [, , id, act] = req.url!.split("/"), body = text ? JSON.parse(text) : {};
    const row = (id: string) => ({ id, cwd: home, working: false, since: 0, tasks: 0, watchers: 0 });
    const answer = (body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/version") return answer({ version });
    if (req.url === "/sessions" && req.method === "GET") return answer([...held].map(row));
    if (req.url === "/sessions") {
      held.add(body.id);
      started.push(body);
      return answer(row(body.id));
    }
    if (act === "send") sent.push({ id, content: body.content });
    if (act === "interrupt") stopped.push(id);
    answer(row(id));
  });
});
await new Promise<void>((done) => host.listen(join(home, `desk-host-${port}-${version}.sock`), done));
await db.open();
await chats.readIn();
const app = await (await import("../src/app.ts")).create();
await app.listen({ port, host: "127.0.0.1" });
const drop = chatclients.register("accountant", `${program}/`);
beforeEach(() => {
  started = [];
  sent = [];
  stopped = [];
});
after(async () => {
  drop();
  await app.close();
  host.close();
  host.closeAllConnections();
  await db.close();
  r.drop();
});

const post = (path: string, body: object, origin: string | null = program) =>
  fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
const say = async (agent: string, body: object, origin?: string | null) => {
  const res = await post(`/api/agents/${agent}/chat`, body, origin);
  return { status: res.status, session: res.ok ? ((await res.json()) as { session: string }).session : null };
};
const opens = (session: string, origin: string) => new Promise<number | string>((done) => {
  const ws = new WebSocket(`${url.replace("http", "ws")}/api/live/${session}`, { origin });
  ws.on("message", (data) => {
    done(JSON.parse(data.toString()).type);
    ws.close();
  });
  ws.on("unexpected-response", (_req, res) => done(res.statusCode ?? 0));
  ws.on("error", () => {});
});

test("a program's first words start a chat with its agent, and the next ones go on in it", async () => {
  const { session } = await say("accountant", { text: "hello" });
  assert.deepEqual(started.map(({ id, agent, message }) => ({ id, agent, message })), [{ id: session, agent: "accountant", message: "hello" }]);
  assert.equal((await say("accountant", { text: "and now?", session })).session, session);
  assert.deepEqual(sent, [{ id: session, content: "and now?" }]);
});

test("a chat the user deleted, or one that is not its agent's, is not gone on with", async () => {
  const { session } = await say("accountant", { text: "hello" });
  await chats.remove(session!, true);
  const next = (await say("accountant", { text: "still there?", session })).session;
  assert.notEqual(next, session);
  const other = await chats.agentChat({ name: "cook", description: "" }, "soup");
  assert.notEqual((await say("accountant", { text: "hello", session: other.session })).session, other.session);
  assert.deepEqual(sent, []);
});

test("it reads and stops only its own agent's chats, and no one else does", async () => {
  const { session } = await say("accountant", { text: "hello" }), other = await chats.agentChat({ name: "cook", description: "" }, "soup");
  assert.equal(await opens(session!, program), "hello");
  assert.equal(await opens(session!, "http://127.0.0.1:9001"), 403);
  assert.equal(await opens(other.session, program), 403);
  assert.equal((await post(`/api/live/${session}/interrupt`, {})).status, 200);
  assert.equal((await post(`/api/live/${other.session}/interrupt`, {})).status, 403);
  assert.equal((await post(`/api/live/${session}/interrupt`, {}, "http://127.0.0.1:9001")).status, 403);
  assert.deepEqual(stopped, [session]);
  assert.equal((await post(`/api/live/${session}/send`, { text: "x" })).status, 403);
});

test("no other origin, and no other agent, gets a chat", async () => {
  assert.equal((await say("accountant", { text: "hello" }, null)).status, 403);
  assert.equal((await say("accountant", { text: "hello" }, "http://127.0.0.1:9001")).status, 403);
  assert.equal((await say("cook", { text: "hello" })).status, 403);
  assert.equal((await say("accountant", { text: " " })).status, 422);
  assert.throws(() => chatclients.register("accountant", "http://127.0.0.1:9002"));
  assert.deepEqual(started, []);
});
