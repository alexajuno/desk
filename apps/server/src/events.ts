// The company's event log: each change desk makes that an agent of the user's company owns, written in the same write
// as the change. desk only records and serves it (GET /api/events); waking the owner, its gate, grouping and retries
// are muse's subscriber's, so that one gate wakes an owner once: desk's own minute loop and Haiku gate left on 12 Nov,
// as the chief of staff agreed with the muse lead (the desk issue "Take the Haiku gate and wake loop off
// feat/agent-chats"). The clocks (a target passed, a due date near, a project quiet) stay muse's, once a day.
//
// A topic is who owns it: project:<slug>, its PO; team:<slug>, its team lead; company, the chief of staff.
import { type Db, sql } from "./db.ts";
import { PORT } from "./config.ts";
import * as store from "./issues.ts";

export interface Event { id: number; at: string; topic: string; kind: string; ref: string | null; line: string }

const DESK = `http://127.0.0.1:${PORT}`;

const now = () => store.now();

// --- writing, inside the write that makes the change -----------------------------------------------------------------

export const add = (tx: Db, topic: string, kind: string, ref: string | null, line: string) =>
  tx.query("insert into events (at, topic, kind, ref, line) values ($1, $2, $3, $4, $5)", [now(), topic, kind, ref, line]);

const OPEN = new Set(["triage", "backlog", "running", "waiting", "review", "landing"]);

// An issue saved (issues.ts, saveIn): filed, or moved to another state, for the PO of its project, else the team lead
// of its team; and its project come to 100% while In progress.
export async function issueSaved(tx: Db, i: { slug: string; title: string; state: string; team: string | null; project: string | null }, had?: { state: string }) {
  const topic = i.project ? `project:${i.project}` : i.team ? `team:${i.team}` : null;
  if (!topic) return;
  const link = `“${i.title}” (${DESK}/issue/${i.slug})`;
  if (!had && OPEN.has(i.state)) await add(tx, topic, "issue.filed", i.slug, `issue filed${i.project ? "" : " with no project"}: ${link}, ${i.state}`);
  if (!had || had.state === i.state) return;
  await add(tx, topic, "issue.state", i.slug, `issue moved ${had.state} → ${i.state}: ${link}`);
  if (!i.project || i.state !== "done") return;
  const p = (await tx.query<{ status: string }>("select status from projects where slug = $1", [i.project])).rows[0];
  const left = (await tx.query<{ n: number }>("select count(*) as n from issues where project = $1 and deleted_at is null and state not in ('done', 'dropped')", [i.project])).rows[0];
  if (p?.status === "started" && Number(left?.n) === 0) await add(tx, topic, "project.done", i.project, "the project is at 100% and still In progress");
}

// A project saved (projects.ts, saveIn): created, for its team's lead; its status moved, for its PO.
export async function projectSaved(tx: Db, p: { slug: string; title: string; status: string; team: string | null }, was?: { status: string }) {
  const link = `“${p.title}” (${DESK}/project/${p.slug})`;
  if (!was && p.team) await add(tx, `team:${p.team}`, "project.created", p.slug, `project created: ${link}, ${p.status}`);
  if (was && was.status !== p.status) await add(tx, `project:${p.slug}`, "project.status", p.slug, `project ${link} moved ${was.status} → ${p.status}`);
}

// A team saved (teams.ts, saveIn): created, archived or back, or its brief changed, for the chief of staff.
export async function teamSaved(tx: Db, t: { slug: string; title: string; state: string; body: string }, had?: { state: string; body: string }) {
  const link = `“${t.title}” (${DESK}/team/${t.slug})`;
  if (!had) await add(tx, "company", "team.created", t.slug, `team created: ${link}`);
  else if (had.state !== t.state) await add(tx, "company", "team.state", t.slug, `team ${link} ${t.state === "archived" ? "archived" : "back from the archive"}`);
  if (had && (had.body ?? "").trim() !== t.body.trim()) await add(tx, "company", "team.brief", t.slug, `team ${link}'s brief ${t.body ? "changed" : "removed"}`);
}

// --- reading -----------------------------------------------------------------------------------------------------------

// The events after an id, of one topic or all, oldest first (GET /api/events).
export async function list(after = 0, topic = "", limit = 200): Promise<Event[]> {
  const r = await sql().query<Event>(
    `select id, at, topic, kind, ref, line from events where id > $1${topic ? " and topic = $2" : ""} order by id limit ${Math.min(limit, 1000)}`,
    topic ? [after, topic] : [after]);
  return r.rows.map((e) => ({ ...e, id: Number(e.id) }));
}

// The newest events, newest first, for the Events page (pages.ts, eventsPage).
export async function recent(limit = 500): Promise<Event[]> {
  const r = await sql().query<Event>(`select id, at, topic, kind, ref, line from events order by id desc limit ${Math.min(limit, 2000)}`);
  return r.rows.map((e) => ({ ...e, id: Number(e.id) }));
}
