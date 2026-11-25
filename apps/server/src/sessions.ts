// Claude Code's sessions on this laptop (ported from desk/sessions.py): the corner's history menu, which finds any of them
// and opens it in desk's panel.
//
// Claude Code keeps each session as a transcript, ~/.claude/projects/<the folder it ran in, as a name>/<session>.jsonl,
// one JSON event per line, written as it runs. desk keeps one row per transcript with only what the list shows, saved
// in CACHE, and reads each file again only from where it stopped (on 15 Oct the first scan read 1,662 transcripts in
// 4.0 s into 1 MB of cache, and after it a load took 10 ms). The cache has the same shape as the Python's.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import * as harness from "./harness/session.ts";
import { DATA_DIR, expand, HOME, PORT } from "./config.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as sessiontext from "./sessiontext.ts";
import * as transcripts from "./transcript.ts";
import * as uploads from "./uploads.ts";
import { ago } from "./when.ts";

export const PROJECTS = join(HOME, ".claude", "projects");
// A test desk keeps its own, as it lists its forks.
const CACHE = join(HOME, ".cache", "desk", PORT === 8790 ? "sessions.json" : `sessions-${PORT}.json`); // each desk its own

interface TableRow {
  id: string;
  path: string;
  read_to: number;
  moved?: number;
  born?: number; // when its transcript was written first, in seconds
  cwd?: string;
  kind?: string;
  first_prompt?: string;
  custom_title?: string;
  agent_name?: string;
  ai_title?: string;
  last_prompt?: string;
}

const table = new Map<string, TableRow>();

// What the user typed in a user event, on one line: not a tool's result, nor a slash command's own lines
// ("<command-name>"), nor what desk pushed ("<desk-push ...>"), nor the thread a chat from an Inbox row carries.
export function promptOf(event: { message?: { content?: unknown } }): string {
  let content = event.message?.content;
  if (Array.isArray(content)) content = content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
  const text = uploads.split(String(content ?? "").replace(transcripts.THREAD, "")).text.split(/\s+/).filter(Boolean).join(" "); // without the files' paths, nor a thread's block
  return text.startsWith("<") ? "" : text;
}

const textOf = (event: { message?: { content?: unknown } }) => [...promptOf(event)].slice(0, 300).join("");

// Read the transcript from where the row stopped, up to its last whole line; a line Claude Code is still writing is
// read next time.
function readRow(row: TableRow) {
  row.read_to = transcripts.eachLine(row.path, row.read_to, statSync(row.path).size, (line) => {
    // Most lines are tool calls and replies; parse only those that may carry what a row keeps.
    if (line.includes('"type":"user"')) {
      if ("first_prompt" in row && "cwd" in row) return;
    } else if (!['-title"', '"agent-name"', '"last-prompt"'].some((mark) => line.includes(mark))) return;
    let event;
    try {
      event = JSON.parse(line.toString("utf8"));
    } catch {
      return; // a line cut short when its session was killed mid-write
    }
    const kind = event.type;
    if (kind === "user") {
      row.cwd ??= event.cwd;
      row.kind ??= event.entrypoint === "sdk-cli" ? "script" : event.sessionKind === "bg" ? "background" : "terminal";
      if (!("first_prompt" in row) && !event.isMeta) {
        const text = textOf(event);
        if (text) row.first_prompt = text;
      }
    } else if (kind === "custom-title") row.custom_title = event.customTitle;
    else if (kind === "agent-name") row.agent_name = event.agentName;
    else if (kind === "ai-title") row.ai_title = event.aiTitle;
    else if (kind === "last-prompt") row.last_prompt = [...String(event.lastPrompt ?? "").split(/\s+/).filter(Boolean).join(" ")].slice(0, 300).join("");
  });
}

// Where a session's talk stands, from its transcript alone, open or closed: when the user last wrote, a message typed
// in its chat or one desk sent for them, such as Approve's (both carry "origin": {"kind": "human"}), and when its last
// reply ended ("stop_reason": "end_turn"). Read from where it stopped, as the table is; a chat desk moved writes on in
// its new folder's file, which is read from its start.
interface Talk { path: string; read: number; prompted: number | null; replied: number | null }
const talks = new Map<string, Talk>();

