import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { CONNECT, TEST } from "./config.ts";
import * as db from "./db.ts";
import * as kinds from "./followkinds.ts";
import { type Follow, type NewsEvent, Refused, timing } from "./followkinds.ts";
import * as jira from "./jira.ts";
import { CLOSED } from "./issues.ts";
import { fill, HANDED } from "./prompts.ts";

export { type NewsEvent, Refused, timing };

const BORN = Date.now();
const live = (made: number) => !TEST || made >= BORN;

const held = new Map<string, Follow>();
const seen = new Map<string, number>();
const timers = new Map<string, NodeJS.Timeout>();
const retry = new Map<string, number>();
const delivering = new Set<string>();
const processing = new Set<string>();
let lookDue: number | null = null, rung = 0, looking = false;

let listener = () => {};
export const onChange = (fn: () => void) => void (listener = fn);

function at(name: string, when: number, fn: () => Promise<unknown>) {
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => {
    timers.delete(name);
    fn().catch((error) => console.error(`rein: following, ${(error as Error).message}`));
  }, Math.max(0, when - Date.now())).unref());
}

function cancel(name: string) {
  clearTimeout(timers.get(name));
  timers.delete(name);
}

const UPSERT = `insert into follows (link, kind, session, made, about, items) values ($1, $2, $3, $4, $5, $6)
  on conflict (link) do update set kind = excluded.kind, session = excluded.session, made = excluded.made, about = excluded.about, items = excluded.items`;

async function save(f: Follow) {
  await db.sql().query(UPSERT, [f.link, f.kind, f.session, f.made, f.about, f.items]);
}

async function drop(link: string) {
  held.delete(link);
  listener();
  await db.sql().query("delete from follows where link = $1", [link]);
}

async function meta(name: string, value: number | null) {
  if (value === null) await db.sql().query("delete from meta where name = $1", [name]);
  else await db.sql().query("insert into meta (name, value) values ($1, $2) on conflict (name) do update set value = excluded.value", [name, String(value)]);
}

async function metaOf(name: string): Promise<number | null> {
  const row = (await db.sql().query<{ value: string }>("select value from meta where name = $1", [name])).rows[0];
  return row ? Number(row.value) : null;
}

const mine = (session: string) => [...held.values()].filter((f) => f.session === session);
const ready = (f: Follow, now = Date.now()) => f.items.some((i) => i.wake && i.due <= now);
const gone = (session: string) => {
  const chat = chats.agentChatOf(session);
  return !chat || Boolean(chat.deleted);
};

// Done pauses a chat's follows: they stay, and news for them is dropped until it is opened again ("done means, you stop
// subscribing to all signals/follows", the user, 31 Dec). A teammate is done with its lead.
function paused(session: string): boolean {
  let chat = chats.agentChatOf(session);
  if (chat?.lead) chat = chats.found(chat.lead) ?? chat;
  return Boolean(chat && CLOSED.has(chat.state));
}

async function discard(f: Follow, items = f.items) {
  if (!items.length) return;
  const gone = new Set(items.map((i) => i.id));
  f.items = f.items.filter((i) => !gone.has(i.id));
  if (f.kind === "slack") f.about.mark = latest(f.about.mark!, items);
  if (items.some((i) => i.ends)) await drop(f.link);
  else await save(f);
}

// The chat came to done or dropped: what waits for it goes.
export function hush(session: string) {
  for (const f of mine(session)) void discard(f).catch((error) => console.error(`rein: following, ${(error as Error).message}`));
  plan(session);
}

function plan(session: string) {
  const due = mine(session).filter((f) => live(f.made)).flatMap((f) => f.items.filter((i) => i.wake).map((i) => i.due));
  if (!due.length) return cancel(`wake ${session}`);
  at(`wake ${session}`, Math.max(Math.min(...due), retry.get(session) ?? 0), () => wake(session));
}

async function dropChat(session: string) {
  for (const f of mine(session)) await drop(f.link);
  cancel(`wake ${session}`);
}

const latest = (mark: string, items: { id: string }[]) => items.reduce((a, i) => (Number(i.id) > Number(a) ? i.id : a), mark);

async function expire(f: Follow) {
  const old = f.items.filter((i) => i.wake && Date.now() - i.due > timing.day);
  if (!old.length) return;
  console.error(`rein: gave up on ${old.length} item(s) of a followed ${f.kind}: its chat could not be told for a day`);
  f.items = f.items.filter((i) => !old.includes(i));
  if (f.kind === "slack") f.about.mark = latest(f.about.mark!, old);
  if (old.some((i) => i.ends)) await drop(f.link);
  else await save(f);
}

