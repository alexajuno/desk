import { AsyncLocalStorage } from "node:async_hooks";
import { sql, type Db } from "./db.ts";
import type { Issue } from "./issues.ts";

export type Who = "you" | "claude" | "desk";

export interface Event {
  id: number;
  issue: number;
  at: number;
  who: Who | null;
  kind: string;
  was: string | null;
  now: string | null;
}

const FOLD = 300;
const asking = new AsyncLocalStorage<{ who: Who }>();

export const clock = { now: () => Date.now() / 1000 };
export const who = (): Who => asking.getStore()?.who ?? "desk";
export const as = <T>(by: Who, run: () => T): T => asking.run({ who: by }, run);
export const within = (by: Who, done: () => void) => asking.run({ who: by }, done);

const asEvent = (r: Record<string, unknown>): Event => ({ ...(r as unknown as Event), id: Number(r.id), issue: Number(r.issue), at: Number(r.at) });

async function idOf(tx: Db, slug: string | null): Promise<string | null> {
  if (!slug) return null;
  const num = (await tx.query<{ num: number }>("select num from issues where slug = $1", [slug])).rows[0]?.num;
  return num ? `DESK-${num}` : slug;
}

const insert = (tx: Db, issue: number, kind: string, was: string | null, now: string | null) =>
  tx.query("insert into issue_events (issue, at, who, kind, was, now) values ($1, $2, $3, $4, $5, $6)", [issue, clock.now(), who(), kind, was, now]);

async function change(tx: Db, issue: number, kind: string, was: string | null, now: string | null) {
  const at = clock.now();
  const last = (await tx.query<Record<string, unknown>>("select * from issue_events where issue = $1 and kind = $2 order by id desc limit 1", [issue, kind])).rows[0];
  const folds = last && last.who === who() && at - Number(last.at) <= FOLD
    && !(await tx.query(
      "select 1 from issue_comments c join issue_threads t on t.id = c.thread where t.issue = $1 and c.at > $2 limit 1", [issue, Number(last.at)])).rows.length;
  if (!folds) return void (await insert(tx, issue, kind, was, now));
  if ((last.was ?? null) === now) await tx.query("delete from issue_events where id = $1", [last.id]);
  else await tx.query("update issue_events set now = $2 where id = $1", [last.id, now]);
}

export async function record(tx: Db, before: Issue | null, after: Issue): Promise<void> {
  const num = after.num;
  if (num == null) return;
  if (!before) return void (await insert(tx, num, "created", null, null));
  if (before.state !== after.state) await change(tx, num, "state", before.state, after.state);
  if (before.priority !== after.priority) await change(tx, num, "priority", before.priority, after.priority);
  if (before.title !== after.title) await change(tx, num, "title", before.title, after.title);
  if ((before.due ?? null) !== (after.due ?? null)) await change(tx, num, "due", before.due ?? null, after.due ?? null);
  if ((before.parent ?? null) !== (after.parent ?? null)) {
    await change(tx, num, "parent", await idOf(tx, before.parent), await idOf(tx, after.parent));
  }
  const had = typeof before.labels === "string" ? JSON.parse(before.labels) : before.labels ?? {};
  const has = typeof after.labels === "string" ? JSON.parse(after.labels) : after.labels ?? {};
  for (const [k, v] of Object.entries(had)) if (has[k] !== v) await insert(tx, num, "label", `${k}:${v}`, null);
  for (const [k, v] of Object.entries(has)) if (had[k] !== v) await insert(tx, num, "label", null, `${k}:${v}`);
}

export async function eventsOf(num: number, q: Db = sql()): Promise<Event[]> {
  return (await q.query<Record<string, unknown>>("select * from issue_events where issue = $1 order by at, id", [num])).rows.map(asEvent);
}

export async function noteFiles(num: number, files: { name: string; at: number }[]): Promise<void> {
  for (const f of files)
    await sql().query("insert or ignore into issue_events (issue, at, who, kind, was, now) values ($1, $2, null, 'file', null, $3)", [num, f.at, f.name]);
}

export async function pageEvents(i: Issue): Promise<Event[]> {
  const events = await eventsOf(i.num!);
  if (events.some((e) => e.kind === "created")) return events;
  const made: Event = { id: 0, issue: i.num!, at: Date.parse(i.created) / 1000, who: null, kind: "created", was: null, now: null };
  return [made, ...events].sort((a, b) => a.at - b.at || a.id - b.id);
}