function talk(session: string): Talk | null {
  const path = transcripts.pathOf(session);
  if (!path) return null;
  const t = talks.get(session) ?? { path, read: 0, prompted: null, replied: null };
  talks.set(session, t);
  if (t.path !== path || statSync(path).size < t.read) [t.path, t.read] = [path, 0];
  t.read = transcripts.eachLine(path, t.read, statSync(path).size, (line) => {
    const human = line.includes('"origin":{"kind":"human"}');
    if (!human && !line.includes('"stop_reason":"end_turn"')) return;
    let event;
    try {
      event = JSON.parse(line.toString("utf8"));
    } catch {
      return;
    }
    if (!event.timestamp) return;
    const when = new Date(event.timestamp).getTime() / 1000;
    if (human && event.type === "user" && !event.isMeta && textOf(event)) t.prompted = when;
    else if (event.type === "assistant" && event.message?.stop_reason === "end_turn") t.replied = when;
  });
  return t;
}

// When the user last wrote to the session, and when its last reply ended, in seconds.
export const prompted = (session: string): number | null => talk(session)?.prompted ?? null;
export const replied = (session: string): number | null => talk(session)?.replied ?? null;

// A turn writes to its transcript at each step; one silent this long stopped short of its reply (killed by a reboot,
// or the host stopped under it). A long Bash call runs at most 10 minutes, Claude Code's own limit.
const QUIET = 15 * 60_000;

// Whether the session works on your last message: no reply has ended since, and its transcript moved in the last
// QUIET. Its transcript alone says so, so a chat the host closed, or one never started, is not working.
export function working(session: string): boolean {
  const t = talk(session);
  if (!t?.prompted || (t.replied ?? 0) >= t.prompted) return false;
  return Date.now() - statSync(t.path).mtimeMs < QUIET;
}

// The table as the last look found it, for a second. The frame asks for every chat's title in one go, and those asks
// share one look at the transcripts rather than taking one each: on 25 Oct a frame took about 90 looks of 5 ms, 0.45 s
// that held up every page load. A second rather than while the code that asked still runs, since the frame asks again
// past an await, and each look lists the 1,800 transcripts, 3 MB of memory (8 Nov).
const LOOK_FOR = 1000;
let looked: Map<string, TableRow> | null = null;

// The table goes to CACHE at most once a minute: a live chat's transcript grows at every look, and writing 1 MB at each
// took the frame 6 MB of memory twice over (8 Nov). A start after a stop reads again at most the minute it missed.
const SAVE_EVERY = 60_000;
let unsaved = false, savedAt = 0;

// The session table, brought up to date with the transcripts.
export function refresh(): Map<string, TableRow> {
  if (looked) return looked;
  if (!table.size && existsSync(CACHE)) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, TableRow>)) table.set(k, v);
    } catch {
      // a cache cut short: build it again
    }
  }
  const seen = new Set<string>();
  let changed = false;
  for (const dir of existsSync(PROJECTS) ? readdirSync(PROJECTS) : []) {
    let names: string[];
    try {
      names = readdirSync(join(PROJECTS, dir));
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".jsonl")) continue;
      const path = join(PROJECTS, dir, name), sid = name.slice(0, -6);
      let stat;
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      seen.add(sid);
      let row = table.get(sid);
      const born = (stat.birthtimeMs || stat.mtimeMs) / 1000;
      if (row && row.born === undefined) [row.born, changed] = [born, true]; // a row from before born was kept
      if (row && row.path === path && row.read_to === stat.size) continue;
      // new, written anew, or moved with its chat to another folder's transcripts, where the cached path no longer is
      if (!row || row.path !== path || stat.size < row.read_to) {
        row = { id: sid, path, read_to: 0, born };
        table.set(sid, row);
      }
      readRow(row);
      row.moved = stat.mtimeMs / 1000;
      changed = true;
    }
  }
  for (const sid of [...table.keys()]) if (!seen.has(sid)) { table.delete(sid); changed = true; }
  unsaved ||= changed;
  if (unsaved && Date.now() - savedAt > SAVE_EVERY) {
    mkdirSync(dirname(CACHE), { recursive: true });
    const temp = CACHE.replace(/\.json$/, ".tmp");
    writeFileSync(temp, JSON.stringify(Object.fromEntries(table)), "utf8");
    renameSync(temp, CACHE);
    [unsaved, savedAt] = [false, Date.now()];
  }
  looked = new Map(table);
  setTimeout(() => { looked = null; }, LOOK_FOR).unref();
  return looked;
}

