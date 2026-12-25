// A Jira ticket a chat follows, each change written as a notice for that chat (notices.ts, wakes.ts):
// "jira should be bounded the same way as slack: on changes on ticket design, wakes the chat up and update code" (the
// user, 9 Nov; the desk issue "Follow a Jira ticket like a Slack thread"). A ticket is a thread, jira:<KEY>, attached to
// a chat as a Slack thread is (threads.ts, idOf).
//
// A change counts when it is the description (which holds the
// acceptance criteria: no field of its own on IGH), the summary, the status, or a comment, new or edited. Every author's
// counts, the user's too, since they edit a ticket in Jira's page, not in desk. A
// description's notice holds the lines that went and the lines that came, so the chat sees what moved.
//
// What desk last looked at, per ticket, is kept in meta, so that a restart or a stop catches what changed meanwhile.
//
// Nothing here logs the Atlassian API token or keeps it outside this process's memory, nor a ticket's text outside the notices table.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CONNECT } from "./config.ts";
import { sql } from "./db.ts";
import * as notices from "./notices.ts";
import * as settings from "./settings.ts";

const site = () => String(settings.value("jira.site") ?? "").replace(/\/+$/, "");
export const linkOf = (key: string) => `${site()}/browse/${key}`;
const OVERLAP = 5; // seconds read back from the last look, as Jira's clock and ours differ a little
const LONG = 3000; // characters of one change a chat gets
export const KEY = /^[A-Z][A-Z0-9]+-\d+$/;

let auth: string | null = null;

async function login(): Promise<string> {
  if (auth) return auth;
  const email = settings.value("jira.email"), command = settings.value("jira.tokenCommand");
  if (!site() || typeof email !== "string" || typeof command !== "string") throw new Error("Jira is not set up: set jira.site, jira.email and jira.tokenCommand in desk’s settings.json.");
  const { stdout } = await promisify(execFile)("sh", ["-c", command], { timeout: 30_000 });
  auth = `Basic ${Buffer.from(`${email}:${stdout.trim()}`).toString("base64")}`;
  return auth;
}

