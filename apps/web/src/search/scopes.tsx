import type { ReactNode } from "react";
import { type AgentRow, LISTED, STATUSES } from "../agents/listing";
import { fold, STATUS_NAMES, type Status } from "../lib/desk";
import { GLYPH, StateIcon } from "../ui/icons";

export interface Scope { kind: "status" | "project"; value: string; name: string; also: string[] }

const ALSO: Partial<Record<Status, string[]>> = {
  review: ["review", "unread"], running: ["progress", "working", "running"], todo: ["to do", "to-do"], backlog: ["notes"], waiting: ["paused"], done: ["closed", "finished"], dropped: ["canceled", "cancelled"],
};

const statusScopes: Scope[] = STATUSES.map((status) => ({ kind: "status", value: status, name: STATUS_NAMES[status], also: ALSO[status] ?? [] }));

export const scopeKey = (s: Scope) => `${s.kind}:${s.value}`;
export const scopeIcon = (s: Scope, size = 14): ReactNode => (s.kind === "status" ? <StateIcon state={s.value as Status} size={size} /> : GLYPH.label);

export function inScopes(rows: AgentRow[], scopes: Scope[]): AgentRow[] {
  const wanted = (kind: Scope["kind"]) => new Set(scopes.filter((s) => s.kind === kind).map((s) => s.value));
  const status = wanted("status"), project = wanted("project");
  return rows.filter((r) => (!status.size || status.has(r.status)) && (!project.size || project.has(r.project ?? "")));
}

export const closed = (scopes: Scope[]) => scopes.some((s) => s.value === "done" || s.value === "dropped");

export interface Offer { scope: Scope; rest: string; count: number }

export function offerFor(query: string, rows: AgentRow[], taken: Scope[]): Offer | null {
  const text = query.trimEnd(), held = new Set(taken.map(scopeKey));
  if (!text || text.startsWith(">")) return null;
  const projects = new Map<string, number>();
  for (const r of rows) if (r.project) projects.set(r.project, (projects.get(r.project) ?? 0) + 1);
  const all = [...statusScopes, ...[...projects].sort((a, b) => b[1] - a[1]).map(([value]): Scope => ({ kind: "project", value, name: value, also: value.split("-").slice(1) }))]
    .filter((s) => !held.has(scopeKey(s)));
  const starts = [0, ...[...text.matchAll(/\s+/g)].map((m) => m.index + m[0].length)];
  for (const start of starts) {
    const typed = fold(text.slice(start));
    if (typed.length < 2) continue;
    const named = (s: Scope) => [s.name, ...s.also].map(fold);
    const found = all.find((s) => named(s).includes(typed)) ?? all.find((s) => fold(s.name).startsWith(typed)) ?? all.find((s) => named(s).some((n) => n.startsWith(typed)));
    if (!found) continue;
    const scopes = [...taken, found], count = inScopes(rows, scopes).filter((r) => closed(scopes) || LISTED.includes(r.status)).length;
    if (count) return { scope: found, rest: text.slice(0, start).trimEnd(), count };
  }
  return null;
}
