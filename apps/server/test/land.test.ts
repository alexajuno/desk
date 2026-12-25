import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "", DESK_CONNECT: "0", XDG_RUNTIME_DIR: home, PORT: "8790" });
delete process.env.INVOCATION_ID;
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), inbox = await import("../src/inbox.ts"), store = await import("../src/issues.ts");
await db.open();
await chats.readIn();
await inbox.load();
const app = await (await import("../src/app.ts")).create();
await app.ready();
after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

async function running(title: string): Promise<string> {
  const i = store.blank(await store.newSlug(title), title);
  await store.save(Object.assign(i, { state: "running", folder: r.top }));
  return i.slug;
}
const headers = { host: "127.0.0.1:8790", origin: "http://127.0.0.1:8790" };
const patch = async (slug: string, payload: object) => {
  const res = await app.inject({ method: "PATCH", url: `/api/issues/${slug}`, headers, payload });
  return { status: res.statusCode, body: res.json() as Record<string, any> };
};
const approve = (slug: string, src = "") => app.inject({ method: "POST", url: `/issue/${slug}/approve`, headers, payload: { src } });
const standing = async (slug: string) => {
  const { state, waiting_on, landed, lands } = await store.load(slug);
  return { state, waiting_on, landed, lands };
};

test("Approve marks the issue done when its chat says nothing of it", async () => {
  const slug = await running("Whole");
  assert.equal((await patch(slug, { lands: { steps: ["echo abc on main"] } })).status, 200);
  await approve(slug);
  assert.deepEqual(await standing(slug), { state: "done", waiting_on: null, landed: "abc on main", lands: null });
});

test("Approve leaves the issue In progress when its chat says so, and the next Approve finishes it", async () => {
  const slug = await running("Two steps");
  assert.deepEqual((await patch(slug, { lands: { steps: ["echo one"], state: "running" } })).body.lands, { steps: ["echo one"], state: "running" });
  await approve(slug);
  assert.deepEqual(await standing(slug), { state: "running", waiting_on: null, landed: "one", lands: null });
  await patch(slug, { lands: { steps: ["echo two"] } });
  await approve(slug);
  assert.deepEqual(await standing(slug), { state: "done", waiting_on: null, landed: "two", lands: null });
});

test("Approve from the Inbox stays on an issue that goes on, and leaves a finished one", async () => {
  const slug = await running("From the Inbox");
  const to = async () => new URL((await approve(slug, "inbox")).headers.location!, "http://desk").searchParams;
  await patch(slug, { lands: { steps: ["true"], state: "running" } });
  const on = await to();
  assert.deepEqual([on.get("i"), on.get("msg"), on.get("note")], [slug, "Landed: From the Inbox", null]);
  await patch(slug, { lands: { steps: ["true"] } });
  const off = await to();
  assert.deepEqual([off.get("i"), off.get("msg"), off.get("note")], [null, null, "Landed: From the Inbox"]);
});

test("Approve leaves the issue Waiting on whom its chat names", async () => {
  const slug = await running("Then QA");
  await patch(slug, { lands: { steps: ["true"], landed: "staging", state: "waiting", waiting_on: "QA on #570" } });
  await approve(slug);
  assert.deepEqual(await standing(slug), { state: "waiting", waiting_on: "QA on #570", landed: "staging", lands: null });
});

test("a step that fails leaves the steps to approve again", async () => {
  const slug = await running("Fails");
  await patch(slug, { lands: { steps: ["false"], state: "running" } });
  await approve(slug);
  const now = await standing(slug);
  assert.deepEqual([now.state, JSON.parse(now.lands!)], ["running", { steps: ["false"], state: "running" }]);
});

test("a chat that landed a failed step itself takes the steps back with the issue's state", async () => {
  const slug = await running("Landed by hand");
  await patch(slug, { lands: { steps: ["false"], state: "running" } });
  await store.move(await store.load(slug), { state: "landing", landing: store.now() });
  await patch(slug, { state: "running" });
  assert.deepEqual([(await standing(slug)).state, (await standing(slug)).lands], ["running", null]);
});

test("lands refuses a state Approve cannot leave, a wait on no one's word, and an open issue with nothing to run", async () => {
  const slug = await running("Refused");
  for (const lands of [
    { steps: ["true"], state: "dropped" }, { steps: ["true"], state: "running", waiting_on: "QA" }, { steps: ["true"], state: "waiting" },
    { steps: ["true"], waiting_on: "QA" }, { steps: [], state: "running" }, { steps: [], state: "waiting", waiting_on: "QA" },
  ]) assert.equal((await patch(slug, { lands })).status, 422, JSON.stringify(lands));
  assert.deepEqual([(await standing(slug)).state, (await standing(slug)).lands], ["running", null]);
});
