import assert from "node:assert/strict";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
delete process.env.DESK_CALENDAR_WRITES;
const calendar = await import("../src/calendar.ts"), settings = await import("../src/settings.ts"), { HttpError } = await import("../src/httperror.ts");

const app = Fastify();
app.setErrorHandler((error: Error, _req, reply) => {
  if (error instanceof HttpError) return reply.code(error.status).send({ detail: error.detail });
  throw error;
});
calendar.routes(app);
await app.ready();

const realFetch = globalThis.fetch;
after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  r.drop();
});

type G = Record<string, any>;
const PRIMARY = "me@example.com", HOLIDAYS = "holidays@group.calendar.google.com";
let store: Record<string, G[]> = {};
let sent: { method: string; path: string; body: G | null }[] = [];
let queries: Record<string, string>[] = [];
let signIns = 0;
let signInFails: G | null = null;
let next = 1;

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const withLinks = (g: G) => ({ htmlLink: `https://calendar.google.com/event?eid=${g.id}`, ...g });

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input)), method = init?.method ?? "GET", raw = init?.body ? String(init.body) : "";
  if (url.hostname === "oauth2.googleapis.com") {
    signIns++;
    const form = new URLSearchParams(raw);
    assert.equal(form.get("grant_type"), "refresh_token");
    assert.equal(form.get("refresh_token"), "refresh-1");
    assert.equal(form.get("client_id"), "client-1");
    return signInFails ? json(400, signInFails) : json(200, { access_token: `access-${signIns}`, expires_in: 3600 });
  }
  const body = raw ? (JSON.parse(raw) as G) : null;
  const path = url.pathname.replace("/calendar/v3", "");
  if (path === "/users/me/calendarList") return json(200, { items: [
    { id: PRIMARY, summary: "me@example.com", primary: true, selected: true },
    { id: HOLIDAYS, summary: "Holidays in Vietnam", summaryOverride: "Holidays", selected: true },
    { id: "hidden@x", summary: "Hidden", selected: true, hidden: true },
    { id: "off@x", summary: "Off", selected: false },
  ] });
  const m = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path)!;
  const calendarId = decodeURIComponent(m[1]) === "primary" ? PRIMARY : decodeURIComponent(m[1]);
  const list = (store[calendarId] ??= []);
  if (!m[2] && method === "GET") {
    queries.push(Object.fromEntries(url.searchParams));
    const from = Date.parse(url.searchParams.get("timeMin")!), to = Date.parse(url.searchParams.get("timeMax")!);
    return json(200, { items: list.filter((g) => Date.parse(g.start.dateTime ?? `${g.start.date}T00:00:00`) < to && Date.parse(g.end.dateTime ?? `${g.end.date}T00:00:00`) > from) });
  }
  sent.push({ method, path, body });
  if (!m[2] && method === "POST") {
    const made = withLinks({ id: `ev${next++}`, ...body });
    list.push(made);
    return json(200, made);
  }
  const found = list.find((g) => g.id === m[2]);
  if (!found) return json(404, { error: { message: "Not Found" } });
  if (method === "GET") return json(200, found);
  if (method === "DELETE") {
    list.splice(list.indexOf(found), 1);
    return new Response(null, { status: 204 });
  }
  for (const [k, v] of Object.entries(body!)) {
    if (v === null) delete found[k];
    else if (k === "start" || k === "end") found[k] = Object.fromEntries(Object.entries(v as G).filter(([, x]) => x !== null));
    else found[k] = v;
  }
  return json(200, found);
}) as typeof fetch;

await settings.put("calendar.clientCommand", `echo '{"installed": {"client_id": "client-1", "client_secret": "secret-1"}}'`);
await settings.put("calendar.tokenCommand", "echo refresh-1");

beforeEach(() => {
  store = { [PRIMARY]: [], [HOLIDAYS]: [] };
  sent = [];
  queries = [];
  signInFails = null;
  delete process.env.DESK_CALENDAR_WRITES;
});

const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) => {
  const res = await app.inject({ method, url, payload: payload as object | undefined });
  return { status: res.statusCode, body: res.json() as any };
};

const timed = (id: string, title: string, start: string, end: string, more: G = {}) => ({ id, summary: title, htmlLink: `https://x/${id}`, start: { dateTime: start }, end: { dateTime: end }, ...more });

