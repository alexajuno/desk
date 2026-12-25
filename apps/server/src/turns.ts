// What each session does now, as the session host tells desk: whether the host holds its process, whether a turn runs,
// how many questions wait on the user, when the user last wrote to it and when it last replied. "when agent changes
// sth, it calls api, not edit file and desk fetches from file later" (the user, 19 Oct): the host (host.ts) keeps a
// WebSocket open to desk's /api/host and says each change on it the moment it happens, and desk keeps it in the
// sessions table, which the Inbox, the sidebar and the issues' moves read (pages.ts), rather than Claude Code's
// transcripts and `claude agents`, asked again every 5 s.
//
//     {"type": "hello", "version": "<v>", "sessions": [<state>, ...]}    first, on every connect: each session the host holds
//     {"type": "session", ...<state>}                  one changed; "open": false once its process ended
//
// Its hello also says the version of its code (none from a host before 2 Nov).
//
// A <state> is {id, open, working, prompted, replied, ended, cost, tokens}, its times in ms, null while the host
// has seen none; cost and tokens are what the session has spent so far, Claude Code's running totals from its last
// turn's result (host.ts, spentOf), null too until a turn of its process ended, and absent from a host before 3 Nov.
// More than one host runs while one of older code drains beside the newest (hosted.ts), each on its own socket, and desk
// keeps the sessions each holds, from its hello and its words since. A socket closing says that host is gone, and every
// process it held with it. A session moving to the newest says closed on one socket and open on the other, in either
// order: the closed is skipped while another host holds it. A desk that restarts, as on every landing, misses nothing:
// each host connects again within a second and says everything anew.
//
// A host of code from before 19 Oct said nothing. While one ran, and in the moment after desk starts, before the hosts'
// hellos, desk reads as it did before, from the transcripts (sessions.ts) and the hosts' lists, and looks again every
// few seconds, since nothing tells it (lookWhileOlder). On 19 Oct 8790's host had run since the night before.
import { statSync } from "node:fs";
import type { WebSocket } from "ws";
import * as chats from "./chats.ts";
import * as db from "./db.ts";
import * as hosted from "./hosted.ts";
import * as sessions from "./sessions.ts";
import * as threads from "./threads.ts";
import * as sudo from "./sudo.ts";
import * as transcript from "./transcript.ts";

interface Row {
  id: string;
  open: boolean;
  working: boolean;
  asks: number;
  prompted: number | null; // in seconds, as pages.ts counts
  replied: number | null;
  ended: number | null;
  cost: number | null; // dollars spent so far, as Claude Code counts them
  tokens: number | null; // tokens its model calls read so far
  updated: number;
}

interface State {
  id: string;
  open: boolean;
  working: boolean;
  prompted: number | null; // in ms, as the host sends it
  replied: number | null;
  ended: number | null;
  asks?: number; // always 0 from a host of this code, which asks the user nothing
  cost?: number | null;
  tokens?: number | null;
  tasks?: number;
  compacting?: boolean;
}

// The table, as desk last wrote it: desk is its one writer, so the copy here is what the table holds.
const rows = new Map<string, Row>();
const tasks = new Map<string, number | null>();
// A host of this code tells desk: the table is current. False while an older host runs, until a host says hello.
let reporting = false;
// Each host's socket, with what it said: the version of its code (null from a host before 2 Nov), and the sessions
// it holds now.
interface Link {
  version: string | null;
  holds: Set<string>;
}
const links = new Map<WebSocket, Link>(); // in the order they said hello
// Every host's word in one queue: a session moving says closed on one socket and open on another.
let heard = Promise.resolve();
let stopping = false;
const listeners = new Set<Listener>();

const COLUMNS = "id, open, working, asks, prompted, replied, ended, cost, tokens, updated";

// The sessions that changed, or null when every one may have, as when the host first says hello; and those of them
// whose turn ended, so that what they wrote beside their issue is read again.
type Listener = (sessions: string[] | null, ended: string[], compacted: string[]) => void;

