import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test" });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), chats = await import("../src/chats.ts");
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const api = join(home, "projects", "api");
mkdirSync(api, { recursive: true });

async function codeChat(more: Partial<import("../src/chats.ts").Chat> = {}) {
  const chat = await chats.newChat();
  Object.assign(chat, { bare: true, cwd: api, folder: api, ...more });
  await chats.save(chat);
  return chat;
}

test("a link goes on the chat, leaves the chat that held it, and files no issue", async () => {
  const first = await codeChat(), second = await codeChat();
  await chats.attach(first.id, "github:acme:api:2001");
  await chats.attach(first.id, "jira:ACME-9");
  assert.deepEqual(chats.load(first.id).threads, ["github:acme:api:2001", "jira:ACME-9"]);
  const { chat, from } = await chats.attach(second.id, "jira:ACME-9");
  assert.deepEqual([chat.threads, from?.id, chats.load(first.id).threads], [["jira:ACME-9"], first.id, ["github:acme:api:2001"]]);
  assert.equal((await store.loadAll()).size, 0);
});

test("a chat that comes to Done or Dropped is told once", async () => {
  const told: string[] = [], chat = await codeChat();
  chats.onClose((c) => told.push(c.id));
  for (const state of ["done", "dropped", "running", "waiting", "dropped"]) await chats.setState(chat.id, state);
  assert.deepEqual(told, [chat.id, chat.id]);
});

test("a Jira ticket's link reads as its thread, under /browse/ and /jira/browse/", async () => {
  const threads = await import("../src/threads.ts");
  assert.equal(await threads.idOf("https://acme.atlassian.net/browse/ACME-463", false), "jira:ACME-463");
  assert.equal(await threads.idOf("https://acme.atlassian.net/jira/browse/ACME-463", false), "jira:ACME-463");
});

const later = () => new Promise((done) => setTimeout(done, 1100));

function writeTitle(session: string, aiTitle: string) {
  const dir = join(home, ".claude", "projects", "-x");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${session}.jsonl`), JSON.stringify({ type: "user", cwd: api, message: { content: "hi" } }) + "\n" + JSON.stringify({ type: "ai-title", aiTitle, sessionId: session }) + "\n");
}

test("Claude Code's title takes the place of the first line, and the user's own stays over it", async () => {
  const chat = await codeChat({ title: "let's do this" }), mine = await codeChat({ title: "first words", named: "My own title" });
  const agent = await codeChat({ bare: undefined, agent: "coach", title: "coach" });
  for (const c of [chat, mine, agent]) writeTitle(c.session, "Claude's pick");
  await later();
  for (const c of [chat, mine, agent]) await chats.retitle(c.session);
  assert.deepEqual([chat, mine, agent].map((c) => { const { title, named } = chats.load(c.id); return [title, named]; }),
    [["Claude's pick", undefined], ["Claude's pick", "My own title"], ["coach", undefined]]);
});