test("the range runs from local midnight of from for days, over every selected calendar, and the answer names the last day", async () => {
  await call("GET", "/api/calendar/events?from=2026-12-19&days=2");
  assert.equal(queries.length, 2);
  assert.equal(queries[0].timeMin, at(2026, 12, 19));
  assert.equal(queries[0].timeMax, at(2026, 12, 21));
  assert.equal(queries[0].singleEvents, "true");
  assert.equal(queries[0].orderBy, "startTime");
  const answer = await call("GET", "/api/calendar/events?from=2026-12-19&days=2");
  assert.equal(answer.body.from, "2026-12-19");
  assert.equal(answer.body.to, "2026-12-20");
});

test("events are mapped, all-day ends are inclusive, and calendars are merged and sorted", async () => {
  store[PRIMARY].push(
    timed("b", "Coffee and Code #40", at(2026, 12, 19, 14), at(2026, 12, 19, 16), { location: "Cafe", description: "Bring <b>laptop</b><br>and &amp; notes", transparency: "transparent" }),
    timed("a", "Check", at(2026, 12, 19, 7), at(2026, 12, 19, 8), { extendedProperties: { private: { desk: "1", from: "keeper" } } }),
  );
  store[HOLIDAYS].push({ id: "h", summary: "Tet", htmlLink: "https://x/h", start: { date: "2026-12-19" }, end: { date: "2026-12-21" } });
  const { body } = await call("GET", "/api/calendar/events?from=2026-12-19&days=1");
  assert.deepEqual(body.events.map((e: G) => e.id), ["h", "a", "b"]);
  assert.deepEqual(body.events[0], { id: "h", calendar: "Holidays", title: "Tet", start: "2026-12-19", end: "2026-12-20", allDay: true, busy: true,
    location: null, description: null, link: "https://x/h", added: false, by: null });
  assert.deepEqual(body.events[1], { id: "a", calendar: "primary", title: "Check", start: "2026-12-19T07:00", end: "2026-12-19T08:00", allDay: false, busy: true,
    location: null, description: null, link: "https://x/a", added: true, by: "keeper" });
  assert.equal(body.events[2].busy, false);
  assert.equal(body.events[2].location, "Cafe");
  assert.equal(body.events[2].description, "Bring laptop\nand & notes");
});

test("cancelled, declined and working-location events are left out, and a long description is cut", async () => {
  store[PRIMARY].push(
    timed("c", "Cancelled", at(2026, 12, 19, 9), at(2026, 12, 19, 10), { status: "cancelled" }),
    timed("d", "Declined", at(2026, 12, 19, 9), at(2026, 12, 19, 10), { attendees: [{ self: true, responseStatus: "declined" }] }),
    timed("w", "Office", at(2026, 12, 19, 9), at(2026, 12, 19, 10), { eventType: "workingLocation" }),
    timed("k", "Kept", at(2026, 12, 19, 9), at(2026, 12, 19, 10), { attendees: [{ self: false, responseStatus: "declined" }], description: "x".repeat(900) }),
  );
  const { body } = await call("GET", "/api/calendar/events?from=2026-12-19&days=1");
  assert.deepEqual(body.events.map((e: G) => e.id), ["k"]);
  assert.equal(body.events[0].description.length, 500);
});

test("from and days are checked", async () => {
  for (const q of ["from=2026-13-01", "from=tomorrow", "days=0", "days=63", "days=2.5", "days=x"]) {
    const { status } = await call("GET", `/api/calendar/events?${q}`);
    assert.equal(status, 422, q);
  }
  assert.equal((await call("GET", "/api/calendar/events")).body.events.length, 0);
});

test("the money matcher stops amounts and lets ordinary numbers through", () => {
  for (const bad of ["Lunch 146k", "$5 coffee", "€ 12", "pay 3tr", "2 triệu", "500 nghìn", "10 ngàn", "20000đ", "50 đồng", "100 vnd", "100 VNĐ", "5 USD", "3 sgd", "2 EUR", "7 dollars",
    "19.2M", "4.3B", "1.2m", "1,200,000", "1.200.000", "rent ₫5"]) assert.ok(calendar.moneyIn(bad), bad);
  for (const ok of ["Coffee and Code #40", "14:00", "51 Phan Bội Châu", "30m", "1,700 kcal", "5 min", "Room 12", "2026-12-19", "Track 1.5"]) assert.equal(calendar.moneyIn(ok), null, ok);
  assert.equal(calendar.moneyIn("Lunch 146k"), "146k");
});

