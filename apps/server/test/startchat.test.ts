import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8992", PATH: join(home, "bin") });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts");
let host: Awaited<ReturnType<typeof fakeHost>>, app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;
const work = join(home, "work");

before(async () => {
  mkdirSync(join(home, ".claude", "agents"), { recursive: true });
  writeFileSync(join(home, ".claude", "agents", "coach.md"), "---\nname: coach\ndescription: Coaches.\nmodel: opus\n---\nhi\n");
  mkdirSync(join(work, ".claude", "agents"), { recursive: true });
  writeFileSync(join(work, ".claude", "agents", "local.md"), "---\nname: local\ndescription: Here only.\n---\nhi\n");
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8992");
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
after(async () => {
  await app.close();
  host.close();
  await db.close();
  r.drop();
});

const start = (payload: object) => app.inject({ method: "POST", url: "/api/chats", payload });
const started = () => host.started.at(-1) as unknown as { id: string; message: string; cwd: string; agent?: string; model?: string };

test("a chat starts on the message, in the folder, on the model, and files no issue", async () => {
  const res = await start({ message: "Look at the build.\nIt failed.", folder: work, model: "haiku", from: "a timer", title: "Build check" });
  assert.equal(res.statusCode, 200, res.body);
  const { session } = res.json(), chat = chats.chatOfSession(session)!;
  assert.deepEqual([started().id, started().message, started().cwd, started().model], [session, '<rein-push from="a timer">\nLook at the build.\nIt failed.\n</rein-push>', work, "haiku"]);
  assert.deepEqual([chat.named, chat.title, chat.from, chat.state, chat.issue], ["Build check", "Build check", "a timer", "running", undefined]);
  assert.equal((await store.loadAll()).size, 0);
});

test("with no title or folder, it runs at home and takes the message's first line", async () => {
  const { session } = (await start({ message: "Tidy the notes\nnow" })).json();
  const chat = chats.chatOfSession(session)!;
  assert.deepEqual([chat.title, started().cwd, started().message.split("\n")[0]], ["Tidy the notes", home, '<rein-push from="a script">']);
});

test("it takes the project most chats of its folder have, and at home none", async () => {
  for (const [project, cwd] of [["acme", work], ["acme", work], ["other", work], ["acme", home]]) await chats.save({ ...(await chats.newChat()), cwd, labels: { project } });
  const projects = [];
  for (const folder of [work, home]) projects.push(chats.chatOfSession((await start({ message: "x", folder })).json().session)!.labels);
  assert.deepEqual(projects, [{ project: "acme" }, undefined]);
});

test("an agent's chat runs as the agent, a folder's own included, and is in progress only once the user writes", async () => {
  const { session } = (await start({ message: "plan my week", agent: "coach" })).json();
  assert.deepEqual([started().agent, started().model, chats.chatOfSession(session)!.state], ["coach", "opus", "done"]);
  await start({ message: "go", agent: "local", folder: work, model: "haiku" });
  assert.deepEqual([started().agent, started().model, started().cwd], ["local", "haiku", work]);
});

test("the page sets a chat's status and its labels, and no other value", async () => {
  const { session } = (await start({ message: "x" })).json();
  const set = async (field: string, value: unknown) =>
    (await app.inject({ method: "POST", url: `/api/live/${session}/set`, headers: { host: "127.0.0.1", origin: "http://127.0.0.1" }, payload: { field, value } })).statusCode;
  assert.deepEqual([await set("state", "dropped"), await set("label", "project:rein"), await set("label", "kind:bug"), await set("label", "kind:")], [200, 200, 200, 200]);
  const { state, labels } = chats.chatOfSession(session)!;
  assert.deepEqual([state, labels], ["dropped", { project: "rein" }]);
  assert.deepEqual([await set("state", "landing"), await set("title", "x"), await set("label", "nonsense")], [422, 422, 422]);
  assert.equal((await app.inject({ method: "POST", url: `/api/live/${session}/set`, payload: { field: "state", value: "done" } })).statusCode, 403);
});

test("check only says whether it could start", async () => {
  const before = host.started.length;
  assert.equal((await start({ check: true, agent: "coach", folder: work })).statusCode, 200);
  assert.equal((await start({ check: true })).statusCode, 200);
  for (const [payload, why] of [[{ check: true, agent: "nobody" }, "No agent nobody."], [{ check: true, agent: "local" }, "No agent local."], [{ check: true, folder: join(home, "nowhere") }, `No folder ${join(home, "nowhere")}.`]] as const) {
    const res = await start(payload);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().detail, why);
  }
  assert.equal(host.started.length, before);
});

test("a chat with no message, a model that is no name, or a form is refused", async () => {
  assert.equal((await start({ message: " " })).statusCode, 422);
  assert.equal((await start({ message: "x", model: "a b" })).statusCode, 422);
  assert.equal((await app.inject({ method: "POST", url: "/api/chats", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "message=x" })).statusCode, 415);
});

test("a host that will not start it is said so", async () => {
  host.failing = true;
  const res = await start({ message: "x" });
  host.failing = false;
  assert.equal(res.statusCode, 502);
});
