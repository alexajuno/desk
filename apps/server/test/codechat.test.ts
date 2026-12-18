import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts"), activity = await import("../src/activity.ts");
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const api = join(home, "projects", "api");
mkdirSync(api, { recursive: true });

async function issueIn(title: string, folder: string, project: string) {
  const i = store.blank(await store.newSlug(title), title);
  Object.assign(i, { folder, labels: { project } });
  await store.save(i);
  return i;
}
await issueIn("One", "~/projects/api", "acme");
await issueIn("Two", join(home, "projects", "api"), "acme");
await issueIn("Three", "~/projects/api", "other");

async function codeChat(named: string, more: Partial<import("../src/chats.ts").Chat> = {}) {
  const chat = await chats.newChat();
  Object.assign(chat, { bare: true, cwd: api, folder: api, named, ...more });
  await chats.save(chat);
  return chat;
}

test("a Code chat's first link files its issue, In progress in its folder, with its folder's project", async () => {
  const chat = await codeChat("Upgrade the API");
  const { chat: now, filed } = await activity.as("claude", () => chats.follow(chat.id, "github:qikify:genai-api:1030"));
  assert.ok(filed);
  assert.equal(filed.title, "Upgrade the API");
  assert.equal(filed.state, "running");
  assert.equal(filed.folder, "~/projects/api");
  assert.deepEqual(filed.labels, { project: "acme" });
  assert.equal(now.issue, filed.slug);
  assert.equal(now.cwd, api);
  const kept = await store.load(filed.slug);
  assert.equal(kept.state, "running");
  assert.deepEqual([...new Set((await activity.eventsOf(kept.num!)).map((e) => e.who))], ["desk"]);
  assert.equal(chats.issueOfSession(chat.session), filed.slug);
  assert.match(chats.filedNote(kept, "github:qikify:genai-api:1030"), new RegExp(`^desk filed DESK-${kept.num}, “Upgrade the API”, as this chat’s issue when it followed github:qikify:genai-api:1030: http://127.0.0.1:\\d+/issue/DESK-${kept.num}$`));
});

test("its next link files no second issue", async () => {
  const chat = await codeChat("Two links");
  const first = await chats.follow(chat.id, "github:qikify:genai-api:2001");
  const second = await chats.follow(chat.id, "jira:IGH-9");
  assert.ok(first.filed);
  assert.equal(second.filed, null);
  assert.equal(second.chat.issue, first.filed.slug);
  assert.deepEqual(second.chat.threads, ["github:qikify:genai-api:2001", "jira:IGH-9"]);
});

test("an agent's chat, a chat on an issue and a deleted chat file none", async () => {
  const agent = await codeChat("Secretary", { bare: undefined, agent: "secretary" });
  assert.equal((await chats.follow(agent.id, "github:qikify:genai-api:3001")).filed, null);
  const on = await issueIn("Already filed", "~/projects/api", "acme");
  const bound = await codeChat("Bound", { issue: on.slug });
  assert.equal((await chats.follow(bound.id, "github:qikify:genai-api:3002")).filed, null);
  const gone = await codeChat("Gone", { deleted: new Date().toISOString() });
  assert.equal((await chats.follow(gone.id, "github:qikify:genai-api:3003")).filed, null);
});

test("a folder no issue has gives no project, and an untitled chat its first words' line", async () => {
  const elsewhere = join(home, "projects", "new");
  mkdirSync(elsewhere, { recursive: true });
  const chat = await codeChat("", { cwd: elsewhere, folder: elsewhere, named: undefined, title: "Fix the thing\nwith more lines" });
  const { filed } = await chats.follow(chat.id, "github:qikify:genai-api:4001");
  assert.ok(filed);
  assert.equal(filed.title, "Fix the thing");
  assert.equal(filed.labels, null);
  assert.equal(filed.folder, "~/projects/new");
});