// Each change, as the host says it: sync.ts sends the frame and the open chats again, and the test desks' line looks (pool.ts).
export function onChange(fn: Listener) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function changed(sessions: string[] | null, ended: string[] = [], compacted: string[] = []) {
  for (const fn of listeners) fn(sessions, ended, compacted);
}

// --- reading -----------------------------------------------------------------------------------------------------------

export const reports = () => reporting;

let awaitingHello = false;
export const knows = () => reporting || awaitingHello;

// The socket of the host holding the session, else the newest's, where it starts on its next message.
function linkOf(session: string): WebSocket | null {
  const open = [...links].filter(([ws]) => ws.readyState === ws.OPEN), version = hosted.version();
  return (open.find(([, l]) => l.holds.has(session)) ?? open.find(([, l]) => l.version === version) ?? open.at(-1))?.[0] ?? null;
}

// Whether a host other than the one on this socket holds the session.
const elsewhere = (ws: WebSocket, session: string) => [...links].some(([w, l]) => w !== ws && l.holds.has(session));

// Whether a turn of the session runs now.
export function working(session: string): boolean {
  if (!knows()) return sessions.working(session);
  const r = rows.get(session);
  return Boolean(r?.open && r.working);
}

const busy = (session: string) => working(session) || Boolean(knows() && rows.get(session)?.open && tasks.get(session));

export function running(session: string): boolean {
  if (busy(session)) return true;
  const lead = chats.agentChatOf(session);
  return Boolean(lead && !lead.lead && chats.teammatesOf(lead.id).some((m) => m.session && busy(m.session)));
}

// When the user last wrote to the session, and when its last reply ended, in seconds.
export const prompted = (session: string): number | null => (knows() ? rows.get(session)?.prompted ?? null : sessions.prompted(session));
export const replied = (session: string): number | null => (knows() ? rows.get(session)?.replied ?? null : sessions.replied(session));

// Whether the session ever had a turn, by the table alone, which holds it after Claude Code has deleted the transcript.
export const talked = (session: string) => Boolean(rows.get(session)?.prompted || rows.get(session)?.replied);

// When the session's last turn ended, however it ended. A transcript tells only the user's prompts and the replies,
// whose latest stands in for it.
export function ended(session: string): number | null {
  if (knows()) return rows.get(session)?.ended ?? null;
  const asked = sessions.prompted(session);
  return asked === null ? null : Math.max(asked, sessions.replied(session) ?? 0);
}

export function lastTurn(session: string): number | null {
  const r = rows.get(session);
  return Math.max(r?.prompted ?? 0, r?.replied ?? 0, r?.ended ?? 0) || null;
}

// What the session has spent so far, as its host last heard it: dollars and tokens read, Claude Code's running totals.
// Null while no turn of it ended on a host of this code since desk kept them.
export function spent(session: string): { cost: number; tokens: number } | null {
  const r = reporting ? rows.get(session) : undefined;
  return r?.cost == null ? null : { cost: r.cost, tokens: r.tokens ?? 0 };
}

// The sessions waiting on the user now.
export async function asking(): Promise<Set<string>> {
  return new Set([...sudo.sessions(), ...(knows() ? [...rows.values()].filter((r) => r.open && r.asks).map((r) => r.id) : [])]);
}

// The sessions a host holds now; none until a host has said hello.
export const open = (): (Pick<Row, "id" | "working" | "prompted"> & { tasks: number | null })[] =>
  reporting ? [...rows.values()].filter((r) => r.open).map(({ id, working, prompted }) => ({ id, working, prompted, tasks: tasks.get(id) ?? null })) : [];

// Whether a host holds the session's process now.
export const hosting =async (session: string): Promise<boolean> => (reporting ? Boolean(rows.get(session)?.open) : Boolean(await hosted.holds(session)));

// --- writing -----------------------------------------------------------------------------------------------------------

const seconds = (ms: number | null) => (ms === null ? null : ms / 1000);

