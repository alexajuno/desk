import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FastifyInstance } from "fastify";
import { TEST } from "./config.ts";
import { HttpError } from "./httperror.ts";
import * as settings from "./settings.ts";

type G = Record<string, any>;

export interface CalendarEvent {
  id: string;
  calendar: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  busy: boolean;
  location: string | null;
  description: string | null;
  link: string;
  added: boolean;
  by: string | null;
}

interface When {
  text: string;
  allDay: boolean;
  at: Date;
}

const API = "https://www.googleapis.com/calendar/v3";
const DESCRIPTION_MAX = 500;
const REMIND_MAX = 40320;
const REMIND_COUNT = 5;
const WHEN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ZONE = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const added = (event: { extendedProperties?: { private?: Record<string, string> } }) => ["rein", "desk"].some((name) => event.extendedProperties?.private?.[name] === "1");
const OWN = "this is the user's own event, so rein leaves it alone";

const MONEY: RegExp[] = [
  /[$€£¥₫]\s?\d/u,
  /(?<![\p{L}\d])\d+(?:[.,]\d+)*\s?(?:k|tr|triệu|nghìn|ngàn|đ|đồng|vnd|vnđ|usd|sgd|eur|dollars?)(?![\p{L}\d])/iu,
  /\d[MB](?![\p{L}\d])/u,
  /\d[.,]\d+m(?![\p{L}\d])/u,
  /(?<!\d)\d{1,3}(?:[.,]\d{3}){2,}(?!\d)/u,
];

