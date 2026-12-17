import assert from "node:assert/strict";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), todos = await import("../src/todos.ts"), inbox = await import("../src/inbox.ts");
const { shortDate } = await import("../src/when.ts"), { HttpError } = await import("../src/httperror.ts"), push = await import("../src/push.ts"), pages = await import("../src/pages.ts");
await db.open();
await inbox.load();
await (await import("../src/chats.ts")).readIn();

const app = Fastify();
app.setErrorHandler((error: Error, _req, reply) => {
  if (error instanceof HttpError) return reply.code(error.status).send({ detail: error.detail });
  throw error;
});
todos.routes(app);
await app.ready();

after(async () => {
  await app.close();
  await db.close();
  r.drop();
});

beforeEach(async () => {
  await db.write((tx) => tx.query("delete from todos"));
  await inbox.take([]);
});

const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) => {
  const res = await app.inject({ method, url, payload: payload as object | undefined });
  return { status: res.statusCode, body: res.json() as any };
};
const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date, time = true) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${time ? `T${pad(d.getHours())}:${pad(d.getMinutes())}` : ""}`;
const ago = (minutes: number) => local(new Date(Date.now() - minutes * 60_000));
const rows = async () => (await pages.notifications(new Map())).filter((x) => x.id.startsWith("todo:"));

test("a todo is added with its fields and listed", async () => {
  const made = await call("POST", "/api/todos", { title: "Call the bank", why: "the card expires", due: "2099-01-05T20:00", from: "secretary" });
  assert.equal(made.status, 201);
  assert.deepEqual({ ...made.body, id: 0, made: 0 }, { id: 0, title: "Call the bank", why: "the card expires", due: "2099-01-05T20:00", place: null,
    came: null, made: 0, done: null, by: "secretary" });
  const listed = await call("GET", "/api/todos");
  assert.deepEqual(listed.body.map((t: { title: string }) => t.title), ["Call the bank"]);
});

test("a todo the user added has no by", async () => {
  const made = await call("POST", "/api/todos", { title: "Water the plants" });
  assert.equal(made.body.by, null);
});

test("the list is by moment, with those that have none last, and state picks done ones", async () => {
  await call("POST", "/api/todos", { title: "none" });
  await call("POST", "/api/todos", { title: "late", due: "2099-03-01" });
  await call("POST", "/api/todos", { title: "soon", due: "2099-01-01T08:00" });
  const finished = (await call("POST", "/api/todos", { title: "finished", due: "2099-02-01" })).body;
  await call("PATCH", `/api/todos/${finished.id}`, { done: true });
  const titles = async (q = "") => (await call("GET", `/api/todos${q}`)).body.map((t: { title: string }) => t.title);
  assert.deepEqual(await titles(), ["soon", "late", "none"]);
  assert.deepEqual(await titles("?state=done"), ["finished"]);
  assert.deepEqual((await titles("?state=all")).sort(), ["finished", "late", "none", "soon"]);
});

test("a bad request is a 422 saying what to fix", async () => {
  const bad = async (payload: unknown, words: RegExp) => {
    const res = await call("POST", "/api/todos", payload);
    assert.equal(res.status, 422);
    assert.match(res.body.detail, words);
  };
  await bad({ title: "  " }, /title/);
  await bad({}, /title/);
  await bad({ title: "x", due: "tomorrow" }, /due/);
  await bad({ title: "x", due: "2099-13-01" }, /due/);
  await bad({ title: "x", due: "2099-01-01T25:00" }, /due/);
  await bad({ title: "x", place: "work" }, /place.*home/);
  await bad({ title: "x", due: "2099-01-01", place: "home" }, /due.*place|place.*due/);
  assert.equal((await call("GET", "/api/todos?state=all")).body.length, 0);
});

test("a patch checks the same and an unknown todo is a 404", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "x" })).body;
  assert.equal((await call("PATCH", `/api/todos/${id}`, { title: "" })).status, 422);
  assert.equal((await call("PATCH", `/api/todos/${id}`, { due: "soon" })).status, 422);
  assert.equal((await call("PATCH", `/api/todos/${id}`, { place: "moon" })).status, 422);
  assert.equal((await call("PATCH", `/api/todos/${id}`, { due: "2099-01-01", place: "home" })).status, 422);
  assert.equal((await call("PATCH", `/api/todos/${id}`, { done: "yes" })).status, 422);
  assert.equal((await call("PATCH", "/api/todos/9999", { title: "y" })).status, 404);
  assert.equal((await call("DELETE", "/api/todos/9999")).status, 404);
});

test("setting a due clears the place and setting a place clears the due", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "x", place: "home" })).body;
  await call("POST", "/api/arrived", { place: "home" });
  let t = (await call("PATCH", `/api/todos/${id}`, { due: "2099-01-01" })).body;
  assert.deepEqual([t.due, t.place, t.came], ["2099-01-01", null, null]);
  t = (await call("PATCH", `/api/todos/${id}`, { place: "home" })).body;
  assert.deepEqual([t.due, t.place, t.came], [null, "home", null]);
  t = (await call("PATCH", `/api/todos/${id}`, { place: null, why: "because" })).body;
  assert.deepEqual([t.place, t.why], [null, "because"]);
});

test("delete removes the todo", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "x" })).body;
  assert.equal((await call("DELETE", `/api/todos/${id}`)).status, 200);
  assert.equal((await call("GET", "/api/todos?state=all")).body.length, 0);
});

test("a due with a time is that time", () => {
  const at = todos.moment({ due: "2099-01-05T20:30", place: null, came: null });
  assert.equal(at, new Date(2099, 0, 5, 20, 30).getTime() / 1000);
});

test("a due day is 09:00 that day", () => {
  assert.equal(todos.moment({ due: "2099-01-05", place: null, came: null }), new Date(2099, 0, 5, 9).getTime() / 1000);
});

test("a place has a moment only once reached, and no due and no place has none", () => {
  assert.equal(todos.moment({ due: null, place: "home", came: null }), null);
  assert.equal(todos.moment({ due: null, place: "home", came: 123 }), 123);
  assert.equal(todos.moment({ due: null, place: null, came: null }), null);
});

test("a todo due in the future has no row, one due a minute ago has an unread row", async () => {
  await call("POST", "/api/todos", { title: "later", due: "2099-01-05T20:00" });
  assert.deepEqual(await rows(), []);
  const { id } = (await call("POST", "/api/todos", { title: "Call the bank", why: "the card expires", due: ago(1) })).body;
  const [row] = await rows();
  assert.equal(row.id, `todo:${id}`);
  assert.equal(row.slug, `todo:${id}`);
  assert.deepEqual([row.issue, row.session, row.agent, row.why, row.says, row.kind, row.waits, row.read],
    [false, null, null, "todo", "the card expires", "needs", true, null]);
  assert.equal(row.title, "Call the bank");
});

test("a row left from an earlier day names the day it was due", async () => {
  const day = local(new Date(Date.now() - 3 * 86_400_000), false);
  await call("POST", "/api/todos", { title: "day", due: day });
  await call("POST", "/api/todos", { title: "timed", due: `${day}T20:00` });
  const want = `Due ${shortDate(`${day}T00:00`)}`;
  assert.deepEqual((await rows()).map((x) => x.says), [want, want]);
});

test("a row says Due now for a due with a time and Due today for a day, when there is no why", async () => {
  await call("POST", "/api/todos", { title: "timed", due: ago(1) });
  await call("POST", "/api/todos", { title: "day", due: local(new Date(), false) });
  const says = Object.fromEntries((await rows()).map((x) => [x.title, x.says]));
  assert.equal(says.timed, "Due now");
  if (new Date().getHours() >= 9) assert.equal(says.day, "Due today");
});

test("done takes the row away and undone brings it back unread", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "x", due: ago(1) })).body;
  assert.equal((await rows()).length, 1);
  const done = (await call("PATCH", `/api/todos/${id}`, { done: true })).body;
  assert.ok(done.done > 0);
  assert.deepEqual(await rows(), []);
  const back = (await call("PATCH", `/api/todos/${id}`, { done: false })).body;
  assert.equal(back.done, null);
  const [row] = await rows();
  assert.equal(row.read, null);
});

test("a read row stays listed until the todo is done", async () => {
  await call("POST", "/api/todos", { title: "x", due: ago(1) });
  const [row] = await rows();
  await inbox.mark("read", [row.id]);
  const [again] = await rows();
  assert.notEqual(again.read, null);
  assert.equal((await inbox.listed()).some((x) => x.id === row.id), true);
});

test("moving a todo to later takes its row away, and it comes back unread at the new moment", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "x", due: ago(5) })).body;
  const [first] = await rows();
  await inbox.mark("read", [first.id]);
  await call("PATCH", `/api/todos/${id}`, { due: "2099-01-05T20:00" });
  assert.deepEqual(await rows(), []);
  await call("PATCH", `/api/todos/${id}`, { due: ago(0) });
  const [row] = await rows();
  assert.equal(row.read, null);
  assert.ok(row.at > first.at);
});

test("a todo that came due over a day ago, while desk was off, still comes unread", async () => {
  const { id } = (await call("POST", "/api/todos", { title: "missed", due: ago(3 * 24 * 60) })).body;
  const [row] = await rows();
  assert.equal(row.id, `todo:${id}`);
  assert.equal(row.read, null);
  assert.equal(row.waits, true);
});

test("a todo of a place waits for arrived, which answers with the ids it moved", async () => {
  const a = (await call("POST", "/api/todos", { title: "bins", place: "home" })).body;
  const b = (await call("POST", "/api/todos", { title: "other", due: "2099-01-01" })).body;
  assert.deepEqual(await rows(), []);
  const res = await call("POST", "/api/arrived", { place: "home" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ids: [a.id] });
  assert.notEqual(b.id, a.id);
  const [row] = await rows();
  assert.equal(row.id, `todo:${a.id}`);
  assert.equal(row.read, null);
  assert.deepEqual((await call("POST", "/api/arrived", { place: "home" })).body, { ids: [] });
});

test("arrived checks its place and leaves done todos alone", async () => {
  assert.equal((await call("POST", "/api/arrived", { place: "work" })).status, 422);
  assert.equal((await call("POST", "/api/arrived", {})).status, 422);
  const a = (await call("POST", "/api/todos", { title: "bins", place: "home" })).body;
  await call("PATCH", `/api/todos/${a.id}`, { done: true });
  assert.deepEqual((await call("POST", "/api/arrived", { place: "home" })).body, { ids: [] });
});

test("the next moment is the nearest future one of an open todo", async () => {
  assert.equal(await todos.nextAt(), null);
  await call("POST", "/api/todos", { title: "far", due: "2099-01-05T20:00" });
  await call("POST", "/api/todos", { title: "near", due: "2098-01-05T20:00" });
  const done = (await call("POST", "/api/todos", { title: "done", due: "2097-01-05T20:00" })).body;
  await call("PATCH", `/api/todos/${done.id}`, { done: true });
  const at = await todos.nextAt();
  assert.ok(at !== null && at >= new Date(2098, 0, 5, 20).getTime() && at < new Date(2098, 0, 5, 20, 1).getTime());
  assert.equal(await pages.nextMove(new Map()), at);
});

test("a todo's push is its title and its says alone", async () => {
  await call("POST", "/api/todos", { title: "Call the bank", why: "the card expires", due: ago(1) });
  const [row] = await rows();
  const sent = JSON.parse(push.message(row));
  assert.deepEqual(sent, { title: "Call the bank", body: "the card expires", tag: row.slug, url: `/inbox?i=${encodeURIComponent(row.slug)}` });
});

test("a change to a todo reaches the app as a held row", async () => {
  const seen: { kind: string; key: string; row: Record<string, unknown> | null }[] = [];
  db.onWrite(((changes: typeof seen) => { seen.push(...changes); }) as never);
  const { id } = (await call("POST", "/api/todos", { title: "x" })).body;
  await call("PATCH", `/api/todos/${id}`, { title: "y" });
  await call("DELETE", `/api/todos/${id}`);
  const mine = seen.filter((c) => c.kind === "todos");
  assert.deepEqual(mine.map((c) => c.row?.title ?? null), ["x", "y", null]);
});