// The host's word for a session. Its times only move on: a host that has not yet seen the session's prompt or reply,
// as one that just resumed it, leaves the table's. What it spent is taken as said, since a /clear starts it again, and
// left as it was by a host that has seen no turn of it end.
// The later of the time the table has and the one the host sent, either of which may be missing.
const later = (c: string) => `case when excluded.${c} is null or sessions.${c} >= excluded.${c} then coalesce(sessions.${c}, excluded.${c}) else excluded.${c} end`;
async function upsert(tx: db.Db, s: State): Promise<Row> {
  return (await tx.query<Row>(`insert into sessions (id, open, working, asks, prompted, replied, ended, cost, tokens, updated)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    on conflict (id) do update set open = excluded.open, working = excluded.working, asks = excluded.asks,
      prompted = ${later("prompted")}, replied = ${later("replied")}, ended = ${later("ended")}, cost = coalesce(excluded.cost, sessions.cost),
      tokens = coalesce(excluded.tokens, sessions.tokens), updated = excluded.updated
    returning ${COLUMNS}`, [s.id, s.open, s.open && s.working && !s.compacting, s.open ? s.asks ?? 0 : 0, seconds(s.prompted), seconds(s.replied), seconds(s.ended),
    s.cost ?? null, s.tokens ?? null, Date.now() / 1000])).rows[0];
}

const compacting = new Set<string>();

function heardCompactions(states: State[]): string[] {
  const over = states.filter((s) => compacting.has(s.id) && !s.compacting && !s.working).map((s) => s.id);
  for (const s of states) {
    if (s.compacting) compacting.add(s.id);
    else compacting.delete(s.id);
  }
  return over;
}

const heardTasks = (states: State[]) => { for (const s of states) tasks.set(s.id, s.open ? s.tasks ?? null : 0); };

async function upsertAll(tx: db.Db, states: State[]): Promise<Row[]> {
  const written: Row[] = [];
  for (const s of states) written.push(await upsert(tx, s));
  return written;
}

// Those whose process is gone: a turn that ran ended with it. Every open one but those excepted, or only those named.
const CLOSE = "update sessions set open = false, working = false, asks = 0, ended = case when working then $2 else ended end, updated = $2 where open and";
const closeAll = (tx: db.Db, except: string[] = []) => tx.query<Row>(`${CLOSE} not (id = any($1)) returning ${COLUMNS}`, [except, Date.now() / 1000]);
const closeOnly = (tx: db.Db, ids: string[]) => tx.query<Row>(`${CLOSE} id = any($1) returning ${COLUMNS}`, [ids, Date.now() / 1000]);

// Keep what a write returned; a chat whose turn started or ended moved now (chats.ts), and the listeners are told.
function kept(written: Row[], compacted: string[] = []) {
  const ended: string[] = [];
  for (const r of written) {
    const was = rows.get(r.id)?.working ?? false;
    if (was !== r.working) chats.moved(r.id);
    if (was && !r.working) ended.push(r.id);
    if (!r.open) tasks.delete(r.id);
    rows.set(r.id, r);
  }
  if (written.length) changed(written.map((r) => r.id), ended, compacted);
}

// The sessions desk keeps, issues' and chats', that ran where no host of this code told desk, such as an older host
// before it gave way, or a terminal: their prompts and replies are read in from their transcripts, which changed since
// the table last heard of them. On a fresh table, that is every one, once.
async function catchUp() {
  const ids = new Set<string>();
  for (const chat of chats.agentChats()) if (chat.session) ids.add(chat.session);
  const behind: State[] = [];
  for (const id of ids) {
    const r = rows.get(id);
    if (r?.open) continue; // the host says it
    const path = transcript.pathAsListed(id);
    if (!path) continue;
    let moved: number;
    try {
      moved = statSync(path).mtimeMs / 1000;
    } catch {
      continue;
    }
    if (r && moved <= r.updated) continue;
    const ms = (t: number | null) => (t === null ? null : t * 1000);
    const asked = sessions.prompted(id), said = sessions.replied(id);
    behind.push({ id, open: false, working: false, asks: 0, prompted: ms(asked), replied: ms(said), ended: ms(asked === null ? null : Math.max(asked, said ?? 0)) });
  }
  if (behind.length) kept(await db.write((tx) => upsertAll(tx, behind)));
}