export function moneyIn(text: string): string | null {
  let found: { at: number; text: string } | null = null;
  for (const pattern of MONEY) {
    const m = pattern.exec(text);
    if (m && (!found || m.index < found.at)) found = { at: m.index, text: m[0] };
  }
  return found ? found.text.trim() : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stampOf = (d: Date) => `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function parseWhen(value: unknown, name: string): When {
  const bad = () => new HttpError(422, `${name} is a local day, 2026-12-19, or a day and time, 2026-12-19T14:00; ${JSON.stringify(value)} is neither`);
  if (typeof value !== "string") throw bad();
  const m = WHEN.exec(value);
  if (!m) throw bad();
  const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)];
  const at = new Date(y, mo - 1, d, h, mi);
  if (at.getFullYear() !== y || at.getMonth() !== mo - 1 || at.getDate() !== d || h > 23 || mi > 59) throw bad();
  return { text: value, allDay: m[4] === undefined, at };
}

const plain = (html: string) => html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();

export function mapEvent(g: G, calendar: string): CalendarEvent | null {
  if (g.status === "cancelled" || g.eventType === "workingLocation" || !g.start || !g.end) return null;
  if ((g.attendees ?? []).some((a: G) => a.self && a.responseStatus === "declined")) return null;
  const allDay = !!g.start.date;
  const start = allDay ? g.start.date : stampOf(new Date(g.start.dateTime));
  let end = start;
  if (allDay) end = addDays(g.end.date, -1) < start ? start : addDays(g.end.date, -1);
  else end = stampOf(new Date(g.end.dateTime));
  const description = plain(String(g.description ?? "")).slice(0, DESCRIPTION_MAX);
  return {
    id: g.id, calendar, title: g.summary ?? "", start, end, allDay, busy: g.transparency !== "transparent",
    location: g.location || null, description: description || null, link: g.htmlLink ?? "",
    added: added(g), by: added(g) ? g.extendedProperties.private.from ?? null : null,
  };
}

let creds: { id: string; secret: string; uri: string; refresh: string } | null = null;
let access: { token: string; until: number } | null = null;

settings.onChange((names) => {
  if (names.some((n) => n.startsWith("calendar."))) creds = access = null;
});

async function output(name: string): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)("sh", ["-c", String(settings.value(name))], { timeout: 30_000 });
    return stdout.trim();
  } catch {
    throw new HttpError(502, `${name} failed to run: run its command in a terminal to see why.`);
  }
}

async function credentials() {
  if (creds) return creds;
  if (typeof settings.value("calendar.clientCommand") !== "string" || typeof settings.value("calendar.tokenCommand") !== "string")
    throw new HttpError(503, "The calendar is not set up: set calendar.clientCommand (prints Google's OAuth client JSON) and calendar.tokenCommand (prints the refresh token) in rein's settings.json.");
  let client: G;
  try {
    const parsed = JSON.parse(await output("calendar.clientCommand"));
    client = parsed.installed ?? parsed.web ?? parsed;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "calendar.clientCommand does not print Google's OAuth client JSON.");
  }
  const refresh = await output("calendar.tokenCommand");
  if (!client?.client_id || !client.client_secret || !refresh) throw new HttpError(502, "calendar.clientCommand or calendar.tokenCommand printed no client id, secret or refresh token.");
  return (creds = { id: client.client_id, secret: client.client_secret, uri: client.token_uri ?? "https://oauth2.googleapis.com/token", refresh });
}

async function accessToken(): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  const c = await credentials();
  const r = await fetch(c.uri, {
    method: "POST", signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.refresh, client_id: c.id, client_secret: c.secret }),
  });
  const body = (await r.json().catch(() => ({}))) as G;
  if (!r.ok) {
    if (body.error === "invalid_grant") throw new HttpError(502, "Google refused the sign-in (invalid_grant): the refresh token no longer works and must be made again.");
    throw new HttpError(502, `Google answered ${r.status} on the sign-in: ${body.error_description ?? body.error ?? "no message"}`);
  }
  access = { token: body.access_token, until: Date.now() + (Number(body.expires_in) - 60) * 1000 };
  return access.token;
}

async function call(method: string, path: string, opts: { query?: Record<string, string>; body?: unknown; missing?: boolean } = {}): Promise<G | null> {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${API}${path}${opts.query ? `?${new URLSearchParams(opts.query)}` : ""}`, {
      method, signal: AbortSignal.timeout(60_000),
      headers: { authorization: `Bearer ${await accessToken()}`, accept: "application/json", ...(opts.body !== undefined && { "content-type": "application/json" }) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    if (r.status === 401 && tries === 0) {
      access = null;
      continue;
    }
    if (r.status === 404 && opts.missing) return null;
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as G;
      throw new HttpError(502, `Google answered ${r.status}: ${body.error?.message ?? "no message"}`);
    }
    return r.status === 204 ? {} : ((await r.json()) as G);
  }
}

async function pages(path: string, query: Record<string, string>): Promise<G[]> {
  const items: G[] = [];
  let token: string | undefined;
  do {
    const body = (await call("GET", path, { query: token ? { ...query, pageToken: token } : query }))!;
    items.push(...(body.items ?? []));
    token = body.nextPageToken;
  } while (token);
  return items;
}

export async function events(from: string, days: number): Promise<{ from: string; to: string; events: CalendarEvent[] }> {
  const first = parseWhen(from, "from").at, last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + days);
  const query = { singleEvents: "true", orderBy: "startTime", timeMin: first.toISOString(), timeMax: last.toISOString(), maxResults: "2500" };
  const calendars = (await pages("/users/me/calendarList", { maxResults: "250" })).filter((c) => c.selected && !c.hidden);
  const lists = await Promise.all(calendars.map(async (c) => {
    const name = c.primary ? "primary" : c.summaryOverride ?? c.summary;
    return (await pages(`/calendars/${encodeURIComponent(c.id)}/events`, query)).map((g) => mapEvent(g, name));
  }));
  const found = lists.flat().filter((e): e is CalendarEvent => e !== null).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { from, to: addDays(from, days - 1), events: found };
}

const dry = () => TEST && process.env.REIN_CALENDAR_WRITES !== "1";

