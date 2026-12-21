import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), store = await import("../src/issues.ts");
const inbox = await import("../src/inbox.ts"), links = await import("../src/issuelinks.ts"), pages = await import("../src/pages.ts");
const agents = await import("../src/agents.ts"), { Refused } = await import("../src/threads.ts");
await db.open();
await chats.readIn();
await inbox.load();
after(async () => {
  await db.close();
  r.drop();
});

const PULL = "https://github.com/acme/api/pull/7", PULL_ID = "github:acme:api:7", SITE = "https://sentry.example.com/issues/1";

async function issue(title: string, more: object = {}) {
  const i = store.blank(await store.newSlug(title), title);
  Object.assign(i, more);
  await store.save(i);
  return i.slug;
}
async function chatOn(slug: string | null, threads: string[] = []) {
  const chat = await chats.newChat();
  Object.assign(chat, { ...(slug && { issue: slug }), threads });
  await chats.save(chat);
  return chat;
}
const linksOf = async (slug: string) => (await store.load(slug)).links;
const threadsOf = (id: string) => chats.found(id)!.threads ?? [];

test("a link is read as a ticket, a pull request or an address, and anything else is refused", async () => {
  assert.equal(await links.read(" abc-12 "), "jira:ABC-12");
  assert.equal(await links.read(PULL), PULL_ID);
  assert.equal(await links.read(SITE), SITE);
  for (const bad of ["", "two words", "javascript:alert(1)", "file:///etc/passwd", "https://"]) await assert.rejects(links.read(bad), Refused, bad);
});

test("an issue with no chat keeps its links, lists them and gives them up", async () => {
  const slug = await issue("Keeps its links");
  for (const link of [SITE, PULL, "ABC-12", PULL]) await links.add(slug, link);
  assert.deepEqual(await linksOf(slug), [SITE, PULL_ID, "jira:ABC-12"]);
  const { threads } = await pages.issueThreads(slug);
  assert.deepEqual(threads.map((t) => [t.group, t.name, t.chat]), [["issue", "ABC-12", null], ["pr", "acme/api#7", null], ["link", "sentry.example.com/issues/1", null]]);
  assert.match(agents.issueText(await store.load(slug)), /- https:\/\/sentry\.example\.com\/issues\/1\n- https:\/\/github\.com\/acme\/api\/pull\/7/);
  for (const link of [SITE, PULL_ID, "jira:ABC-12"]) await links.remove(slug, link);
  assert.equal(await linksOf(slug), null);
  await assert.rejects(links.remove(slug, SITE), links.NoLink);
});

test("an issue with a chat gives the chat its tickets and pull requests, and keeps an address", async () => {
  const slug = await issue("Has a chat"), chat = await chatOn(slug), other = await chatOn(null, [PULL_ID]);
  assert.equal((await links.add(slug, PULL)).from?.id, other.id);
  await links.add(slug, SITE);
  assert.deepEqual(threadsOf(chat.id), [PULL_ID]);
  assert.deepEqual(threadsOf(other.id), []);
  assert.deepEqual(await linksOf(slug), [SITE]);
  await links.remove(slug, PULL_ID);
  assert.deepEqual(threadsOf(chat.id), []);
});

test("a thread added to a closed issue wakes nothing", async () => {
  const slug = await issue("Closed", { state: "done" }), chat = await chatOn(slug);
  await links.add(slug, "ABC-20");
  assert.deepEqual(chats.found(chat.id)!.unsubscribed, ["jira:ABC-20"]);
});

test("a chat taking the issue takes its threads, but none another issue's chat follows", async () => {
  const slug = await issue("Handed over"), elsewhere = await chatOn(await issue("Elsewhere"), ["jira:ABC-31"]);
  for (const link of ["ABC-30", "ABC-31", SITE]) await links.add(slug, link);
  const chat = await chatOn(null);
  await chats.bind(chat, await store.load(slug));
  assert.deepEqual(threadsOf(chat.id), ["jira:ABC-30"]);
  assert.deepEqual(threadsOf(elsewhere.id), ["jira:ABC-31"]);
  assert.deepEqual(await linksOf(slug), ["jira:ABC-31", SITE]);
});