async function deliver(link: string): Promise<boolean> {
  let f = held.get(link);
  if (f) await expire(f);
  f = held.get(link);
  if (!f || !live(f.made) || !ready(f)) return true;
  if (gone(f.session)) {
    console.error("rein: the chat that followed a link is gone, so its follows are too");
    await dropChat(f.session);
    return true;
  }
  if (paused(f.session)) {
    await discard(f);
    return true;
  }
  const items = [...f.items];
  try {
    await agents.tell(f.session, fill(HANDED, { who: kinds.sender(kinds.nameOf(f)), note: kinds.message(f) }));
  } catch (error) {
    console.error(`rein: a followed ${f.kind} did not reach its chat: ${(error as Error).message}`);
    return false;
  }
  const now = held.get(link);
  if (!now) return true;
  const told = new Set(items.map((i) => i.id));
  now.items = now.items.filter((i) => !told.has(i.id));
  if (now.kind === "slack") now.about.mark = latest(now.about.mark!, items);
  if (items.some((i) => i.ends)) await drop(link);
  else await save(now);
  return true;
}

async function wake(session: string) {
  if (delivering.has(session)) return;
  delivering.add(session);
  retry.delete(session);
  try {
    for (const f of mine(session).filter((f) => live(f.made) && ready(f))) {
      if (await deliver(f.link)) continue;
      retry.set(session, Date.now() + timing.delay);
      break;
    }
  } finally {
    delivering.delete(session);
    listener();
    plan(session);
  }
}

export async function follow(session: string, given: string): Promise<string> {
  const parsed = kinds.parse(given);
  kinds.allowed(parsed, given);
  const about = await kinds.read(parsed);
  const old = held.get(parsed.link);
  const items = old && live(old.made) ? old.items : [];
  if (parsed.kind === "slack" && items.length) about.mark = old!.about.mark;
  const f: Follow = { link: parsed.link, kind: parsed.kind, session, made: Date.now(), about, items };
  held.set(f.link, f);
  await save(f);
  listener();
  if (old && old.session !== session) plan(old.session);
  plan(session);
  let line = `This chat now follows ${f.link}`;
  if (old && old.session !== session) line += ", which another chat followed until now";
  if (f.kind === "jira" && CONNECT) {
    try {
      await jira.watch(f.about.key!);
    } catch (error) {
      line += `. The user could not be made a watcher of it (${(error as Error).message}), so its news may not come`;
    }
  }
  return `${line}.`;
}

export async function unfollow(given: string): Promise<string> {
  const link = held.has(given) ? given : kinds.parse(given).link;
  const f = held.get(link);
  if (!f) return `Nothing follows ${link}.`;
  await drop(link);
  plan(f.session);
  return `Stopped following ${link}.`;
}

export interface Shown { link: string; kind: string; name: string; session: string; chat: string; waiting: number }

const shown = (f: Follow): Shown => ({ link: f.link, kind: f.kind, name: kinds.shortName(f), session: f.session, chat: chats.agentChatOf(f.session)!.id, waiting: f.items.length });

export const of = (session: string): Shown[] => (mine(session).length && !gone(session) ? mine(session).map(shown) : []);

export const sessions = (): string[] => [...new Set([...held.values()].map((f) => f.session))].filter((s) => !gone(s));

export async function all(): Promise<Shown[]> {
  for (const session of new Set([...held.values()].map((f) => f.session))) if (gone(session)) await dropChat(session);
  return [...held.values()].map(shown);
}

export async function news(event: NewsEvent) {
  if (event.type === "phone.notification") return ring(event);
  if (!/^(github\.|jira\.issue\.)/.test(event.type)) return;
  const data = event.data ?? {};
  if (![...held.values()].some((f) => live(f.made) && kinds.matches(f, event.type, data))) return;
  await db.sql().query("insert or ignore into follow_events (id, event, queued) values ($1, $2, $3)", [event.id, event, Date.now()]);
  await handle(event.id);
}

async function mark(key: string) {
  seen.set(key, Date.now());
  await db.sql().query("insert or replace into follow_seen (mark, at) values ($1, $2)", [key, Date.now()]);
}

async function forget() {
  const before = Date.now() - timing.seen;
  for (const [key, when] of seen) if (when < before) seen.delete(key);
  await db.sql().query("delete from follow_seen where at < $1", [before]);
}

