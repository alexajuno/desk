import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8999" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const held = await import("../src/held.ts");

const LIMIT = { kind: "limit", window: "five_hour", resets: 1 };
interface Fake { working: boolean; status: object | null; tasks: object[]; broken?: boolean; compacting?: boolean }
const sessions = new Map<string, Fake>();
let sent: { id: string; content: string; priority?: string }[] = [], stopped: string[] = [];

const server = createServer((req, res) => {
  let text = "";
  req.on("data", (c) => (text += c)).on("end", () => {
    const [, , id, act] = req.url!.split("/");
    const answer = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/version") return answer({ version: "aaaaaaaaaaaa" });
    if (req.url === "/sessions") return answer([...sessions].map(([i, s]) => ({ id: i, cwd: home, working: s.working, since: 0, tasks: s.tasks.length, watchers: 0 })));
    if (sessions.get(id)?.broken) return answer({ message: "broken" }, 500);
    if (act === "send") sent.push({ id, ...JSON.parse(text) });
    if (act === "interrupt") stopped.push(id);
    answer({});
  });
});
const events = new WebSocketServer({ server });
events.on("connection", (ws, req) => {
  const s = sessions.get(req.url!.split("/")[2])!;
  ws.send(JSON.stringify({ type: "hello", working: s.working, since: 0, partial: [], tasks: s.tasks, status: s.status }));
});

const host = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
const session = async (s: Partial<Fake>) => {
  const id = crypto.randomUUID(), fake: Fake = { working: true, status: null, tasks: [], ...s };
  sessions.set(id, fake);
  host.emit("message", JSON.stringify({ type: "session", id, open: true, working: fake.working, prompted: 1, replied: null, ended: null, tasks: fake.tasks.length, compacting: fake.compacting }));
  await sleep(30);
  return id;
};

before(async () => {
  await db.open();
  await chats.readIn();
  await new Promise<void>((done) => server.listen(join(home, "rein-host-8999-aaaaaaaaaaaa.sock"), done));
  turns.connect(host as unknown as WebSocket);
  host.emit("message", JSON.stringify({ type: "hello", version: "aaaaaaaaaaaa", sessions: [] }));
  await sleep(50);
});
beforeEach(() => {
  sessions.clear();
  sent = [];
  stopped = [];
});
after(async () => {
  events.close();
  server.close();
  server.closeAllConnections();
  await db.close();
  r.drop();
});

test("only the chats a limit holds are woken, at once", async () => {
  const waits = await session({ status: LIMIT });
  await session({});
  await session({ status: { kind: "retry", error: "overloaded", attempt: 1, of: 10, until: 0 } });
  await session({ working: false });
  assert.deepEqual(await held.wake(), [waits]);
  assert.deepEqual(sent.map((m) => [m.id, m.priority]), [[waits, "now"]]);
  assert.match(sent[0].content, /^<rein-push from="account switch">\n/);
  assert.doesNotMatch(sent[0].content, /subagent/i);
  assert.deepEqual(stopped, []);
});

const uses = (id: string) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: {} }] } });
const result = (id: string) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "" }] } });
const prompt = { type: "user", message: { content: "Read the logs" } };
function subagent(session: string, id: string, entries: object[]) {
  const dir = join(home, ".claude", "projects", "work");
  mkdirSync(join(dir, session, "subagents"), { recursive: true });
  writeFileSync(join(dir, `${session}.jsonl`), "");
  writeFileSync(join(dir, session, "subagents", `agent-${id}.jsonl`), entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
}
const agent = (id: string, description: string) => ({ id, kind: "local_agent", description, background: true, since: 0 });

test("the note names the subagents that wait on the limit too, and not one at work", async () => {
  const id = await session({ working: false, status: LIMIT, tasks: [agent("a1", "Read the logs"), agent("a2", "Build it"), agent("a3", "Just asked"),
    { id: "b1", kind: "local_bash", description: "Run the server", background: true, since: 0 }] });
  subagent(id, "a1", [prompt, uses("t1"), result("t1"), { type: "api-request" }]);
  subagent(id, "a2", [prompt, uses("t1"), uses("t2"), result("t2")]);
  subagent(id, "a3", [prompt]);
  assert.deepEqual(await held.wake(), [id]);
  assert.match(sent[0].content, /a1 \(Read the logs\), a3 \(Just asked\)/);
  assert.doesNotMatch(sent[0].content, /a2|b1/);
});

test("a compaction no message waits on is stopped, with no turn of its own", async () => {
  const id = await session({ status: LIMIT, compacting: true });
  assert.deepEqual(await held.wake(), [id]);
  assert.deepEqual(stopped, [id]);
  assert.deepEqual(sent, []);
});

test("one chat that cannot be woken leaves the others to it", async () => {
  await session({ status: LIMIT, broken: true });
  const id = await session({ status: LIMIT });
  assert.deepEqual(await held.wake(), [id]);
});

test("a chat refused just after the switch is woken by the second look, and none twice", async () => {
  const first = await session({ status: LIMIT }), late = await session({});
  await held.wake(150);
  sessions.get(late)!.status = LIMIT;
  await sleep(400);
  assert.deepEqual(sent.map((m) => m.id), [first, late]);
});
