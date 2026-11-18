// Chats' list, worked out in the app from the frame desk pushes (store/frame.ts), as the Inbox's is (inbox/listing.ts):
// Filter's Kind, Status, Priority, Project, Activity and Agent, and Display's Grouping and Ordering, in the address as
// an issue list's view is (lists/view.ts). Its defaults draw the page as it was before views: Pinned, then Recent, the
// newest first ("valid. proceed", the user, 18 Nov, on the mockup).
import { PRIORITIES, PRIORITY_NAMES, STATE_NAMES, STATES, type State } from "../lib/desk";
import type { ChatRow, FrameData } from "../store/frame";
import type { IssueStore } from "../store/issues";
import type { Field, ViewData } from "./view";

const FILTERS: Record<string, string> = { kind: "Kind", status: "Status", priority: "Priority", project: "Project", activity: "Activity", agent: "Agent" };
const GROUPS: Record<string, string> = { pinned: "Pinned", none: "No grouping", status: "Status", project: "Project", kind: "Kind" };
const ORDERS: Record<string, string> = { created: "Created", active: "Last active", priority: "Priority", title: "Title" };
const DEFAULTS = { group: "pinned", order: "created" };

const KINDS: Record<string, string> = { issue: "Issue chat", chat: "Plain chat", agent: "Agent chat" };
const ACTIVITY: Record<string, string> = { working: "Working", yours: "Your turn", idle: "Idle" };

interface View {
  group: string;
  order: string;
  reverse: boolean;
  filters: Map<string, [boolean, string[]]>; // property: (is not, values)
}

function parse(q: string): View {
  const view: View = { ...DEFAULTS, reverse: false, filters: new Map() };
  for (const [name, value] of new URLSearchParams(q)) {
    if (!value) continue;
    if (name in FILTERS) {
      const values = value.replace(/^not:/, "").split(",").filter(Boolean);
      if (values.length) view.filters.set(name, [value.startsWith("not:"), values]);
    } else if (name === "group" && value in GROUPS) view.group = value;
    else if (name === "order" && value in ORDERS) view.order = value;
    else if (name === "reverse") view.reverse = value === "1";
  }
  return view;
}

// What stays as is in a view's words, as the server's views.ts writes them.
const quote = (value: string) => [...new TextEncoder().encode(value)].map((b) => {
  const c = String.fromCharCode(b);
  return /[A-Za-z0-9_.\-~/,:]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
}).join("");

function query(v: View): string {
  const parts: [string, string][] = [];
  for (const name of Object.keys(FILTERS)) {
    const f = v.filters.get(name);
    if (f) parts.push([name, (f[0] ? "not:" : "") + f[1].join(",")]);
  }
  if (v.group !== DEFAULTS.group) parts.push(["group", v.group]);
  if (v.order !== DEFAULTS.order) parts.push(["order", v.order]);
  if (v.reverse) parts.push(["reverse", "1"]);
  return parts.map(([name, value]) => `${name}=${quote(value)}`).join("&");
}

export interface ChatGroup {
  value: string;
  label: string;
  icon: string | null; // an icon's key, as lists/parts.tsx draws it
  rows: ChatRow[];
}

export interface ChatListing {
  groups: ChatGroup[];
  headed: boolean; // whether the groups show their headers
  hidden: number; // rows the filters hide
  pinned: Set<string>;
  view: ViewData;
  chips: { name: string; label: string; not: boolean; values: [string, string, string][] }[];
}