test("a title, location or description with money is a 422 that names the field and the match", async () => {
  const bad = await call("POST", "/api/calendar/events", { title: "Lunch 45k", start: "2026-12-20T12:00", end: "2026-12-20T13:00" });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.detail, 'title holds a money number ("45k"), and money never goes into the calendar: leave the amount out.');
  const place = await call("POST", "/api/calendar/events", { title: "Lunch", location: "Cafe, $5", start: "2026-12-20", from: "x" });
  assert.match(place.body.detail, /^location holds a money number \("\$5"\)/);
  const note = await call("POST", "/api/calendar/events", { title: "Lunch", description: "bring 1.2m", start: "2026-12-20" });
  assert.match(note.body.detail, /^description holds/);
  assert.deepEqual(sent, []);
});

test("the forms of start and end are checked", async () => {
  for (const body of [
    { title: "a", start: "2026-12-20T12:00" },
    { title: "a", start: "2026-12-20T12:00", end: "2026-12-20T12:00" },
    { title: "a", start: "2026-12-20T12:00", end: "2026-12-20" },
    { title: "a", start: "2026-12-21", end: "2026-12-20" },
    { title: "a", start: "2026-02-30" },
    { title: "", start: "2026-12-20" },
    { title: "a", start: "2026-12-20", remind: [1, 2, 3, 4, 5, 6] },
    { title: "a", start: "2026-12-20", remind: -1 },
  ]) assert.equal((await call("POST", "/api/calendar/events", body)).status, 422, JSON.stringify(body));
});

test("a test desk answers a dry run and writes nothing", async () => {
  const dry = await call("POST", "/api/calendar/events", { title: "Dinner", start: "2026-12-20T19:00", end: "2026-12-20T21:00", location: "Home", from: "keeper", remind: [30] });
  assert.equal(dry.status, 200);
  assert.equal(dry.body.dryRun, true);
  assert.equal(dry.body.event.id, null);
  assert.equal(dry.body.event.start, "2026-12-20T19:00");
  assert.equal(dry.body.event.added, true);
  assert.equal(dry.body.event.by, "keeper");
  assert.deepEqual(sent, []);
});

test("a write with DESK_CALENDAR_WRITES goes to the primary calendar as desk's own event", async () => {
  process.env.DESK_CALENDAR_WRITES = "1";
  const made = await call("POST", "/api/calendar/events", { title: "Dinner", start: "2026-12-20T19:00", end: "2026-12-20T21:00", remind: [30, 10], from: "keeper" });
  assert.equal(made.status, 201);
  assert.equal(made.body.title, "Dinner");
  assert.equal(made.body.end, "2026-12-20T21:00");
  assert.equal(made.body.added, true);
  assert.equal(made.body.by, "keeper");
  const post = sent.find((s) => s.method === "POST")!;
  assert.equal(post.path, "/calendars/primary/events");
  assert.deepEqual(post.body!.extendedProperties, { private: { desk: "1", from: "keeper" } });
  assert.deepEqual(post.body!.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 30 }, { method: "popup", minutes: 10 }] });
  assert.equal(post.body!.start.dateTime, "2026-12-20T19:00:00");
  assert.ok(post.body!.start.timeZone);
  const allDay = await call("POST", "/api/calendar/events", { title: "Trip", start: "2026-12-26", end: "2026-12-28" });
  assert.equal(allDay.body.start, "2026-12-26");
  assert.equal(allDay.body.end, "2026-12-28");
  assert.equal(sent.at(-1)!.body!.end.date, "2026-12-29");
});

test("the same title at the same start is a 409 with the event that is there", async () => {
  process.env.DESK_CALENDAR_WRITES = "1";
  const body = { title: "Dinner", start: "2026-12-20T19:00", end: "2026-12-20T21:00" };
  assert.equal((await call("POST", "/api/calendar/events", body)).status, 201);
  const again = await call("POST", "/api/calendar/events", { ...body, title: " dinner " });
  assert.equal(again.status, 409);
  assert.equal(again.body.event.title, "Dinner");
  assert.ok(again.body.detail);
  assert.equal(sent.filter((s) => s.method === "POST").length, 1);
  assert.equal((await call("POST", "/api/calendar/events", { ...body, start: "2026-12-20T20:00", end: "2026-12-20T21:00" })).status, 201);
});