// --- what the corner's history and the sidebar show -------------------------------------------------------------------

// A rename first; then Claude Code's own title; then the title of the issue it works; then the first thing typed. The
// name `-n` gave a session at its start comes last, since desk names its own that way.
export function title(row: TableRow, i: Issue | null = null): string {
  const custom = row.custom_title;
  if (custom && custom !== row.agent_name) return custom;
  return row.ai_title || i?.title || row.first_prompt || custom || "Untitled session";
}

// desk names each session it starts in the host, which keeps the name as the session's title: a chat "desk chat 17 Oct
// 19:24", an issue's its title cut short. Its issue's whole title, or what was first said in it, reads better. A chat
// the user retitled goes by their title, unless it works an issue, which names it.
function shown(row: TableRow, i: Issue | null, desks: boolean): string {
  const named = i ? "" : chats.namedOf(row.id);
  return named || (desks || i ? i?.title || row.ai_title || row.first_prompt || title(row) : title(row));
}

// The session's title as the list shows it, or nothing when it has no transcript yet.
export function titleOf(sid: string): string {
  const row = refresh().get(sid);
  return row ? title(row) : "";
}

// A desk chat's title, as the list shows it: the user's own, Claude Code's, or what was first said in it; nothing before
// that.
export function chatTitleOf(sid: string): string {
  const row = refresh().get(sid);
  return chats.namedOf(sid) || (row ? row.ai_title || row.first_prompt || "" : "");
}

