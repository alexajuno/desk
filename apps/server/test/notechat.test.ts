import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root, api = join(home, "projects", "api");
mkdirSync(api, { recursive: true });
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8994", PATH: join(home, "bin") });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts"), live = await import("../src/live.ts");
let host: Awaited<ReturnType<typeof fakeHost>>;
let app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;

before(async () => {
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8994");
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
after(async () => {
  await app.close();
  host.close();
  await db.close();
  r.drop();
});

async function park(title: string, more: Partial<import("../src/issues.ts").Issue> = {}) {
  const i = store.blank(await store.newSlug(title), title);
  Object.assign(i, { state: "backlog", ...more });
  await store.save(i);
  return i;
}
const open = async (note: string) => (await app.inject({ method: "POST", url: "/sessions/new", payload: { note } })).json() as { id: string; words?: string };

test("a parked issue opens as a chat in its folder, with its words to send, and stays parked", async () => {
  const i = await park("Raise the limit", { body: "It is 10 now.\n", folder: "~/projects/api" });
  const { id, words } = await open(i.slug);
  assert.equal(words, "Raise the limit\n\nIt is 10 now.");
  assert.equal(chats.agentChatOf(id)!.cwd, api);
  assert.equal((await store.load(i.slug)).state, "backlog");
  assert.equal(chats.sessionOfIssue(i.slug), null);
});

test("it opens as the same chat until something is said in it", async () => {
  const i = await park("Open me twice");
  assert.equal((await open(i.slug)).id, (await open(i.slug)).id);
});

test("the first message starts the parked issue rather than filing another", async () => {
  const i = await park("Start me", { folder: "~/projects/api" }), before = (await store.loadAll()).size;
  const { id } = await open(i.slug);
  await live.send(id, { text: "Start me, but smaller" });
  const now = await store.load(i.slug);
  assert.deepEqual([now.state, now.title, now.folder], ["running", "Start me", "~/projects/api"]);
  assert.equal(chats.sessionOfIssue(i.slug), id);
  assert.equal((await store.loadAll()).size, before);
  assert.equal(host.started.at(-1)!.message, "Start me, but smaller");
  assert.equal((await open(i.slug)).words, undefined);
});

test("a chat opened on an issue that got another chat meanwhile files its own", async () => {
  const i = await park("Taken"), { id } = await open(i.slug);
  await chats.onIssue(i, "go");
  await live.send(id, { text: "Something else" });
  assert.notEqual(chats.issueOfSession(id), i.slug);
  assert.ok(chats.issueOfSession(id));
});

test("a new title moves the chat waiting on it", async () => {
  const i = await park("Old name"), { id } = await open(i.slug);
  i.title = "New name";
  await store.save(i);
  await live.send(id, { text: "Go" });
  assert.equal(chats.issueOfSession(id), i.slug);
});