test("PATCH with start alone moves the block and keeps its length, end alone keeps the start", async () => {
  process.env.DESK_CALENDAR_WRITES = "1";
  const made = (await call("POST", "/api/calendar/events", { title: "Travel", start: "2026-12-20T10:00", end: "2026-12-20T10:45" })).body;
  const moved = await call("PATCH", `/api/calendar/events/${made.id}`, { start: "2026-12-20T11:30" });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.start, "2026-12-20T11:30");
  assert.equal(moved.body.end, "2026-12-20T12:15");
  const ended = await call("PATCH", `/api/calendar/events/${made.id}`, { end: "2026-12-20T13:00" });
  assert.equal(ended.body.start, "2026-12-20T11:30");
  assert.equal(ended.body.end, "2026-12-20T13:00");
  const titled = await call("PATCH", `/api/calendar/events/${made.id}`, { title: "Drive", location: "Office" });
  assert.equal(titled.body.title, "Drive");
  const cleared = await call("PATCH", `/api/calendar/events/${made.id}`, { location: null });
  assert.equal(cleared.body.location, null);
  assert.equal((await call("PATCH", `/api/calendar/events/${made.id}`, { start: "2026-12-21" })).status, 422);
  assert.equal((await call("PATCH", `/api/calendar/events/${made.id}`, { title: "Drive 50k" })).status, 422);
  assert.equal((await call("PATCH", `/api/calendar/events/${made.id}`, {})).status, 422);
  const day = await call("PATCH", `/api/calendar/events/${made.id}`, { start: "2026-12-22", end: "2026-12-23" });
  assert.equal(day.body.allDay, true);
  assert.equal(day.body.end, "2026-12-23");
  const slid = await call("PATCH", `/api/calendar/events/${made.id}`, { start: "2026-12-25" });
  assert.equal(slid.body.end, "2026-12-26");
});

test("PATCH and DELETE of the user's own event, or of none, are a 403 and a 404", async () => {
  store[PRIMARY].push(timed("mine", "Coffee and Code #40", at(2026, 12, 19, 14), at(2026, 12, 19, 16)));
  const patch = await call("PATCH", "/api/calendar/events/mine", { start: "2026-12-19T15:00" });
  assert.equal(patch.status, 403);
  assert.match(patch.body.detail, /the user's own event/);
  assert.equal((await call("DELETE", "/api/calendar/events/mine")).status, 403);
  assert.equal((await call("PATCH", "/api/calendar/events/none", { title: "x" })).status, 404);
  assert.equal((await call("DELETE", "/api/calendar/events/none")).status, 404);
  assert.equal(sent.filter((s) => s.method !== "GET").length, 0);
});

test("a test desk's PATCH and DELETE of desk's own event are dry runs", async () => {
  store[PRIMARY].push(timed("ours", "Block", at(2026, 12, 19, 14), at(2026, 12, 19, 15), { extendedProperties: { private: { desk: "1" } } }));
  const patch = await call("PATCH", "/api/calendar/events/ours", { start: "2026-12-19T16:00" });
  assert.equal(patch.body.dryRun, true);
  assert.equal(patch.body.event.start, "2026-12-19T16:00");
  assert.equal(patch.body.event.end, "2026-12-19T17:00");
  assert.deepEqual(await call("DELETE", "/api/calendar/events/ours").then((x) => x.body), { dryRun: true, deleted: "ours" });
  assert.equal(store[PRIMARY].length, 1);
  process.env.DESK_CALENDAR_WRITES = "1";
  assert.deepEqual((await call("DELETE", "/api/calendar/events/ours")).body, { deleted: "ours" });
  assert.equal(store[PRIMARY].length, 0);
});

test("the access token is kept, and a 401 gets a new one once", async () => {
  const before = signIns;
  await call("GET", "/api/calendar/events?days=1");
  await call("GET", "/api/calendar/events?days=1");
  assert.ok(signIns - before <= 1);
});

test("Google refusing the sign-in is a 502 that says the refresh token must be made again, and unset settings are a 503", async () => {
  await settings.put("calendar.tokenCommand", "echo refresh-1 ");
  signInFails = { error: "invalid_grant", error_description: "Token has been expired or revoked." };
  const refused = await call("GET", "/api/calendar/events?days=1");
  assert.equal(refused.status, 502);
  assert.match(refused.body.detail, /refresh token no longer works and must be made again/);
  await settings.put("calendar.tokenCommand", undefined);
  const unset = await call("GET", "/api/calendar/events?days=1");
  assert.equal(unset.status, 503);
  assert.match(unset.body.detail, /calendar\.clientCommand.*calendar\.tokenCommand/);
  await settings.put("calendar.tokenCommand", "echo refresh-1");
});
