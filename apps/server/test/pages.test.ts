import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Row } from "../src/inbox.ts";
import type { InboxItem } from "../src/inboxitems.ts";
import { TestRepo } from "./repo.ts";

const NOW = Date.now() / 1000;
const answer = (said: string | null) => ({ path: "answer", body: { id: 4, said } });
const TONIGHT: InboxItem = {
  id: "tonight-4", title: "Water it tonight", says: "No rain until Friday.", at: NOW - 60, ends: NOW + 1800, settled: false,
  actions: [
    { title: "Open the tap", ...answer("accept"), done: { title: "Watering until 7:00", body: "It closes by itself." } },
    { title: "Leave it", ...answer("refuse") },
  ],
};

const r = new TestRepo(), data = join(r.root, "data");
mkdirSync(data, { recursive: true });
Object.assign(process.env, { HOME: r.root, DESK_DATA: data, DESK_ENV: "test" });
const db = await import("../src/db.ts"), extensions = await import("../src/extensions.ts");
const chats = await import("../src/chats.ts"), inbox = await import("../src/inbox.ts"), inboxItems = await import("../src/inboxitems.ts"), pages = await import("../src/pages.ts"), push = await import("../src/push.ts");
await db.open();
await chats.readIn();
await inbox.load();
for (const name of ["drawio", "pool", "seat"]) await db.write((tx) => tx.query("insert into extensions_off (name) values ($1)", [name]));
await extensions.start();

const { window } = extensions.api("tickets");
const provider = { answer: async ({ method, path, query, body }: { method: string; path: string; query: string; body?: unknown }) => ({ status: 200, body: { method, path, query, body } }) };
let page = window.registerPageProvider("garden", provider);

after(async () => {
  page.dispose();
  await db.close();
  r.drop();
});

async function row(): Promise<Row | undefined> {
  await pages.notifications(new Map());
  return inbox.shown().find((n) => n.why === "decision");
}

test("an optional extension runs only once it is installed, and is there again as desk starts", async () => {
  assert.deepEqual([extensions.one("tickets").optional, extensions.one("tickets").on, extensions.one("pool").optional], [true, false, false]);
  const kept = async () => (await db.sql().query<{ name: string }>("select name from extensions_installed")).rows.map((r) => r.name);
  await extensions.turn("tickets", true);
  assert.equal(extensions.one("tickets").on, true);
  assert.deepEqual(await kept(), ["tickets"]);
  await extensions.turn("tickets", false);
  assert.deepEqual(await kept(), []);
  page = window.registerPageProvider("garden", provider);
});

test("what the app asks an extension's page reaches its provider while the page is there", async () => {
  const asked = { method: "POST", path: "answer", query: "at=2026-12-22", body: { id: 4 } };
  assert.deepEqual(extensions.drawn().pages.map((p) => p.id), ["garden"]);
  assert.deepEqual(await extensions.askPage("garden", asked), { status: 200, body: asked });
  assert.throws(() => window.registerPageProvider("garden", provider), /already has a provider/);
  page.dispose();
  assert.deepEqual(extensions.drawn().pages, []);
  assert.throws(() => extensions.askPage("garden", asked), /No running extension has the page garden/);
  page = window.registerPageProvider("garden", provider);
});

test("an item waits unread in the Inbox with an answer on each button, and is read once settled", async () => {
  assert.equal(await row(), undefined);
  await window.setInboxItem("garden", TONIGHT);
  const waiting = (await row())!;
  assert.deepEqual([waiting.slug, waiting.title, waiting.says, waiting.read, waiting.waits], ["garden", TONIGHT.title, TONIGHT.says, null, true]);
  const { url, tag, actions } = JSON.parse(push.message(waiting, waiting.says));
  assert.deepEqual([url, tag], ["/inbox?i=garden", "garden"]);
  assert.deepEqual(actions, [
    { action: "0", title: "Open the tap", url: "/api/pages/garden/answer", body: { id: 4, said: "accept" }, done: { title: "Watering until 7:00", body: "It closes by itself." } },
    { action: "1", title: "Leave it", url: "/api/pages/garden/answer", body: { id: 4, said: "refuse" } },
  ]);
  assert.ok(Math.abs(push.ttl(waiting) - 1800) <= 5);

  await window.setInboxItem("garden", { ...TONIGHT, title: "Watering until 7:00", settled: true });
  const settled = (await row())!;
  assert.deepEqual([settled.title, settled.waits, settled.at], ["Watering until 7:00", false, TONIGHT.at]);
  assert.ok(settled.read);
});

test("while an extension keeps desk quiet nothing reaches the phone", async () => {
  const rows = [{ why: "chat replied" }, { why: "waiting for you" }] as Row[];
  await window.quietUntil(NOW + 3600);
  assert.deepEqual(await push.passing(rows), []);
  await window.quietUntil(null);
  assert.deepEqual(await push.passing(rows), rows);
});

test("an item that comes back hours later waits in the Inbox and stays off the phone", async () => {
  const rows = [{ why: "decision", at: NOW - 60 }, { why: "decision", at: NOW - 8 * 3600 }, { why: "chat replied", at: NOW - 8 * 3600 }] as Row[];
  assert.deepEqual(await push.passing(rows), [rows[0], rows[2]]);
});

test("a restart keeps the item that waits, so it is not new again, until its extension takes it back", async () => {
  const kept = inboxItems.all();
  assert.equal(kept.length, 1);
  await inboxItems.load();
  assert.deepEqual(inboxItems.all(), kept);
  await window.setInboxItem("garden", null);
  assert.deepEqual(inboxItems.all(), []);
  assert.equal(await row(), undefined);
});