function text(body: G, name: string, required: boolean): string | null | undefined {
  if (!(name in body)) return undefined;
  const v = body[name];
  if (v === null && !required) return null;
  if (typeof v !== "string") throw new HttpError(422, `${name} must be a string${required ? "" : " or null"}`);
  const t = v.trim();
  if (required && !t) throw new HttpError(422, `${name} is required`);
  return t || null;
}

function remindOf(v: unknown): number[] | null | undefined {
  if (v === undefined || v === null) return v;
  const list = Array.isArray(v) ? v : [v];
  if (list.length > REMIND_COUNT || list.some((n) => !Number.isInteger(n) || n < 0 || n > REMIND_MAX))
    throw new HttpError(422, `remind is up to ${REMIND_COUNT} whole numbers of minutes before the start, each 0 to ${REMIND_MAX}, or null for the calendar's default reminders`);
  return list;
}

function objectOf(raw: unknown): G {
  if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) throw new HttpError(422, "Send the fields as a JSON object.");
  return (raw ?? {}) as G;
}

function noMoney(fields: Record<string, string | null | undefined>) {
  for (const [name, value] of Object.entries(fields)) {
    const m = value ? moneyIn(value) : null;
    if (m) throw new HttpError(422, `${name} holds a money number (${JSON.stringify(m)}), and money never goes into the calendar: leave the amount out.`);
  }
}

function settle(start: When | undefined, end: When | undefined, old: { start: When; end: When } | null): { start: When; end: When } {
  let s = start, e = end;
  if (s && e && s.allDay !== e.allDay) throw new HttpError(422, "start and end must both be days or both be a day and time");
  if (old) {
    if ((s ?? e) && (s ?? e)!.allDay !== old.start.allDay && !(s && e)) throw new HttpError(422, "send both start and end to change the event between a day and a time");
    if (s && !e) {
      e = old.start.allDay
        ? parseWhen(addDays(s.text, daysBetween(old.start.text, old.end.text)), "end")
        : { ...parseWhen(stampOf(new Date(s.at.getTime() + old.end.at.getTime() - old.start.at.getTime())), "end") };
    }
    s ??= old.start;
  } else if (s && !e) {
    if (!s.allDay) throw new HttpError(422, "end is required for a timed event");
    e = s;
  }
  if (!s || !e) throw new HttpError(422, "start is required");
  if (s.allDay ? e.text < s.text : e.at <= s.at) throw new HttpError(422, s.allDay ? "end is before start" : "end must be after start");
  return { start: s, end: e };
}

const gtime = (w: When, end: boolean, clear: boolean) => w.allDay
  ? { date: end ? addDays(w.text, 1) : w.text, ...(clear && { dateTime: null, timeZone: null }) }
  : { dateTime: `${w.text}:00`, timeZone: ZONE(), ...(clear && { date: null }) };

const greminders = (r: number[] | null) => r === null ? { useDefault: true } : { useDefault: false, overrides: r.map((minutes) => ({ method: "popup", minutes })) };

async function onPrimary(id: string): Promise<{ raw: G; event: CalendarEvent }> {
  const raw = await call("GET", `/calendars/primary/events/${encodeURIComponent(id)}`, { missing: true });
  const event = raw && mapEvent({ ...raw, attendees: undefined }, "primary");
  if (!raw || !event) throw new HttpError(404, `No event ${id} on the primary calendar. List events with GET /api/calendar/events.`);
  if (!added(raw)) throw new HttpError(403, OWN);
  return { raw, event };
}

