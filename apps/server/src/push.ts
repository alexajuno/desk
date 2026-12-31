import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { TEST } from "./config.ts";
import { sql } from "./db.ts";
import { headline } from "./headline.ts";
import type { Row } from "./inbox.ts";
import * as transcript from "./transcript.ts";

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

const SUBJECT = "mailto:rein@localhost";
const TTL = 86400;
const TITLE = 200, BODY = 500;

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

const cut = (text: string, n: number) => [...text].slice(0, n).join("");

export async function bodyOf(row: Row): Promise<string> {
  const reply = row.session && (await transcript.lastReply(row.session));
  return (reply && (await headline(row.title, reply))) || `${row.issue ? "Session" : row.agent ?? "Chat"} ${row.says}`;
}

export const message = (row: Row, body: string) => JSON.stringify({
  title: cut(row.title, TITLE),
  body: cut(body, BODY),
  tag: row.slug,
  url: `/inbox?i=${encodeURIComponent(row.slug)}`,
});

export async function send(rows: Row[], stands: (row: Row) => boolean) {
  if (!rows.length) return;
  try {
    const to = await subscriptions();
    if (!to.length) return;
    const options = { vapidDetails: { subject: SUBJECT, ...(await vapid()) }, urgency: "high" as const };
    await Promise.all(rows.map(async (row) => {
      const body = await bodyOf(row);
      if (!stands(row)) return;
      await Promise.all(to.map((s) => sendNotification(s, message(row, body), { ...options, TTL }).catch(async (error) => {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) await unsubscribe(s.endpoint);
        else console.error("sending a push notification", error);
      })));
    }));
  } catch (error) {
    console.error("sending push notifications", error);
  }
}
