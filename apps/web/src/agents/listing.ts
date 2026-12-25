import { computed } from "mobx";
import type { State, Status } from "../lib/desk";
import { frame } from "../store/frame";
import { issues, type InboxRow, type Issue } from "../store/issues";
import { ui } from "../store/ui";

export interface AgentRow {
  key: string;
  slug: string | null;
  session: string | null;
  title: string;
  project: string | null;
  status: Status;
  unread: boolean;
  news: string | null;
  approve: boolean;
  waits: boolean;
  due: string | null;
  at: number;
}

export const LISTED: Status[] = ["review", "running", "todo", "backlog", "waiting"];
export const STATUSES: Status[] = [...LISTED, "done", "dropped"];

const seconds = (at: string | null | undefined) => (at ? Date.parse(at) / 1000 || 0 : 0);

export function dueText(due: string): string {
  const at = new Date(due.includes("T") ? due : `${due}T00:00`), time = due.split("T")[1];
  if (at.toDateString() === new Date().toDateString()) return time ?? "Today";
  return at.toLocaleDateString("en-US", { day: "numeric", month: "short" });
}

const AFTER: Partial<Record<Status, (a: AgentRow, b: AgentRow) => number>> = {
  review: (a, b) => Number(b.unread) - Number(a.unread),
  todo: (a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"),
};

function standing(i: Issue, session: string | null, unread: boolean, busy: Set<string>): Status {
  const painted = ui.overrides.get(i.slug)?.state as State | undefined;
  if (painted && painted !== i.state) return painted === "landing" ? "review" : painted;
  if (session && busy.has(session)) return "running";
  if (!session && i.state === "backlog") return i.due || i.labels?.kind === "todo" ? "todo" : "backlog";
  return unread || i.state === "running" || i.state === "landing" ? "review" : i.state;
}

function allRows(): AgentRow[] {
  const news = new Map<string, InboxRow>(), busy = new Set((frame.data?.sessions ?? []).map((s) => s.session));
  for (const r of issues.inbox.values()) if (!r.gone && (news.get(r.slug)?.at ?? 0) < r.at) news.set(r.slug, r);
  const rows: AgentRow[] = [];
  for (const i of issues.bySlug.values()) {
    const r = news.get(i.slug), session = r?.session ?? issues.sessionOf(i.slug) ?? null, unread = r?.read === null;
    const status = standing(i, session, unread, busy);
    rows.push({
      key: i.slug, slug: i.slug, session, title: i.title, project: i.labels?.project ?? null, status, unread, news: r?.id ?? null, approve: r?.kind === "review", waits: !!r?.waits, due: i.due,
      at: (status === "waiting" && seconds(i.waiting_since)) || r?.at || seconds(i.created),
    });
  }
  for (const r of news.values()) {
    if (r.issue || (!r.session && !r.waits)) continue;
    const unread = r.read === null, status = r.session && busy.has(r.session) ? "running" : unread || r.waits ? "review" : null;
    if (status) rows.push({ key: r.slug, slug: null, session: r.session, title: r.title, project: null, status, unread, news: r.id, approve: false, waits: r.waits, due: null, at: r.at });
  }
  return rows.sort((a, b) => b.at - a.at);
}

const rows = computed(allRows);
const bySlug = computed(() => new Map(rows.get().map((r) => [r.key, r])));

export const agentRows = () => rows.get();
export const rowOf = (slug: string): AgentRow | undefined => bySlug.get().get(slug);
export const statusOf = (slug: string): Status | undefined => rowOf(slug)?.status;

export function grouped(some: AgentRow[], statuses = LISTED): [Status, AgentRow[]][] {
  return statuses.map((status): [Status, AgentRow[]] => {
    const its = some.filter((r) => r.status === status), order = AFTER[status];
    return [status, order ? its.sort(order) : its];
  }).filter(([, its]) => its.length);
}

export const countOf = (status: Status) => rows.get().filter((r) => r.status === status).length;
