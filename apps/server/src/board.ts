import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import * as chats from "./chats.ts";
import { HOME } from "./config.ts";
import * as inbox from "./inbox.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as land from "./land.ts";
import { advance, chatTitle, notifications } from "./pages.ts";
import { run } from "./proc.ts";
import { turnNow } from "./teammates.ts";
import * as turns from "./turns.ts";

export type Need = "waiting" | "replied" | "approve" | "working" | "done" | "idle";

export interface Member {
  session: string;
  url: string;
  title: string;
  issue: { id: string; state: Issue["state"] } | null;
  need: Need;
  line: string;
  at: number | null;
}

export interface Family {
  lead: Member;
  mates: Member[];
}

export interface Job {
  name: string;
  line: string;
  url: string;
  issue: { id: string; state: Issue["state"] } | null;
  agent: string | null;
  next: number | null;
  repeats: string | null;
}

const DAY = 86400;
const NEEDS = new Set<Need>(["waiting", "replied", "approve"]);
const LATER = join(process.env.XDG_DATA_HOME || join(HOME, ".local", "share"), "later");

const firstLine = (text: string) => {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !/^(```|~~~|---|\|?\s*:?-{3})/.test(l)) ?? "";
  return line.replace(/^(#{1,6}|>|[-*+]|\d+\.)\s+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").slice(0, 240);
};

function lineOf(need: Need, turn: ReturnType<typeof turnNow>, row: inbox.Row | undefined, agents: number): string {
  if (need === "working") {
    if (turn.working) return turn.step ?? "Thinking";
    return `${agents} background agent${agents === 1 ? "" : "s"}`;
  }
  if (need === "waiting") return row?.why === "landing stuck" ? "Stopped before the work landed" : "Asks to allow a tool";
  if (row?.source) return row.says;
  return firstLine(turn.text ?? "");
}

async function families(all: Map<string, Issue>): Promise<{ needs: Family[]; working: Family[]; done: Family[] }> {
  const rows = new Map((await notifications(all)).filter((r) => r.session && r.gone === null).map((r) => [r.session!, r]));
  const open = new Map(turns.open().map((r) => [r.id, r]));
  const now = Date.now() / 1000;

  const member = (chat: chats.Chat): Member => {
    const issue = (chat.issue && all.get(chat.issue)) || null;
    const row = chat.lead ? undefined : rows.get(chat.session);
    const agents = open.get(chat.session)?.agents ?? 0;
    const working = turns.working(chat.session) || agents > 0;
    const ended = turns.ended(chat.session);
    const approve = !chat.lead && issue && chats.sessionOfIssue(issue.slug) === chat.session && land.approvable(issue);
    const need: Need = row ? (row.waits ? "waiting" : "replied") : working ? "working" : approve ? "approve"
      : ended && now - ended < DAY ? "done" : "idle";
    const turn = need === "idle" ? null : turnNow(chat);
    const since = need === "working" ? (turn!.since ?? 0) / 1000 || null : row ? row.at : ended;
    const main = issue && !chat.lead && chats.sessionOfIssue(issue.slug) === chat.session;
    return {
      session: chat.session,
      url: main ? `/issue/${issue.slug}` : `/sessions/${chat.session}`,
      title: chat.lead ? chat.teammate! : issue ? issue.title : chatTitle(chat),
      issue: !chat.lead && issue ? { id: store.idOf(issue), state: issue.state } : null,
      need,
      line: turn ? lineOf(need, turn, row, agents) : "",
      at: since,
    };
  };

  const found = new Map<string, Family>(), had = new Set<string>();
  const kept = chats.agentChats().filter((c) => {
    if (!c.session || had.has(c.session)) return false;
    had.add(c.session);
    const issue = c.issue ? all.get(c.issue) : undefined;
    return !c.deleted || Boolean(issue && chats.AT_WORK.has(issue.state));
  });
  const leads = new Map(kept.filter((c) => !c.lead).map((c) => [c.id, c]));
  const mates = kept.filter((c) => c.lead).sort((a, b) => a.created.localeCompare(b.created));
  const familyOf = (chat: chats.Chat, lead: Member) => {
    let family = found.get(chat.id);
    if (!family) found.set(chat.id, (family = { lead, mates: [] }));
    return family;
  };
  for (const chat of leads.values()) {
    const lead = member(chat);
    if (lead.need !== "idle") familyOf(chat, lead);
  }
  for (const chat of mates) {
    const lead = leads.get(chat.lead!);
    if (!lead) continue;
    const mate = member(chat);
    if (mate.need !== "idle") familyOf(lead, found.get(lead.id)?.lead ?? member(lead)).mates.push(mate);
  }

  const groups = { needs: [] as Family[], working: [] as Family[], done: [] as Family[] };
  for (const family of found.values()) {
    const needs = [family.lead, ...family.mates].map((m) => m.need);
    groups[needs.some((n) => NEEDS.has(n)) ? "needs" : needs.includes("working") ? "working" : "done"].push(family);
  }
  const latest = (f: Family) => Math.max(...[f.lead, ...f.mates].map((m) => m.at ?? 0));
  const waits = (f: Family) => Number(f.lead.need === "waiting");
  for (const group of Object.values(groups)) group.sort((a, b) => waits(b) - waits(a) || latest(b) - latest(a));
  return groups;
}

async function nextRuns(): Promise<Map<string, number>> {
  try {
    const ran = await run(["systemctl", "--user", "list-timers", "later-*", "--all", "--output=json"], { timeout: 5 });
    if (ran.code !== 0) return new Map();
    const timers = JSON.parse(ran.stdout) as { unit: string; next: number | null }[];
    return new Map(timers.filter((t) => t.next).map((t) => [t.unit.replace(/^later-|\.timer$/g, ""), t.next! / 1e6]));
  } catch {
    return new Map();
  }
}

async function scheduled(all: Map<string, Issue>): Promise<Job[]> {
  let names: string[];
  try {
    names = (await readdir(LATER)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  if (!names.length) return [];
  const next = await nextRuns();
  const byId = new Map([...all.values()].map((i) => [store.idOf(i), i]));
  const jobs: Job[] = [];
  for (const file of names) {
    try {
      const job = JSON.parse(await readFile(join(LATER, file), "utf8"));
      const name = file.slice(0, -".json".length);
      const issue = byId.get(job.target?.issue) ?? null;
      const agent = typeof job.target?.agent === "string" ? job.target.agent : null;
      jobs.push({
        name,
        line: firstLine(String(job.message ?? "")) || name,
        url: issue ? `/issue/${issue.slug}` : agent ? `/agent/${encodeURIComponent(agent)}` : "/board",
        issue: issue ? { id: store.idOf(issue), state: issue.state } : null,
        agent,
        next: next.get(name) ?? null,
        repeats: job.every ? String(job.at) : null,
      });
    } catch {
      continue;
    }
  }
  return jobs.sort((a, b) => (a.next ?? 0) - (b.next ?? 0));
}

export async function boardPage() {
  const all = await advance(await store.shown());
  const [groups, jobs] = [await families(all), await scheduled(all)];
  return { ...groups, scheduled: jobs };
}