async function call(path: string, params: Record<string, string> | string[][] = {}, send?: unknown): Promise<Record<string, any>> {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${site()}/rest/api/2/${path}?${new URLSearchParams(params)}`, {
      method: send === undefined ? "GET" : "POST", body: send === undefined ? undefined : JSON.stringify(send),
      headers: { authorization: await login(), accept: "application/json", ...(send !== undefined && { "content-type": "application/json" }) },
      signal: AbortSignal.timeout(60_000),
    });
    if (r.status === 401 && tries === 0) {
      auth = null; // the token may have been renewed: read it again once
      continue;
    }
    if (!r.ok) throw new Error(`Jira answered ${r.status} on ${path.split("/").slice(0, 2).join("/").replace(/-\d+$/, "-…")}`);
    return r.status === 204 ? {} : ((await r.json()) as Record<string, any>);
  }
}

// ---- What changed

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const clip = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s);

// The lines of a description that went and those that came, "- " and "+ ", in the order they stand: not a minimal diff,
// but enough to see what moved. Lines that only moved place are left out.
export function lineDiff(before: string, after: string): string {
  const count = (lines: string[]) => lines.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>());
  const a = before.split("\n"), b = after.split("\n"), inA = count(a), inB = count(b);
  const out: string[] = [];
  for (const l of a) {
    if ((inB.get(l) ?? 0) > 0) inB.set(l, inB.get(l)! - 1);
    else if (l.trim()) out.push(`- ${l}`);
  }
  for (const l of b) {
    if ((inA.get(l) ?? 0) > 0) inA.set(l, inA.get(l)! - 1);
    else if (l.trim()) out.push(`+ ${l}`);
  }
  // The "-" lines were collected against the new text, the "+" against the old, so both are right whatever the order
  return out.length ? out.join("\n") : "(only blank lines or the order of lines changed)";
}

type Change = Omit<notices.Notice, "verdict" | "why">;

export function changesOf(key: string, ticket: Record<string, any>, since: number): Change[] {
  const link = linkOf(key), thread = `jira:${key}`, out: Change[] = [];
  const base = { source: "jira" as const, thread, place: key, link };
  for (const h of (ticket.changelog?.histories ?? []) as Record<string, any>[]) {
    const at = seconds(h.created);
    if (at <= since) continue;
    const who = h.author?.displayName ?? "someone";
    for (const item of h.items as { field: string; fromString?: string; toString?: string }[]) {
      if (item.field === "description") {
        out.push({ ...base, id: `jira:${key}:h${h.id}:description`, who, at,
          text: `edited the description\n${clip(lineDiff(item.fromString ?? "", item.toString ?? ""))}` });
      } else if (item.field === "summary") {
        out.push({ ...base, id: `jira:${key}:h${h.id}:summary`, who, at, text: `renamed the ticket\n- ${item.fromString}\n+ ${item.toString}` });
      } else if (item.field === "status") {
        out.push({ ...base, id: `jira:${key}:h${h.id}:status`, who, at, text: `moved it from ${item.fromString} to ${item.toString}` });
      }
    }
  }
  for (const c of (ticket.fields?.comment?.comments ?? []) as Record<string, any>[]) {
    const made = seconds(c.created), edited = seconds(c.updated);
    if (edited <= since) continue;
    // An edited comment is a notice of its own, by when it was edited
    const was = edited > made + 1;
    out.push({ ...base, id: `jira:${key}:c${c.id}:${edited}`, who: c.author?.displayName ?? "someone", at: was ? edited : made,
      link: `${link}?focusedCommentId=${c.id}`, text: `${was ? "edited a comment" : "commented"}\n${clip(String(c.body ?? "").trim())}` });
  }
  return out.sort((x, y) => x.at - y.at);
}

// ---- A ticket, whole

// Whether a ticket exists and the token can read it, for attaching it to a chat (threads.ts, idOf).
export const exists = async (key: string): Promise<boolean> => (await numberOf(key)) !== null;

const numbers = new Map<string, string>();

async function numberOf(key: string): Promise<string | null> {
  try {
    const number = String((await call(`issue/${key}`, { fields: "summary" })).id);
    numbers.set(key, number);
    return number;
  } catch (e) {
    if (/answered 40[04]/.test((e as Error).message)) return null;
    throw e;
  }
}

export interface Summary { title: string; status: string; category: string; type: string; typeIcon: string }

export async function summaryOf(key: string): Promise<Summary> {
  const f = (await call(`issue/${key}`, { fields: "summary,status,issuetype" })).fields ?? {};
  return { title: String(f.summary ?? ""), status: String(f.status?.name ?? ""), category: String(f.status?.statusCategory?.key ?? ""),
    type: String(f.issuetype?.name ?? ""), typeIcon: String(f.issuetype?.iconUrl ?? "") };
}

// A ticket as it stands, for a chat on it (threads.ts, whole): its title, status and description as the first message,
// from its reporter, then each comment, oldest first, cut at LONG characters.
export async function thread(id: string): Promise<{ who: string; at: number; text: string }[]> {
  const key = id.slice("jira:".length);
  const t = await call(`issue/${key}`, { fields: "summary,status,description,comment,reporter,created" });
  const f = t.fields;
  return [
    { who: f.reporter?.displayName ?? "someone", at: seconds(f.created),
      text: `${key} ${f.summary} (${f.status?.name ?? "no status"})\n${clip(String(f.description ?? "(no description)").trim())}` },
    ...((f.comment?.comments ?? []) as Record<string, any>[]).map((c) => ({ who: c.author?.displayName ?? "someone", at: seconds(c.updated), text: clip(String(c.body ?? "").trim()) })),
  ];
}

const RECONCILED = 50;

export async function search(jql: string, changed: string[] = []): Promise<{ key: string; title: string; link: string }[]> {
  const found: { key: string; title: string; link: string }[] = [];
  const reconciled = (await Promise.all(changed.slice(-RECONCILED).map((key) => numbers.get(key) ?? numberOf(key)))).filter((n) => n !== null);
  const asked = [["jql", jql], ["fields", "summary"], ["maxResults", "100"], ...reconciled.map((n) => ["reconcileIssues", n])];
  let page: string | undefined;
  do {
    const r = await call("search/jql", page ? [...asked, ["nextPageToken", page]] : asked);
    if (!Array.isArray(r.issues)) throw new Error("Jira’s answer holds no tickets");
    for (const t of r.issues as { key: string; fields?: { summary?: string } }[]) found.push({ key: t.key, title: String(t.fields?.summary ?? ""), link: linkOf(t.key) });
    page = r.isLast ? undefined : r.nextPageToken;
  } while (page);
  return found;
}

const meta = (key: string) => `jira since ${key}`;
const now = () => Math.floor(Date.now() / 1000);

async function seenAt(key: string): Promise<number | null> {
  const r = await sql().query<{ value: string }>("select value from meta where name = $1", [meta(key)]);
  return r.rows[0] ? Number(r.rows[0].value) : null;
}

async function remember(key: string, at: number) {
  await sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [meta(key), String(at)]);
}

async function read(key: string, before: number): Promise<notices.Notice[]> {
  const started = now();
  const ticket = await call(`issue/${key}`, { fields: "summary,status,description,comment", expand: "changelog" });
  const written: notices.Notice[] = [];
  for (const change of changesOf(key, ticket, before - OVERLAP)) {
    const n = { ...change, verdict: null, why: "" } as notices.Notice;
    if (await notices.add(n)) written.push(n);
  }
  await remember(key, started);
  return written;
}

let me: string | null = null;

export const since = (key: string) => remember(key, now());

export async function follow(key: string): Promise<void> {
  await since(key);
  try {
    me ??= String((await call("myself")).accountId);
    await call(`issue/${key}/watchers`, {}, me);
  } catch (e) {
    console.error(`jira: not watching ${key}, ${(e as Error).message}`);
  }
}

export interface Event {
  source: "jira";
  key: string;
}

const listeners = new Set<(keys: string[]) => void>();

export function onEvents(listener: (keys: string[]) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export async function take(events: Event[], followed: Set<string>): Promise<{ written: number; dropped: number }> {
  const keys = [...new Set(events.map((e) => e.key).filter((key) => KEY.test(key ?? "")))];
  if (keys.length) for (const listener of listeners) listener(keys);
  let written = 0, dropped = 0;
  const named = new Map<string, number>();
  for (const { key } of events) {
    if (CONNECT && KEY.test(key ?? "") && followed.has(`jira:${key}`)) named.set(key, (named.get(key) ?? 0) + 1);
    else dropped++;
  }
  let failed: Error | null = null;
  for (const [key, count] of named) {
    try {
      const before = await seenAt(key);
      if (before === null) await remember(key, now());
      else written += (await read(key, before)).length;
    } catch (e) {
      console.error(`jira: ${key} cannot be read, ${(e as Error).message}`);
      if (/answered 40[34]/.test((e as Error).message)) dropped += count;
      else failed = e as Error;
    }
  }
  if (written) console.log(`jira: ${written} new`);
  if (failed) throw failed;
  return { written, dropped };
}

// The tickets followed now, as thread ids; set by main.ts, so that this file reads no chat.
let followed: () => Promise<string[]> = async () => [];
export const followWith = (fn: typeof followed) => { followed = fn; };

// When each of these tickets was last updated. One search; but Jira refuses all of them when one key does not exist, so
// then each is asked alone and the missing one is logged once, not retried in silence.
type Updated = { key: string; fields: { updated: string } };
const missing = new Set<string>();
async function updatedOf(keys: string[]): Promise<Updated[]> {
  const ask = async (list: string[]) => {
    const out: Updated[] = [];
    let page: string | undefined;
    do {
      const r = await call("search/jql", { jql: `key in (${list.join(",")})`, fields: "updated", maxResults: "100", ...(page && { nextPageToken: page }) });
      out.push(...((r.issues ?? []) as Updated[]));
      page = r.isLast === false ? r.nextPageToken : undefined;
    } while (page);
    return out;
  };
  try {
    return await ask(keys);
  } catch (e) {
    if (!/answered 400/.test((e as Error).message)) throw e;
  }
  const out: Updated[] = [];
  for (const k of keys) {
    try {
      out.push(...(await ask([k])));
    } catch (e) {
      if (!missing.has(k)) console.error(`jira: ${k} cannot be read, ${(e as Error).message}`);
      missing.add(k);
    }
  }
  return out;
}

// The followed tickets that moved since desk last looked, each change written as a notice. Returns the ones
// written. A ticket desk cannot read (a key that does not exist, a project the token lacks) is logged once and left.
export async function catchUp(threads: string[]): Promise<notices.Notice[]> {
  const keys = threads.map((t) => t.slice("jira:".length)).filter((k) => KEY.test(k));
  if (!keys.length) return [];
  const started = now();
  const written: notices.Notice[] = [];
  for (const issue of await updatedOf(keys)) {
    const before = await seenAt(issue.key);
    if (before === null) await remember(issue.key, started);
    else if (seconds(issue.fields.updated) > before - OVERLAP) written.push(...(await read(issue.key, before)));
  }
  return written;
}

export async function start(): Promise<void> {
  try {
    const written = await catchUp(await followed());
    if (written.length) console.log(`jira: ${written.length} new`);
  } catch (e) {
    console.error(`jira: ${(e as Error).message}`);
  }
}