// The folder, short: "desk" for ~/projects/desk, and for desk's data, where its own chats start; "~" for home.
export function folder(cwd: string | undefined): string {
  if (!cwd) return "";
  const path = expand(cwd).replace(/\/+$/, "") || "/";
  if (path === HOME) return "~";
  if (path === DATA_DIR) return "desk";
  if (!path.startsWith(`${HOME}/`)) return cwd;
  return path.slice(HOME.length + 1).replace(/^projects\//, "");
}

// Where a session stands, from its row in `claude agents --json --all`: working while a turn runs, waiting while it asks
// you something (blocked), open while its process lives, closed otherwise.
export function state(live: agents.Row): string {
  if (live.status === "busy") return "working";
  if (live.pid) return live.status === "waiting" || live.state === "blocked" ? "waiting" : "open";
  return "closed";
}

// The issue each session works, by session id: its chat's.
async function issuesBySession(): Promise<Map<string, Issue>> {
  const everything = await store.loadAll();
  const found = new Map<string, Issue>();
  for (const chat of chats.agentChats()) if (chat.issue && everything.has(chat.issue)) found.set(chat.session, everything.get(chat.issue)!);
  return found;
}

// Every prompt of every session into the search's table (sessiontext.ts), from where the last look stopped.
export const index = () => sessiontext.readIn([...refresh().values()]);

// The sessions, those in progress first, then the one that moved last first ("we should prioritize latest and in
// progress chats/issues", the user, 29 Oct): in progress while a reply is being written, a question waits on you, or its
// issue is In progress. With a query, only those it finds (sessiontext.ts). A chat the user deleted is left out, and so
// is a run nobody talked to: `claude -p`'s and background ones (the time-logger, the skill-updater, bench), and tests
// in /tmp. desk's own chats and those typed in a terminal stay ("it's valid to be accountable", the user, 31 Oct).
export async function rows(query = "") {
  const t = refresh(), issues = await issuesBySession(), live = await agents.live(), movedTo = await harness.movedTo();
  const desks = new Map(chats.agentChats().map((c) => [c.session, c]));
  const deleted = new Set(chats.agentChats().filter((c) => c.deleted).map((c) => c.session)); // out of sight (chats.ts, remove)
  const run = (row: TableRow) => row.kind === "script" || row.kind === "background" || /^\/tmp(\/|$)/.test(row.cwd ?? "");
  let found: { id: string; title: string; folder: string; moved: Date; created: Date; state: string; busy: boolean; issue: Issue | null;
    agent: string | null; automation: string | null }[] = [];
  for (const row of t.values()) {
    if (deleted.has(row.id) || (!desks.has(row.id) && run(row))) continue;
    const sid = row.id, i = issues.get(sid) ?? null, now = state(live.get(sid) ?? {});
    const chat = desks.get(sid);
    found.push({ id: sid, title: shown(row, i, !!chat), folder: folder(i?.folder || movedTo.get(sid) || chat?.cwd || row.cwd), moved: new Date((row.moved ?? 0) * 1000),
      created: new Date((row.born ?? row.moved ?? 0) * 1000), state: now, busy: now === "working" || now === "waiting" || i?.state === "running", issue: i,
      agent: chat?.agent || null, automation: chat?.automation || null });
  }
  // A search finds a session by what the menu shows of it, its issue too, and by its prompts: both kept up to date here.
  const titled = sessiontext.titled(found.map((r) => [r.id, [r.title, r.issue && `${r.issue.slug} ${r.issue.title}`, r.folder].filter(Boolean).join(" ")]));
  const read = sessiontext.readIn([...t.values()]);
  let words: string[] | null = null;
  if (query.trim()) {
    await Promise.all([titled, read]);
    const hit = await sessiontext.find(query);
    if (hit) [found, words] = [found.filter((r) => hit.sessions.has(r.id)), hit.words];
  }
  return { found: found.sort((a, b) => Number(b.busy) - Number(a.busy) || b.moved.getTime() - a.moved.getTime()), words };
}

// --- opening one -----------------------------------------------------------------------------------------------------

// Ctrl Shift O and New session: an agent chat in desk's panel. One nobody has written in yet is reused, on Preferences'
// model and effort (chats.renew), so empty chats never pile up and none is ever removed: desk's reaper used to remove
// them, and on 17 Oct a restart, which forgot the open panels, took one while the user wrote its first message ("Its
// folder is gone").
export async function newSession(): Promise<chats.Chat> {
  const empty = chats.agentChats().find((c) => !c.deleted && chats.empty(c));
  return empty ? chats.renew(empty) : chats.newChat();
}

// A chat as rows() finds it.
export type Found = Awaited<ReturnType<typeof rows>>["found"][number];

const oneForEachIssue = (found: Found[]) => {
  const issued = new Set<string>();
  return found.filter((r) => !r.issue || (!issued.has(r.issue.slug) && !!issued.add(r.issue.slug)));
};

// Every chat search lists, in its order, with no more than a row needs: the browser searches their titles itself as
// each key is typed (the app's search/chats.ts).
export async function catalog() {
  const { found } = await rows();
  return oneForEachIssue(found).map((r) => ({ id: r.id, title: r.title, folder: r.folder, age: ago(r.moved), issue: r.issue && { slug: r.issue.slug, state: r.issue.state } }));
}

// Search's chats (pages.ts, searchPage): those rows() finds that `keep` keeps (by its filters, fields.ts), one for each
// issue, the first in rows' order; those whose title holds every word first, then those found by what was typed in them
// ("a match in the title or in what you typed ranks first", step 1.3). How many, and the first `limit`, their words marked.
export async function search(query: string, keep: (r: Found) => boolean, limit: number) {
  const { found, words } = await rows(query);
  let kept = oneForEachIssue(found.filter(keep));
  if (words) {
    const titled = await sessiontext.inTitle(words, kept.map((r) => [r.id, r.title]));
    kept = [...kept.filter((r) => titled.has(r.id)), ...kept.filter((r) => !titled.has(r.id))];
  }
  const first = kept.slice(0, limit);
  const marks = words ? await sessiontext.marked(words, first.map((r) => [r.id, r.title])) : new Map<string, sessiontext.Marked>();
  return { count: kept.length, hits: first.map((r) => ({ ...r, age: ago(r.moved), ...marks.get(r.id) })) };
}