export function chatListing(store: IssueStore, d: FrameData, q: string): ChatListing {
  const view = parse(q);
  const pinned = new Set(d.pinned.map((c) => c.session));
  const base = [...d.pinned, ...d.chats];
  const issueOf = (c: ChatRow) => (c.issue ? store.bySlug.get(c.issue.slug) : undefined);
  const value = (c: ChatRow, name: string): string => {
    const i = issueOf(c);
    if (name === "kind") return c.issue ? "issue" : c.agent ? "agent" : "chat";
    if (name === "activity") return c.working ? "working" : store.inbox.get(c.session)?.read === null ? "yours" : "idle";
    if (name === "agent") return c.agent ?? "none";
    if (name === "status") return i?.state ?? c.issue?.state ?? "none";
    if (name === "priority") return i?.priority ?? "none";
    return i?.labels?.project ?? "none"; // project
  };
  const label = (name: string, v: string): string => {
    if (name === "kind") return KINDS[v] ?? v;
    if (name === "activity") return ACTIVITY[v] ?? v;
    if (name === "status") return v === "none" ? "No issue" : STATE_NAMES[v as State] ?? v;
    if (name === "priority") return PRIORITY_NAMES[v as keyof typeof PRIORITY_NAMES] ?? v;
    return v === "none" ? `No ${name}` : v;
  };
  const icon = (name: string, v: string | null): string | null => {
    if (name === "status") return v === "none" ? "glyph-none" : `state-${v || "backlog"}`;
    if (name === "priority") return `priority-${v || "high"}`;
    if (name === "activity") return v ? `chat-${v === "yours" ? "waiting" : v === "idle" ? "open" : v}` : "glyph-clock";
    if (v) return null;
    return name === "project" ? "glyph-label" : "glyph-chat";
  };

  const kept = base.filter((c) => [...view.filters].every(([name, [negate, values]]) => values.includes(value(c, name)) !== negate));

  // Ordering: the frame sends them newest first; the rest sort on that, so ties keep it.
  const at = new Map(base.map((c, n) => [c.session, n]));
  const created = (a: ChatRow, b: ChatRow) => at.get(a.session)! - at.get(b.session)!;
  const prio = (c: ChatRow) => PRIORITIES.indexOf(issueOf(c)?.priority ?? "none");
  const cmp: Record<string, (a: ChatRow, b: ChatRow) => number> = {
    created,
    active: (a, b) => (b.active ?? 0) - (a.active ?? 0) || created(a, b),
    priority: (a, b) => prio(a) - prio(b) || created(a, b),
    title: (a, b) => a.title.localeCompare(b.title) || created(a, b),
  };
  const sorted = (rows: ChatRow[]) => {
    const out = [...rows].sort(cmp[view.order]);
    return view.reverse ? out.reverse() : out;
  };

  let groups: ChatGroup[];
  if (view.group === "pinned") {
    // The pinned keep the order they were pinned in unless another ordering is picked, as before.
    const p = kept.filter((c) => pinned.has(c.session));
    groups = [{ value: "pinned", label: "Pinned", icon: null, rows: view.order === "created" && !view.reverse ? p : sorted(p) },
      { value: "recent", label: "Recent", icon: null, rows: sorted(kept.filter((c) => !pinned.has(c.session))) }];
  } else if (view.group === "none") groups = [{ value: "all", label: "", icon: null, rows: sorted(kept) }];
  else {
    const name = view.group, rank = (v: string) => {
      if (name === "status") return v === "none" ? 99 : ["landing", "waiting", "running", "backlog", "done", "dropped"].indexOf(v);
      if (name === "kind") return Object.keys(KINDS).indexOf(v);
      return v === "none" ? 99 : 0;
    };
    const values = [...new Set(kept.map((c) => value(c, name)))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    groups = values.map((v) => ({ value: v, label: label(name, v), icon: name === "status" ? icon(name, v) : null,
      rows: sorted(kept.filter((c) => value(c, name) === v)) }));
  }
  groups = groups.filter((g) => g.rows.length);
  const headed = view.group === "pinned" ? groups.some((g) => g.value === "pinned") : view.group !== "none";

  const valuesOf = (name: string): string[] => {
    if (name === "kind") return Object.keys(KINDS);
    if (name === "activity") return Object.keys(ACTIVITY);
    if (name === "priority") return ["none", "urgent", "high", "medium", "low"];
    if (name === "status") return [...STATES, "none"];
    const found = [...new Set(base.map((c) => value(c, name)))];
    return [...found.filter((v) => v !== "none").sort(), ...(found.includes("none") ? ["none"] : [])];
  };
  const chips = [...view.filters].map(([name, [negate, values]]) => ({ name, label: FILTERS[name], not: negate,
    values: values.map((v) => [v, label(name, v), icon(name, v)] as [string, string, string]) }));
  const fields = Object.entries(FILTERS).map(([name, title]) => {
    const values = valuesOf(name);
    for (const v of view.filters.get(name)?.[1] ?? []) if (!values.includes(v)) values.push(v);
    return { name, label: title, icon: icon(name, null), values: values.map((v) => ({
      value: v, label: label(name, v), icon: icon(name, v), count: base.filter((c) => value(c, name) === v).length,
    })) } as Field;
  });
  const filters: ViewData["filters"] = {};
  for (const [name, [negate, values]] of view.filters) filters[name] = { not: negate, values };
  return { groups, headed, hidden: base.length - kept.length, pinned, chips, view: {
    query: query(view), defaults: DEFAULTS, default: view.group === DEFAULTS.group && view.order === DEFAULTS.order && !view.reverse,
    keep: [], noun: "chat", display: [{ key: "group", label: "Grouping", options: GROUPS }, { key: "order", label: "Ordering", options: ORDERS }],
    switches: [], reversible: true, fields, filters, group: view.group, order: view.order, reverse: view.reverse,
  } };
}