async function handle(id: string) {
  if (processing.has(id)) return;
  processing.add(id);
  try {
    const row = (await db.sql().query<{ event: NewsEvent }>("select event from follow_events where id = $1", [id])).rows[0];
    if (!row) return;
    await forget();
    const event = row.event, data = event.data ?? {};
    let unread = false;
    for (const f of [...held.values()].filter((f) => live(f.made) && kinds.matches(f, event.type, data) && !seen.has(`${id} ${f.link}`))) {
      const found = event.type.startsWith("jira.") ? kinds.jira(f, event) : await kinds.github(f, event);
      if (found === "unread") {
        unread = true;
        continue;
      }
      const kept = held.get(f.link), key = `${id} ${f.link}`;
      if (!kept || seen.has(key)) continue;
      await mark(key);
      if (found === "nothing") continue;
      if (paused(kept.session)) {
        // Nothing more comes of a pull request that is over, done or not, so its follow ends as ever.
        if (found === "over" || found.ends) {
          await drop(kept.link);
          plan(kept.session);
        }
        continue;
      }
      if (found === "over") {
        const last = kept.items.at(-1);
        if (last && kept.items.some((i) => i.wake)) last.ends = true;
        else {
          await drop(kept.link);
          plan(kept.session);
          continue;
        }
      } else {
        for (const i of kept.items) if (i.settles) i.due = Date.now() + timing.settle;
        kept.items.push(found);
        if (found.wake && !found.settles) retry.delete(kept.session);
      }
      await save(kept);
      listener();
      plan(kept.session);
    }
    if (!unread) await db.sql().query("delete from follow_events where id = $1", [id]);
    else {
      console.error(`rein: gh could not read the pull request for event ${id}, trying again later`);
      later();
    }
  } finally {
    processing.delete(id);
  }
}

function later() {
  if (!timers.has("events")) at("events", Date.now() + timing.delay, again);
}

async function again() {
  const rows = (await db.sql().query<{ id: string; queued: number }>("select id, queued from follow_events order by queued")).rows;
  for (const { id, queued } of rows) {
    if (!live(queued)) continue;
    if (Date.now() - queued <= timing.day) await handle(id);
    else {
      await db.sql().query("delete from follow_events where id = $1", [id]);
      console.error(`rein: gave up on event ${id} after a day: gh never read its pull request`);
    }
  }
}

const slacks = () => [...held.values()].filter((f) => f.kind === "slack" && live(f.made));

async function setLook(when: number | null) {
  lookDue = when;
  if (when === null) cancel("look");
  else at("look", when, look);
  await meta("follows look", when);
}

async function ring({ subject, data = {} }: NewsEvent) {
  if (subject !== "com.Slack" || data.gone || !slacks().length) return;
  rung = Date.now();
  if (lookDue === null && !looking) await setLook(Date.now() + timing.delay);
}

async function lookAt(link: string): Promise<boolean> {
  const before = held.get(link);
  if (!before) return true;
  const rows = await kinds.replies(before.about);
  if (!rows) {
    console.error("rein: slack.command could not read a followed thread");
    return false;
  }
  const f = held.get(link);
  if (!f) return true;
  const known = new Map(f.items.map((i) => [i.id, i]));
  const me = kinds.setting("slack.name");
  const items = rows.filter((r) => Number(r.ts) > Number(f.about.mark) && r.who !== me).map((r) => known.get(r.ts) ?? kinds.slackItem(r));
  const fresh = items.some((i) => !known.has(i.id));
  f.items = items;
  if (paused(f.session)) {
    await discard(f);
    return true;
  }
  await save(f);
  listener();
  if (fresh) {
    retry.delete(f.session);
    plan(f.session);
  }
  return true;
}

async function look() {
  looking = true;
  const started = Date.now();
  let read = true;
  try {
    for (const f of slacks()) read = (await lookAt(f.link)) && read;
  } finally {
    looking = false;
  }
  const missed = read ? null : (await metaOf("follows missed")) ?? started;
  const given = missed !== null && Date.now() - missed > timing.day;
  if (given) console.error("rein: gave up on reading Slack after a day, until it rings again");
  await meta("follows missed", given ? null : missed);
  await setLook(rung > started || (!read && !given) ? Date.now() + timing.delay : null);
}

export async function open() {
  close();
  for (const f of (await db.sql().query<Follow>("select * from follows")).rows) held.set(f.link, f);
  for (const row of (await db.sql().query<{ mark: string; at: number }>("select * from follow_seen")).rows) seen.set(row.mark, row.at);
  if (TEST) {
    await db.sql().query("delete from follow_events where queued < $1", [BORN]);
    await meta("follows look", null);
    await meta("follows missed", null);
  }
  lookDue = await metaOf("follows look");
  if (lookDue !== null) at("look", lookDue, look);
  for (const session of new Set([...held.values()].map((f) => f.session))) plan(session);
  if ((await db.sql().query("select 1 from follow_events limit 1")).rows.length) at("events", Date.now(), again);
  listener();
}

export function close() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  held.clear();
  seen.clear();
  retry.clear();
  lookDue = null;
  rung = 0;
}
