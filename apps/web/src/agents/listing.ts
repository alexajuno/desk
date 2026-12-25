import { computed } from "mobx";
import type { State, Status } from "../lib/desk";
import { catalog } from "../search/chats";
import { frame } from "../store/frame";
import { issues, type Chat, type InboxRow, type Issue } from "../store/issues";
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

export const STATUSES: Status[] = ["review", "running", "todo", "backlog", "waiting", "done", "dropped"];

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

const known = computed(() => {
  const bySession = new Map(catalog.rows.map((c) => [c.id, c])), byIssue = new Map(catalog.rows.flatMap((c) => (c.issue ? [[c.issue.slug, c] as const] : [])));
  return { bySession, byIssue };
});

function bareRow(c: Chat, r: InboxRow | undefined, busy: Set<string>): AgentRow | null {
  const listed = known.get().bySession.get(c.session), title = listed?.title ?? r?.title;
  if (!title) return null;
  const unread = r?.read === null, waits = !!r?.waits;
  return {
    key: c.id, slug: null, session: c.session, title, project: null, status: busy.has(c.session) ? "running" : unread || waits ? "review" : "done",
    unread, news: r?.id ?? null, approve: false, waits, due: null, at: Math.max(listed?.moved ?? 0, r?.at ?? 0),
  };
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
      at: Math.max(known.get().byIssue.get(i.slug)?.moved ?? 0, r?.at ?? 0) || Number(i.updated) || seconds(i.created),
    });
  }
  for (const c of issues.chats.values()) {
    const row = !c.issue && !c.lead && !c.deleted && bareRow(c, news.get(c.id), busy);
    if (row) rows.push(row);
  }
  for (const r of news.values()) {
    if (!r.issue && !r.session && r.waits) rows.push({ key: r.slug, slug: null, session: null, title: r.title, project: null, status: "review", unread: r.read === null, news: r.id, approve: false, waits: true, due: null, at: r.at });
  }
  return rows.sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || b.at - a.at);
}

const rows = computed(allRows);
const bySlug = computed(() => new Map(rows.get().map((r) => [r.key, r])));
const bySession = computed(() => new Map(rows.get().map((r) => [r.session, r])));

export const agentRows = () => rows.get();
export const rowOf = (slug: string): AgentRow | undefined => bySlug.get().get(slug);
export const rowOfSession = (session: string): AgentRow | undefined => bySession.get().get(session);
export const statusOf = (slug: string): Status | undefined => rowOf(slug)?.status;

export function grouped(some: AgentRow[]): [Status, AgentRow[]][] {
  return STATUSES.map((status): [Status, AgentRow[]] => {
    const its = some.filter((r) => r.status === status), order = AFTER[status];
    return [status, order ? its.sort(order) : its];
  }).filter(([, its]) => its.length);
}

export const countOf = (status: Status) => rows.get().filter((r) => r.status === status).length;
