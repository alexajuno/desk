import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { TEST } from "./config.ts";
import { sql } from "./db.ts";
import { headline } from "./headline.ts";
import type { Row } from "./inbox.ts";
import * as inboxItems from "./inboxitems.ts";
import * as sudo from "./sudo.ts";
import * as transcript from "./transcript.ts";

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

const SUBJECT = "mailto:desk@localhost";
const TTL = 86400;
const TITLE = 200, BODY = 500;
const BARE = new Set(["due soon", "due now", "overdue", "decision"]);
const ALARM = "due now", DECISION = "decision";
const STALE = 3600;

const taken = new Set<string>();

const kept = async () => (await sql().query<{ value: string }>("select value from meta where name = 'push vapid'")).rows[0]?.value;

export async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  if (!(await kept())) await sql().query("insert into meta values ('push vapid', $1) on conflict (name) do nothing", [generateVAPIDKeys()]);
  return JSON.parse((await kept())!);
}

export async function subscribe({ endpoint, keys }: Subscription, agent: string) {
  await sql().query(`insert into push_subscriptions (endpoint, keys, made, agent) values ($1, $2, $3, $4)
    on conflict (endpoint) do update set keys = excluded.keys, agent = excluded.agent`, [endpoint, keys, Date.now() / 1000, agent]);
  taken.add(endpoint);
}

export async function unsubscribe(endpoint: string) {
  await sql().query("delete from push_subscriptions where endpoint = $1", [endpoint]);
  taken.delete(endpoint);
}

async function subscriptions() {
  const all = (await sql().query<Subscription>("select endpoint, keys from push_subscriptions")).rows;
  return TEST ? all.filter((s) => taken.has(s.endpoint)) : all;
}

export const wanted = async () => (await subscriptions()).length > 0;

export async function quietUntil(until: number | null) {
  if (until === null) await sql().query("delete from meta where name = 'push quiet'");
  else await sql().query("insert into meta values ('push quiet', $1) on conflict (name) do update set value = excluded.value", [String(until)]);
}

export async function passing(rows: Row[]) {
  const until = Number((await sql().query<{ value: string }>("select value from meta where name = 'push quiet'")).rows[0]?.value ?? 0);
  const now = Date.now() / 1000;
  return rows.filter((r) => (now >= until || r.why === ALARM) && !(r.why === DECISION && now - r.at > STALE));
}

const cut = (text: string, n: number) => [...text].slice(0, n).join("");

export async function bodyOf(row: Row): Promise<string> {
  if (row.source || BARE.has(row.why)) return row.says;
  const ask = row.waits && row.session ? sudo.asksOf(row.session)[0]?.input : undefined;
  if (ask) return `Asks to run as root: ${ask.command}${ask.why ? `\n${ask.why}` : ""}`;
  const reply = row.session && (await transcript.lastReply(row.session));
  return (reply && (await headline(row.title, reply))) || `${row.issue ? "Session" : row.agent ?? "Chat"} ${row.says}`;
}

export const message = (row: Row, body: string) => JSON.stringify({
  title: cut(row.title, TITLE),
  body: cut(body, BODY),
  tag: row.slug,
  url: `/inbox?i=${encodeURIComponent(row.slug)}`,
  actions: inboxItems.ofRow(row.id)?.actions.map(({ title, path, body, done }, n) => ({ action: String(n), title, url: `/api/pages/${row.slug}/${path}`, body, done })),
});

export const ttl = (row: Row, now = Date.now() / 1000) => {
  const ends = inboxItems.ofRow(row.id)?.ends;
  return ends ? Math.max(0, Math.min(TTL, Math.round(ends - now))) : TTL;
};

export async function send(rows: Row[], stands: (row: Row) => boolean) {
  if (!rows.length) return;
  try {
    const to = await subscriptions();
    if (!to.length) return;
    const options = { vapidDetails: { subject: SUBJECT, ...(await vapid()) }, urgency: "high" as const };
    await Promise.all((await passing(rows)).map(async (row) => {
      const body = await bodyOf(row);
      if (!stands(row)) return;
      await Promise.all(to.map((s) => sendNotification(s, message(row, body), { ...options, TTL: ttl(row) }).catch(async (error) => {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) await unsubscribe(s.endpoint);
        else console.error("sending a push notification", error);
      })));
    }));
  } catch (error) {
    console.error("sending push notifications", error);
  }
}
