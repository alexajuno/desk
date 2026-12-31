import { computed } from "mobx";
import type { State, Status } from "../lib/rein";
import { catalog } from "../search/chats";
import { frame } from "../store/frame";
import { issues, type Chat, type InboxRow } from "../store/issues";
import { ui } from "../store/ui";

export interface AgentRow {
  key: string; // the chat's id
  session: string;
  title: string;
  project: string | null;
  status: Status;
  unread: boolean;
  news: string | null;
  waits: boolean;
  waitingOn: string | null;
  at: number;
}

export const STATUSES: Status[] = ["review", "running", "backlog", "waiting", "done", "dropped"];

const seconds = (at: string | null | undefined) => (at ? Date.parse(at) / 1000 || 0 : 0);

function standing(c: Chat, asks: boolean, busy: Set<string>): Status {
  const painted = ui.overrides.get(c.session)?.state as State | undefined;
  if (painted && painted !== c.state) return painted === "running" ? "review" : painted;
  if (busy.has(c.session)) return "running";
  return asks || c.state === "running" ? "review" : c.state;
}

const known = computed(() => new Map(catalog.rows.map((c) => [c.id, c])));

const UNTITLED = new Set(["New chat", "Chat"]);

// None for a chat nobody wrote in, which has no title yet, nor for a done one with nothing left to open: no issue went
// into it, and Claude Code has deleted its transcript.
function rowOfChat(c: Chat, r: InboxRow | undefined, busy: Set<string>): AgentRow | null {
  const listed = known.get().get(c.session);
  const title = c.named ?? (c.bare && !UNTITLED.has(c.title) ? c.title : null) ?? listed?.title ?? r?.title;
  if (!title || !(listed || r || c.issue || c.state !== "done")) return null;
  const unread = r?.read === null, waits = !!r?.waits;
  const status = standing(c, waits, busy);
  return {
    key: c.id, session: c.session, title, project: c.labels?.project ?? null, status,
    unread, news: r?.id ?? null, waits, waitingOn: status === "waiting" ? c.waiting_on ?? null : null, at: Math.max(listed?.moved ?? 0, r?.at ?? 0) || seconds(c.updated) || seconds(c.created),
  };
}

function allRows(): AgentRow[] {
  const busy = new Set((frame.data?.sessions ?? []).filter((s) => s.turn).map((s) => s.session)), news = new Map<string, InboxRow>();
  for (const r of issues.inbox.values()) if (!r.gone && r.session) news.set(r.session, r);
  const rows: AgentRow[] = [];
  for (const c of issues.chats.values()) {
    const row = !c.lead && !c.deleted && rowOfChat(c, news.get(c.session), busy);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || b.at - a.at);
}

const rows = computed(allRows);
const bySession = computed(() => new Map(rows.get().map((r) => [r.session, r])));

export const agentRows = () => rows.get();
export const rowOfSession = (session: string | null | undefined): AgentRow | undefined => bySession.get().get(session ?? "");
// Where an issue stands: as its chat does, when it has one.
export const statusOf = (slug: string): Status | undefined => rowOfSession(issues.sessionOf(slug))?.status ?? issues.bySlug.get(slug)?.state;

export const countOf = (status: Status) => rows.get().filter((r) => r.status === status).length;
