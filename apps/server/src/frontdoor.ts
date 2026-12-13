import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import * as chats from "./chats.ts";
import { HOME } from "./config.ts";
import * as inbox from "./inbox.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as land from "./land.ts";
import { advance, chatTitle, notifications } from "./pages.ts";
import * as pins from "./pins.ts";
import { run } from "./proc.ts";
import { turnNow } from "./teammates.ts";
import * as turns from "./turns.ts";

export type Need = "waiting" | "replied" | "approve" | "working" | "idle";

export interface Member {
  session: string;
  url: string;
  title: string;
  issue: { id: string; state: Issue["state"] } | null;
  need: Need;
  line: string;
  at: number | null;
}

export interface Row extends Member {
  lead: string | null;
  agent: string | null;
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

const AGENT = "front-door";
const NEEDS = new Set<Need>(["waiting", "replied", "approve"]);
const LATER = join(process.env.XDG_DATA_HOME || join(HOME, ".local", "share"), "later");

const firstLine = (text: string) => {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !/^(```|~~~|---|\|?\s*:?-{3})/.test(l)) ?? "";
  return line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^(#{1,6}|>|[-*+]|\d+\.)\s+/, "").slice(0, 240);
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

export async function started(chat: chats.Chat) {
  if (chat.agent === AGENT) await pins.set(chat.session, true);
}

function frontDoor(): chats.Chat | null {
  const own = chats.agentChats().filter((c) => c.agent === AGENT && c.session && !c.lead && !c.deleted)
    .sort((a, b) => b.created.localeCompare(a.created));
  const pinned = new Set(pins.all());
  return own.find((c) => pinned.has(c.session)) ?? own[0] ?? null;
}

async function cards(all: Map<string, Issue>, door: chats.Chat | null): Promise<{ needs: Row[]; working: Row[] }> {
  const rows = new Map((await notifications(all)).filter((r) => r.session && r.gone === null).map((r) => [r.session!, r]));
  const open = new Map(turns.open().map((r) => [r.id, r]));

  const card = (chat: chats.Chat, lead: chats.Chat | null): Row | null => {
    const issue = (chat.issue && all.get(chat.issue)) || null;
    const row = chat.lead ? undefined : rows.get(chat.session);
    const agents = open.get(chat.session)?.agents ?? 0;
    const working = turns.working(chat.session) || agents > 0;
    const approve = !chat.lead && issue && chats.sessionOfIssue(issue.slug) === chat.session && land.approvable(issue);
    const need: Need = row ? (row.waits ? "waiting" : "replied") : working ? "working" : approve ? "approve" : "idle";
    if (need === "idle") return null;
    const turn = turnNow(chat);
    const main = issue && !chat.lead && chats.sessionOfIssue(issue.slug) === chat.session;
    const above = (lead?.issue && all.get(lead.issue)) || null;
    const shown = above ?? issue;
    return {
      session: chat.session,
      url: main ? `/issue/${issue.slug}` : `/sessions/${chat.session}`,
      title: chat.lead ? chat.teammate! : chat.id === door?.id ? "Front door" : issue ? issue.title : chatTitle(chat),
      agent: chat.agent ?? null,
      lead: !lead ? null : lead.id === door?.id ? "Front door" : above ? store.idOf(above) : chatTitle(lead),
      issue: shown ? { id: store.idOf(shown), state: shown.state } : null,
      need,
      line: lineOf(need, turn, row, agents),
      at: need === "working" ? (turn.since ?? 0) / 1000 || null : row ? row.at : turns.ended(chat.session),
    };
  };

  const had = new Set<string>();
  const kept = chats.agentChats().filter((c) => {
    if (!c.session || had.has(c.session)) return false;
    had.add(c.session);
    const issue = c.issue ? all.get(c.issue) : undefined;
    return !c.deleted || Boolean(issue && chats.AT_WORK.has(issue.state));
  });
  const leads = new Map(kept.filter((c) => !c.lead).map((c) => [c.id, c]));
  const found = kept.flatMap((chat) => {
    const lead = chat.lead ? leads.get(chat.lead) : null;
    if (lead === undefined) return [];
    return card(chat, lead) ?? [];
  });

  const first = (row: Row) => Number(row.session === door?.session) * 2 + Number(row.need === "waiting");
  const latest = (a: Row, b: Row) => first(b) - first(a) || (b.at ?? 0) - (a.at ?? 0);
  return {
    needs: found.filter((c) => NEEDS.has(c.need)).sort(latest),
    working: found.filter((c) => c.need === "working").sort(latest),
  };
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
        url: issue ? `/issue/${issue.slug}` : agent ? `/agent/${encodeURIComponent(agent)}` : "/front-door",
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

export async function frontDoorPage() {
  const all = await advance(await store.shown());
  const door = frontDoor();
  const [work, later] = [await cards(all, door), await scheduled(all)];
  return { door: door?.session ?? null, ...work, later };
}