export function routes(app: FastifyInstance) {
  app.get("/api/calendar/events", async (req) => {
    const q = req.query as Record<string, string>;
    const from = q.from ?? dayOf(new Date());
    if (!DAY.test(from)) throw new HttpError(422, `from is a local day, 2026-12-19; ${JSON.stringify(from)} is not`);
    parseWhen(from, "from");
    const days = q.days === undefined ? 7 : /^\d+$/.test(q.days) ? +q.days : NaN;
    if (!(days >= 1 && days <= 62)) throw new HttpError(422, "days is a whole number from 1 to 62");
    return events(from, days);
  });

  app.post("/api/calendar/events", async (req, reply) => {
    const body = objectOf(req.body);
    const title = text(body, "title", true), location = text(body, "location", false), description = text(body, "description", false);
    if (!title) throw new HttpError(422, "title is required");
    const when = settle(body.start === undefined ? undefined : parseWhen(body.start, "start"), body.end === undefined ? undefined : parseWhen(body.end, "end"), null);
    const remind = remindOf(body.remind), from = text(body, "from", false) ?? null;
    noMoney({ title, location, description });
    const day = new Date(when.start.at.getFullYear(), when.start.at.getMonth(), when.start.at.getDate());
    const same = (await pages("/calendars/primary/events", { singleEvents: "true", orderBy: "startTime", maxResults: "250",
      timeMin: day.toISOString(), timeMax: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).toISOString() }))
      .map((g) => mapEvent({ ...g, attendees: undefined }, "primary"))
      .find((e) => e && e.start === when.start.text && e.title.trim().toLowerCase() === title.toLowerCase());
    if (same) return reply.code(409).send({ detail: `The primary calendar already has "${same.title}" at ${same.start}: it was not added twice.`, event: same });
    const sent = {
      summary: title, start: gtime(when.start, false, false), end: gtime(when.end, true, false),
      ...(location && { location }), ...(description && { description }),
      ...(remind !== undefined && { reminders: greminders(remind) }),
      extendedProperties: { private: { rein: "1", ...(from && { from }) } },
    };
    if (dry()) {
      const event = mapEvent({ ...sent, id: null, htmlLink: "" }, "primary")!;
      return { dryRun: true, event: { ...event, id: null } };
    }
    const made = (await call("POST", "/calendars/primary/events", { body: sent }))!;
    return reply.code(201).send(mapEvent(made, "primary"));
  });

  app.patch("/api/calendar/events/:id", async (req) => {
    const id = (req.params as { id: string }).id, body = objectOf(req.body);
    const { raw, event } = await onPrimary(id);
    const title = text(body, "title", true), location = text(body, "location", false), description = text(body, "description", false);
    const remind = remindOf(body.remind);
    const start = body.start === undefined ? undefined : parseWhen(body.start, "start"), end = body.end === undefined ? undefined : parseWhen(body.end, "end");
    const names = ["title", "start", "end", "location", "description", "remind"];
    if (!names.some((n) => n in body)) throw new HttpError(422, `Send at least one of ${names.join(", ")}.`);
    noMoney({ title, location, description });
    const patch: G = {};
    if (title) patch.summary = title;
    if (location !== undefined) patch.location = location;
    if (description !== undefined) patch.description = description;
    if (remind !== undefined) patch.reminders = greminders(remind);
    let moved: { start: When; end: When } | null = null;
    if (start || end) {
      moved = settle(start, end, { start: parseWhen(event.start, "start"), end: parseWhen(event.end, "end") });
      patch.start = gtime(moved.start, false, true);
      patch.end = gtime(moved.end, true, true);
    }
    if (dry()) {
      const next = { ...raw, ...patch, ...(moved && { start: gtime(moved.start, false, false), end: gtime(moved.end, true, false) }) };
      return { dryRun: true, event: mapEvent({ ...next, attendees: undefined }, "primary") };
    }
    const made = (await call("PATCH", `/calendars/primary/events/${encodeURIComponent(id)}`, { body: patch }))!;
    return mapEvent({ ...made, attendees: undefined }, "primary");
  });

  app.delete("/api/calendar/events/:id", async (req) => {
    const id = (req.params as { id: string }).id;
    await onPrimary(id);
    if (dry()) return { dryRun: true, deleted: id };
    await call("DELETE", `/calendars/primary/events/${encodeURIComponent(id)}`);
    return { deleted: id };
  });
}
