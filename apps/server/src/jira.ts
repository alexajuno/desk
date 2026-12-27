// A Jira ticket whose link a chat holds, the thread jira:<KEY> (threads.ts, idOf): desk reads it, and searches for the
// extensions.
//
// Nothing here logs the Atlassian API token or a ticket's text, or keeps either outside this process's memory.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as settings from "./settings.ts";

const site = () => String(settings.value("jira.site") ?? "").replace(/\/+$/, "");
export const linkOf = (key: string) => `${site()}/browse/${key}`;
const LONG = 3000; // characters of one message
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

async function call(path: string, params: Record<string, string> = {}): Promise<Record<string, any>> {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${site()}/rest/api/2/${path}?${new URLSearchParams(params)}`, {
      headers: { authorization: await login(), accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
    });
    if (r.status === 401 && tries === 0) {
      auth = null; // the token may have been renewed: read it again once
      continue;
    }
    if (!r.ok) throw new Error(`Jira answered ${r.status} on ${path.split("/").slice(0, 2).join("/").replace(/-\d+$/, "-…")}`);
    return (await r.json()) as Record<string, any>;
  }
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const clip = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s);

// ---- A ticket, whole

// Whether a ticket exists and the token can read it, for attaching it to a chat (threads.ts, idOf).
export async function exists(key: string): Promise<boolean> {
  try {
    await call(`issue/${key}`, { fields: "summary" });
    return true;
  } catch (e) {
    if (/answered 40[04]/.test((e as Error).message)) return false;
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

export async function search(jql: string): Promise<{ key: string; title: string; link: string }[]> {
  const found: { key: string; title: string; link: string }[] = [];
  let page: string | undefined;
  do {
    const r = await call("search/jql", { jql, fields: "summary", maxResults: "100", ...(page && { nextPageToken: page }) });
    if (!Array.isArray(r.issues)) throw new Error("Jira’s answer holds no tickets");
    for (const t of r.issues as { key: string; fields?: { summary?: string } }[]) found.push({ key: t.key, title: String(t.fields?.summary ?? ""), link: linkOf(t.key) });
    page = r.isLast ? undefined : r.nextPageToken;
  } while (page);
  return found;
}
