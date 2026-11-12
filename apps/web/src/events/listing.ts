// The Events page's list (/events), worked out in the app from the log the server sends (pages.ts, eventsPage), as the
// Inbox's is (inbox/listing.ts): Filter's Team, Role and Kind in the address's words (lists/view.ts), each with how many
// events have it. Newest first, as the server sends them.
import type { Field, ViewData } from "../lists/view";
import type { IssueStore } from "../store/issues";

export interface EventRow {
  id: number;
  at: string;
  at_short: string;
  kind: string;
  role: string;
  team: string | null;
  subject: string;
  href: string | null;
  line: string;
}

const FILTERS: Record<string, string> = { team: "Team", role: "Role", kind: "Kind" };
const ICONS: Record<string, string> = { team: "glyph-team", role: "glyph-chat", kind: "glyph-steps" };

export const ROLE_NAMES: Record<string, string> = { po: "PO", "team-lead": "Team lead", "chief-of-staff": "Chief of staff" };
export const KIND_NAMES: Record<string, string> = {
  "issue.filed": "Issue filed", "issue.state": "Issue moved", "project.done": "Project at 100%", "project.created": "Project created",
  "project.status": "Project status moved", "team.created": "Team created", "team.state": "Team archived or back", "team.brief": "Team brief changed",
};

// The view in the address's words; what it does not know is left out.
function parse(q: string): Map<string, [boolean, string[]]> {
  const filters = new Map<string, [boolean, string[]]>();
  for (const [name, value] of new URLSearchParams(q)) {
    const values = name in FILTERS ? value.replace(/^not:/, "").split(",").filter(Boolean) : [];
    if (values.length) filters.set(name, [value.startsWith("not:"), values]);
  }
  return filters;
}

// What stays as is in a view's words, as views.ts writes them.
const quote = (value: string) => [...new TextEncoder().encode(value)].map((b) => {
  const c = String.fromCharCode(b);
  return /[A-Za-z0-9_.\-~/,:]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
}).join("");

// An event's value of one filter, as the address writes it: the company's events, which no team owns, have team "none".
const valueOf = (e: EventRow, name: string) => (name === "team" ? e.team ?? "none" : name === "role" ? e.role : e.kind);

function labelOf(store: IssueStore, name: string, v: string): string {
  if (name === "role") return ROLE_NAMES[v] ?? v;
  if (name === "kind") return KIND_NAMES[v] ?? v;
  return v === "none" ? "No team" : store.teams.get(v)?.title ?? v;
}

export interface Listing {
  rows: EventRow[];
  view: ViewData;
  chips: { name: string; label: string; not: boolean; values: [string, string, string][] }[];
}

export function listing(store: IssueStore, all: EventRow[], q: string): Listing {
  const filters = parse(q);
  const rows = all.filter((e) => [...filters].every(([name, [negate, values]]) => values.includes(valueOf(e, name)) !== negate));
  const fields = Object.entries(FILTERS).map(([name, label]) => {
    const found = [...new Set(all.map((e) => valueOf(e, name)))];
    for (const v of filters.get(name)?.[1] ?? []) if (!found.includes(v)) found.push(v);
    found.sort((a, b) => labelOf(store, name, a).localeCompare(labelOf(store, name, b)));
    return { name, label, icon: ICONS[name], values: found.map((v) => ({
      value: v, label: labelOf(store, name, v), icon: "", count: all.filter((e) => valueOf(e, name) === v).length,
    })) } as Field;
  });
  const parts: [string, string][] = [];
  for (const name of Object.keys(FILTERS)) {
    const f = filters.get(name);
    if (f) parts.push([name, (f[0] ? "not:" : "") + f[1].join(",")]);
  }
  const chips = [...filters].map(([name, [negate, values]]) => ({ name, label: FILTERS[name], not: negate,
    values: values.map((v) => [v, labelOf(store, name, v), name === "team" ? ICONS.team : ""] as [string, string, string]) }));
  const state: ViewData["filters"] = {};
  for (const [name, [negate, values]] of filters) state[name] = { not: negate, values };
  return { rows, chips, view: {
    query: parts.map(([name, value]) => `${name}=${quote(value)}`).join("&"), defaults: {}, default: true, keep: [], noun: "event",
    display: [], switches: [], reversible: false, fields, filters: state, group: "none", order: "newest", reverse: false,
  } };
}
