// The company's event log: each change desk makes that an agent of the user's company owns, written in the same write
// as the change, and each minute the owner woken with what it has not seen, through a Haiku gate. Until 12 Nov muse's
// bin/company-watch diffed desk's database every 5 minutes for this; "why do we ned company-watch for 5 mins again?",
// "okay. just build everything the right way pls" (the user, 12 Nov). The clocks (a target passed, a due date near, a
// project quiet) stay muse's, once a day, as does sorting the user's words by team; the desk issue "Make the company of
// agents visible in desk", step 3, and muse's handbook (~/projects/muse/company/handbook.md).
//
// A topic is who owns it: project:<slug>, its PO; team:<slug>, its team lead; company, the chief of staff. Each topic
// has a cursor, the last event its owner was woken with or skipped past, so that an event wakes it once.
import { type Db, sql } from "./db.ts";
import { PORT, TEST } from "./config.ts";
import * as store from "./issues.ts";
import { run } from "./proc.ts";
import * as roster from "./roster.ts";

export interface Event { id: number; at: string; topic: string; kind: string; ref: string | null; line: string }

const DESK = `http://127.0.0.1:${PORT}`;
const EVERY = 60_000;
const SETTLE = 60; // seconds a topic's newest event waits, so that a burst (a landing, a split into sub-issues) wakes once
const OWNER: Record<string, string> = { project: "po", team: "team-lead", company: "chief-of-staff" };
const COMPANY_TEAM = "muse"; // whose brief the chief of staff is judged by: muse, the company's own, as company-watch read it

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

export async function cursors() {
  return (await sql().query<{ topic: string; seen: number; at: string | null; gate: string | null }>("select * from event_cursors order by topic")).rows;
}

// --- waking -------------------------------------------------------------------------------------------------------------

// The owner's brief: its project's or team's description, the company's team's for the chief of staff.
async function briefOf(topic: string): Promise<string> {
  const [kind, slug] = topic.split(":");
  const table = kind === "project" ? "projects" : "teams";
  const r = await sql().query<{ body: string | null }>(`select body from ${table} where slug = $1`, [slug ?? COMPANY_TEAM]);
  return (r.rows[0]?.body ?? "").trim();
}

// Haiku, as company-watch asked it: does any of this need the owner now? Torn, or failed, it wakes.
const GATE = "You are the gate in front of an agent of the user's company. It costs money to wake. Read its brief and the events, and say " +
  "wake when any of them may need it to act or decide now: something moved that its brief cares about, a date at risk, finished work " +
  "left open, the user's feedback, another agent's question. Say skip when they are routine or already handled. Judge against the " +
  "brief, not by a number of days. When torn, wake.";
const SCHEMA = { type: "object", properties: { wake: { type: "boolean" }, why: { type: "string" } }, required: ["wake", "why"] };

async function gate(owner: string, brief: string, lines: string[]): Promise<{ wake: boolean; why: string }> {
  const prompt = `Agent: ${owner}\n\nIts brief:\n${brief || "(none written yet, so judge on the events alone)"}\n\nEvents:\n${lines.map((l) => `- ${l}`).join("\n")}`;
  try {
    const ran = await run(["claude", "-p", "--model", "haiku", "--tools", "", "--no-session-persistence", "--strict-mcp-config",
      "--disable-slash-commands", "--system-prompt", GATE, "--output-format", "json", "--json-schema", JSON.stringify(SCHEMA)],
    { input: prompt, cwd: "/tmp", timeout: 120 });
    const got = JSON.parse(ran.stdout).structured_output ?? {};
    return { wake: got.wake !== false, why: String(got.why ?? "") };
  } catch (error) {
    return { wake: true, why: `the gate failed (${(error as Error).message.slice(0, 120)}), so it wakes` };
  }
}

// One round: each topic whose newest event has settled, its owner woken with what it has not seen, or skipped past.
export async function round(): Promise<{ topic: string; woke: boolean; why: string }[]> {
  const pending = (await sql().query<{ topic: string; last: number; newest: string }>(
    `select e.topic, max(e.id) as last, max(e.at) as newest from events e left join event_cursors c on c.topic = e.topic
     where e.id > coalesce(c.seen, 0) group by e.topic`)).rows;
  const settled = pending.filter((p) => Date.now() - Date.parse(p.newest) >= SETTLE * 1000);
  const out = [];
  for (const p of settled) {
    const seen = (await sql().query<{ seen: number }>("select seen from event_cursors where topic = $1", [p.topic])).rows[0]?.seen ?? 0;
    const lines = (await list(Number(seen), p.topic)).filter((e) => e.id <= Number(p.last)).map((e) => e.line);
    const [kind, slug] = p.topic.split(":");
    const owner = OWNER[kind!], subject = slug ?? "company", agent = owner ? roster.find(owner) : null;
    const judged = agent ? await gate(`${owner} of ${subject}`, await briefOf(p.topic), lines) : { wake: false, why: `no agent ${owner}` };
    if (judged.wake && agent && !TEST) await wake(agent, kind!, subject, lines, judged.why);
    await sql().query(
      `insert into event_cursors (topic, seen, at, gate) values ($1, $2, $3, $4)
       on conflict (topic) do update set seen = excluded.seen, at = excluded.at, gate = excluded.gate`,
      [p.topic, Number(p.last), now(), `${judged.wake ? "wake" : "skip"}: ${judged.why}`]);
    out.push({ topic: p.topic, woke: judged.wake, why: judged.why });
  }
  return out;
}

async function wake(agent: roster.Agent, kind: string, subject: string, lines: string[], why: string) {
  const what = kind === "project" ? `the project ${subject} (${DESK}/project/${subject})` : kind === "team" ? `the team ${subject} (${DESK}/team/${subject})` : "the company";
  const message = `You are woken for ${what}. These happened; read what they point at, act by your standing orders, and reply with ` +
    `what the user must decide, or one line when nothing needs anything.\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\nThe gate woke you because: ${why}`;
  const chats = await import("./chats.ts");
  await chats.push(agent, message, `${agent.name} · ${subject}`);
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

export function start() {
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const r of await round()) console.log(`events: ${r.topic} ${r.woke ? "woke" : "skipped"}${TEST ? " (a test desk wakes no one)" : ""}: ${r.why}`);
    } catch (error) {
      console.error(`events: ${(error as Error).message}`);
    } finally {
      busy = false;
    }
  }, EVERY);
}

export function stop() {
  if (timer) clearInterval(timer);
}
