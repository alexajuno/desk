import { expand } from "./config.ts";
import { run } from "./proc.ts";
import * as settings from "./settings.ts";

export type Kind = "pr" | "jira" | "slack";

export interface Item {
  id: string;
  line: string;
  wake: boolean;
  due: number;
  ends?: boolean;
  settles?: boolean;
  push?: { by: string; before: string; after: string };
}

export interface About {
  repo?: string;
  number?: number;
  branch?: string;
  author?: string;
  key?: string;
  channel?: string;
  ts?: string;
  mark?: string;
  name?: string;
}

export interface Follow {
  link: string;
  kind: Kind;
  session: string;
  made: number;
  about: About;
  items: Item[];
}

export interface NewsEvent {
  id: string;
  type: string;
  subject?: string;
  data?: Record<string, any>;
}

export class Refused extends Error {}

export const timing = { delay: 120_000, settle: 600_000, day: 86_400_000, seen: 7 * 86_400_000 };
const MOST = 30;

export function setting(name: string): string {
  const value = settings.value(name);
  return typeof value === "string" ? value.replace(/\/+$/, "") : "";
}

export const NEEDS: Record<Kind, string[]> = {
  pr: ["github.login"],
  jira: ["jira.site", "jira.name"],
  slack: ["slack.site", "slack.command", "slack.name"],
};

export interface Parsed {
  kind: Kind;
  link: string;
  origin: string;
  about: About;
}