// Until a host says hello, desk looks again at every session every few seconds, as it did before the host told it: the
// listeners read the transcripts then (sessions.ts). The first hello ends it.
const OLDER_LOOK = 5000; // ms
let older: NodeJS.Timeout | null = null;
const lookWhileOlder = () => {
  awaitingHello = true;
  older ??= setInterval(() => {
    awaitingHello = false;
    changed(null);
  }, OLDER_LOOK);
};

async function hello(ws: WebSocket, version: string | undefined, states: State[]) {
  links.set(ws, { version: version ?? null, holds: new Set(states.map((s) => s.id)) });
  // Those no host holds now ended while desk was away. Every host's, not this one's alone: when desk starts, each host
  // says hello on its own, and the others' sessions would show closed for a moment, as a turn's end.
  const held = new Set([...[...links.values()].flatMap((l) => [...l.holds]), ...(await hosted.sessions(true)).map((r) => r.id)]);
  heardTasks(states);
  const compacted = heardCompactions(states);
  kept(await db.write(async (tx) => [...(await closeAll(tx, [...held])).rows, ...(await upsertAll(tx, states))]), compacted);
  if (!reporting) {
    await catchUp();
    reporting = true;
    awaitingHello = false;
    if (older) clearInterval(older);
    older = null;
    changed(null);
  }
}

// A host's word for one session. Its closed, once the session moved to another host that holds it now, says nothing.
async function word(ws: WebSocket, s: State) {
  const link = links.get(ws);
  if (s.open) link?.holds.add(s.id);
  else link?.holds.delete(s.id);
  if (!s.open && elsewhere(ws, s.id)) return;
  heardTasks([s]);
  const compacted = heardCompactions([s]);
  kept([await db.write((tx) => upsert(tx, s))], compacted);
}

async function attach(session: string, links: unknown[]) {
  try {
    let chat = chats.found(session);
    if (chat?.lead) chat = chats.found(chat.lead);
    if (!chat) return console.error(`desk: ${session} opened ${links.join(" ")} and has no chat to attach it to`);
    for (const link of links) {
      try {
        const thread = await threads.idOf(String(link), true);
        if (chat.threads?.includes(thread)) continue;
        const followed = await chats.follow(chat.id, thread);
        chat = followed.chat;
      } catch (error) {
        if (!(error instanceof threads.Refused)) throw error;
        console.error(`desk: not attaching ${link} to chat ${chat.id}: ${error.message}`);
      }
    }
  } catch (error) {
    console.error("desk: attaching an opened pull request", error);
  }
}

// A host's socket: what it says, in order.
export function connect(ws: WebSocket) {
  ws.on("message", (data) => {
    let e: { type?: string; version?: string; sessions?: State[]; prs?: unknown[] } & Partial<State>;
    try {
      e = JSON.parse(data.toString());
    } catch {
      return;
    }
    heard = heard.then(async () => {
      if (e.type === "hello") {
        await hello(ws, e.version, e.sessions ?? []);
      } else if (e.type === "session" && e.id) await word(ws, e as State);
      else if (e.type === "opened" && e.id && Array.isArray(e.prs)) void attach(e.id, e.prs);
    }).catch((error) => console.error("desk: the host's word", error));
  });
  // That host is gone, and every process it held, unless desk is the one stopping: its sessions show closed, but for
  // one another host holds now.
  ws.on("close", () => {
    heard = heard.then(async () => {
      const link = links.get(ws);
      links.delete(ws);
      if (!link || stopping) return;
      const gone = [...link.holds].filter((id) => !elsewhere(ws, id));
      if (gone.length) kept((await db.write((tx) => closeOnly(tx, gone))).rows);
    }).catch((error) => console.error("desk: the host left", error));
  });
}

// At start: the table as it was, and whether a host runs. With none, no process runs, and the table says so at once;
// each that runs says hello in a moment.
export async function load() {
  for (const r of (await db.sql().query<Row>(`select ${COLUMNS} from sessions`)).rows) rows.set(r.id, r);
  if ((await hosted.standing()) !== "none") return lookWhileOlder();
  kept((await db.write((tx) => closeAll(tx))).rows);
  await catchUp();
  reporting = true;
}

// desk is stopping: its socket to the host closes, but the host and its sessions go on.
export const stop = () => { stopping = true; };