export function parse(given: string): Parsed {
  let m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#]\S*)?$/.exec(given);
  if (m) return { kind: "pr", origin: "https://github.com", link: `https://github.com/${m[1]}/${m[2]}/pull/${m[3]}`, about: { repo: `${m[1]}/${m[2]}`, number: Number(m[3]) } };
  m = /^(https?:\/\/[^/\s]+)\/browse\/([A-Za-z][A-Za-z0-9_]*-\d+)\/?(?:[?#]\S*)?$/.exec(given);
  if (m) {
    const key = m[2].toUpperCase();
    return { kind: "jira", origin: m[1], link: `${m[1]}/browse/${key}`, about: { key } };
  }
  m = /^(https?:\/\/[^/\s]+)\/archives\/([A-Z0-9]+)\/p(\d{10})(\d{6})\/?(\?[^#\s]*)?$/.exec(given);
  if (m) {
    const parent = new URLSearchParams(m[5] ?? "").get("thread_ts") ?? "";
    const ts = /^\d{10}\.\d{6}$/.test(parent) ? parent : `${m[3]}.${m[4]}`;
    return { kind: "slack", origin: m[1], link: `${m[1]}/archives/${m[2]}/p${ts.replace(".", "")}`, about: { channel: m[2], ts } };
  }
  throw new Refused(`Not followed: ${given} is not a GitHub pull request, a Jira ticket or a Slack message.`);
}

export function allowed({ kind, origin }: Parsed, given: string) {
  const missing = NEEDS[kind].filter((name) => !setting(name));
  if (missing.length) throw new Refused(`Not followed: set ${missing.join(", ")} in rein’s settings.json.`);
  const site = kind === "jira" ? "jira.site" : kind === "slack" ? "slack.site" : null;
  if (site && setting(site) !== origin) throw new Refused(`Not followed: ${given} is not on ${site}, ${setting(site)}.`);
}

async function json(argv: string[], timeout: number): Promise<any> {
  try {
    const out = await run(argv, { timeout });
    return out.code === 0 ? JSON.parse(out.stdout) : null;
  } catch {
    return null;
  }
}

const pull = (link: string, fields: string) => json(["gh", "pr", "view", link, "--json", fields], 8);

export interface Reply { ts: string; at: string; who: string; text: string; files?: unknown[] }

export const replies = (about: About): Promise<Reply[] | null> =>
  json([expand(setting("slack.command")), "--json", "thread", about.channel!, about.ts!], 60);

const newest = (marks: string[]) => marks.reduce((a, b) => (Number(b) > Number(a) ? b : a));

export async function read({ kind, link, about }: Parsed): Promise<About> {
  if (kind === "pr") {
    const view = await pull(link, "headRefName,state,author");
    if (!view) throw new Refused(`Not followed: gh could not read ${link}.`);
    if (view.state !== "OPEN") throw new Refused(`Not followed: ${link} is ${String(view.state).toLowerCase()} already.`);
    return { ...about, branch: view.headRefName, author: view.author.login };
  }
  if (kind === "slack") {
    const rows = await replies(about);
    if (!rows?.length) throw new Refused(`Not followed: slack.command could not read ${link}.`);
    const words = String(rows[0].text).split(/\s+/).filter(Boolean).join(" ");
    return { ...about, mark: newest(rows.map((r) => r.ts)), name: `${rows[0].who}: ${words.slice(0, 40)}` };
  }
  return about;
}

export const shortName = ({ kind, about }: Follow) => (kind === "pr" ? `${about.repo}#${about.number}` : kind === "jira" ? about.key! : about.name!);

export const nameOf = (f: Follow) => `${{ pr: "github", jira: "jira", slack: "slack thread of" }[f.kind]} ${shortName(f)}`;

export const matches = (f: Follow, type: string, data: Record<string, any>) => {
  if (type.startsWith("jira.issue.")) return f.kind === "jira" && String(data.key ?? "").toUpperCase() === f.about.key;
  return f.kind === "pr" && String(data.repo ?? "").toLowerCase() === f.about.repo!.toLowerCase() && (type === "github.check_suite" || data.number === f.about.number);
};

export const item = (id: string, line: string, more: Partial<Item> = {}): Item => ({ id, line, wake: false, due: Date.now(), ...more });

export type Found = Item | "over" | "nothing" | "unread";

async function check(f: Follow, id: string, data: Record<string, any>): Promise<Found> {
  const failed = data.conclusion === "failed";
  const view = await pull(f.link, "headRefOid,headRefName,title");
  if (!view) return "unread";
  const named = data.pr ? view.title : view.headRefName;
  if (String(named).trim() !== String(data.title ?? "").trim()) return "nothing";
  const sha = String(data.sha ?? ""), head = Boolean(sha) && String(view.headRefOid).startsWith(sha);
  const line = `The ${data.workflow} workflow ${failed ? "failed" : data.conclusion} on ${sha}${head ? "" : " (an older commit)"}, "${data.title}": ${f.link}`;
  return item(id, line, { wake: failed && head });
}

export async function github(f: Follow, { id, type, data = {} }: NewsEvent): Promise<Found> {
  const who = data.sender || "Someone", action = type.replace(/^github\.pull\./, ""), me = setting("github.login");
  if (who === me && !(type === "github.check_suite" && data.conclusion === "failed")) return action === "merged" || action === "closed" ? "over" : "nothing";
  if (type === "github.check_suite") return check(f, id, data);
  const url = data.url || f.link;
  if (action === "comment") return item(id, `${who} commented: ${url}#issuecomment-${data.comment_id}`, { wake: true });
  if (action === "review") {
    const approved = data.verdict === "approved";
    return item(id, `${who} ${approved ? "approved" : "reviewed"} it: ${url}#pullrequestreview-${data.review_id}`, { wake: !approved });
  }
  if (action === "merged" || action === "closed") return item(id, `${who} ${action} it: ${url}`, { wake: true, ends: true });
  if (action === "push") {
    const theirs = f.about.author !== me;
    return item(id, `${who} pushed: ${url}`, { wake: theirs, settles: theirs, due: Date.now() + (theirs ? timing.settle : 0),
      push: { by: who, before: data.before, after: data.after } });
  }
  if (action === "opened") return item(id, `${who} opened it: ${url}`);
  return item(id, `${who}: ${action} on it, such as a review request: ${url}`);
}

const WORDS: Record<string, string> = { comment: "commented on", update: "updated", assign: "assigned", create: "created", generic: "changed" };

export function jira(f: Follow, { id, data = {} }: NewsEvent): Found {
  const who = data.by || "Someone";
  if (who === setting("jira.name")) return "nothing";
  const action = String(data.action);
  const title = String(data.subject ?? "").replace(/^\[JIRA\] (\([^)]*\) )?/, "");
  const line = `${who} ${WORDS[action] ?? `${action} on`} ${f.about.key} "${title}": ${data.url || f.link}`;
  return item(id, line, { wake: ["comment", "assign", "update"].includes(action) });
}

export function slackItem(r: Reply): Item {
  const files = r.files?.length ? ` (files: ${r.files.map(String).join(", ")})` : "";
  return item(r.ts, `${r.at} ${r.who}: ${String(r.text).replaceAll("\n", "\n    ")}${files}`, { wake: true });
}

const plain = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").replaceAll("\t", "    ")
  .replaceAll(/<\/(?=(?:rein|desk)-push)/g, "<\\/");

export function message(f: Follow): string {
  const pushes = f.items.filter((i) => i.push);
  const lines = f.items.flatMap((i) => {
    if (!i.push || pushes.length === 1) return [i.line];
    if (i !== pushes.at(-1)) return [];
    const who = [...new Set(pushes.map((p) => p.push!.by))].join(", ");
    return [`${who} pushed ${pushes.length} times: https://github.com/${f.about.repo}/compare/${pushes[0].push!.before}...${i.push.after}`];
  });
  const older = lines.length - MOST;
  const head = f.kind === "slack" ? `New messages by others, not the user, in ${f.link}` : f.link;
  return plain([head, ...(older > 0 ? [`(${older} older not shown)`] : []), ...lines.slice(-MOST)].join("\n"));
}

export const sender = (who: string) => plain(who).replace(/\n/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
