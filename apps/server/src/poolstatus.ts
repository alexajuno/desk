// pool, the daemon that decides when an agent session may start (~/projects/pool, on 127.0.0.1:7790): the room it can
// give new sessions and every session it sees (the user, 12 Nov: "i also want pool integration in desk. to display
// remaining resources, similar to current seat's integration"; 15 Nov: "there are running sessions that i don't even
// know it's running"). The status bar shows the room and a dot for each session, and its popup the sessions grouped,
// each by desk's own dot: "i think it's best to just show the room that pool allows", "less wordings and more visual
// indicator" (15 Nov). desk reads pool's `GET /room` and `GET /sessions`, never its files, and gives the status bar
// shapes of its own: every piece of pool's reply is read in `parse` and `sessions` below and nowhere else.
export interface Pool {
  room: number; // GB pool can give new sessions now: free memory above its floor, less what running sessions may still grow into and what its rules keep
  floor: number; // GB
  waiting: number; // sessions in pool's line
  brake: string | null; // why pool holds new sessions back, or null while it does not
}

const URL = process.env.POOL_URL ?? "http://127.0.0.1:7790";
const FRESH = 10_000; // ms a reading serves, so that every open page asking each minute reads pool about once

let last: { pool: Pool | null; at: number } = { pool: null, at: 0 };
let reading: Promise<Pool | null> | null = null;

const GB = 1024 ** 3;

// What pool's `GET /room` says (its README: numbers, in bytes and seconds, its shape kept within a version), as desk's
// shape; throws when it lacks what the bar cannot do without.
export function parse(room: any): Pool {
  const left = room?.memory?.room, floor = room?.memory?.floor;
  if (room?.version !== 2 || typeof left !== "number" || typeof floor !== "number") throw new Error("pool's /room has a shape desk does not read");
  return {
    room: round(left / GB), floor: round(floor / GB),
    waiting: Number(room.line?.length ?? 0),
    brake: typeof room.brake === "string" && room.brake ? room.brake : null,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

async function read(): Promise<Pool | null> {
  reading ??= fetch(`${URL}/room`, { signal: AbortSignal.timeout(3000) })
    .then(async (res) => {
      if (!res.ok) throw new Error(`pool answered ${res.status}`);
      return parse(await res.json());
    })
    // pool being down is ordinary, as seat's is: the bar shows no numbers, and the log says so once per reading.
    .catch((error) => (console.error("desk: reading pool", (error as Error).message), null))
    .then((pool) => ((last = { pool, at: Date.now() }), pool))
    .finally(() => (reading = null));
  return reading;
}

// pool's room now, read again when the last reading is older than ten seconds; null when pool is down.
export async function room(): Promise<Pool | null> {
  return Date.now() - last.at < FRESH ? last.pool : read();
}

// Labels changed on a chat (chats.ts, setLabels), passed on to the lease its session holds, found by its chat label
// (host.ts), so that the pool's rules match them at its next look; a session holding none takes them at its next start.
export async function relabel(session: string, labels: Record<string, string | null>): Promise<void> {
  try {
    const leases = (await (await fetch(`${URL}/leases`, { signal: AbortSignal.timeout(3000) })).json()) as { running: Lease[]; line: Lease[] };
    for (const l of [...leases.running, ...leases.line].filter((x) => x.labels?.chat === session))
      await fetch(`${URL}/leases/${l.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ labels }), signal: AbortSignal.timeout(3000) });
  } catch (error) {
    console.error("desk: passing labels on to pool", (error as Error).message); // pool down: the next start carries them
  }
}

interface Lease { id: string; labels?: Record<string, string> }

// --- every session -------------------------------------------------------------------------------------------------

// Where a session desk started stands, as its chat's dot says (the Dock's Dot): a turn running, a question waiting on
// the user, or idle; null for one desk did not start, whose turns it does not see.
export type State = "working" | "asks" | "idle" | null;

// A Claude Code session on the machine, as the status bar's list shows it: desk's chat by its title, which the panel
// opens and Close ends, or a process desk did not start, by where it runs and its command.
export interface Session {
  pid: number | null;
  title: string;
  session: string | null; // the desk chat's session
  closable: boolean; // a session desk's host holds, which Close ends; its next message starts it again
  leased: boolean; // pool gave it a lease; one without runs outside the pool, as desk.service's spare does
  labels: Record<string, string>;
  memory: number; // GB, with all it started
  started: number; // seconds since the epoch
  state: State;
  since: number | null; // when its last turn ended, in seconds since the epoch
  where: string | null; // the systemd unit it runs in
  command: string | null;
}

// A session in pool's line: what its kind costs, which pool waits to have room for, and pool's reason.
export interface Waiting extends Session {
  needs: number; // GB
  why: string | null;
}

// A repo's check that a pool pod runs now, which shares the room with the sessions.
export interface Check {
  repo: string;
  pod: number;
  worktree: string;
  started: number; // seconds since the epoch
  memory: number; // GB
}

export interface Sessions {
  running: Session[];
  waiting: Waiting[];
  checks: Check[];
}

interface PoolSession { pid: number | null; started: number; memory: number; cgroup: string | null; command: string | null;
  lease: { labels: Record<string, string> } | null }

// Every Claude Code session pool sees, running or in its line, with desk's titles and where each stands, and the checks
// its pods run; null when pool is down. A pool from before 15 Nov names no checks.
export async function sessions(): Promise<Sessions | null> {
  const res = await fetch(`${URL}/sessions`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!res?.ok) return null;
  const pool = (await res.json()) as { running: PoolSession[]; checks?: { repo: string; pod: number; worktree: string; started: number; memory: number }[];
    waiting: { lease: { labels: Record<string, string>; cost: number }; asked: number; why: string | null }[] };
  const { chatOfSession } = await import("./chats.ts");
  const { chatTitleOf, titleOf } = await import("./sessions.ts");
  const hosted = await import("./hosted.ts");
  const turns = await import("./turns.ts");
  const issues = await import("./issues.ts");
  const asks = await turns.asking();
  const shown = async (p: Omit<PoolSession, "lease"> & { labels: Record<string, string>; leased: boolean }): Promise<Session> => {
    const session = p.labels.chat ?? null, chat = session ? chatOfSession(session) : null;
    // An issue's chat goes by its issue's title, as the sidebar names it (sessions.ts, shown).
    const issue = chat?.issue ? await issues.load(chat.issue).catch(() => null) : null;
    const title = issue?.title || (chat ? chatTitleOf(session!) || chat.named || chat.title : session ? titleOf(session) : "");
    const state: State = !chat ? null : asks.has(session!) ? "asks" : turns.working(session!) ? "working" : "idle";
    return { pid: p.pid, title: title || p.labels.agent || p.labels.kind || "Claude Code", session: chat ? session : null,
      closable: Boolean(session && (await hosted.holds(session))), leased: p.leased, labels: p.labels, memory: round(p.memory / GB),
      started: p.started, state, since: chat ? turns.ended(session!) : null, where: p.cgroup?.split("/").pop() ?? null, command: p.command };
  };
  return {
    running: await Promise.all(pool.running.map((p) => shown({ ...p, labels: p.lease?.labels ?? {}, leased: Boolean(p.lease) }))),
    waiting: await Promise.all(pool.waiting.map(async (w) => ({
      ...(await shown({ pid: null, started: w.asked, memory: 0, cgroup: null, command: null, labels: w.lease.labels, leased: true })),
      needs: round(w.lease.cost / GB), why: w.why }))),
    checks: (pool.checks ?? []).map((c) => ({ repo: c.repo, pod: c.pod, worktree: c.worktree, started: c.started, memory: round(c.memory / GB) })),
  };
}

// What the bar's item draws: the room, and a dot for each session in the pool by where it stands, a check counted as
// working; null when pool is down. A session pool leased that desk did not start is "other".
export async function bar(): Promise<(Pool & { dots: Record<"working" | "asks" | "idle" | "other" | "waiting", number> }) | null> {
  const [r, s] = await Promise.all([room(), sessions()]);
  if (!r) return null;
  const leased = s?.running.filter((x) => x.leased) ?? [];
  const count = (state: State) => leased.filter((x) => x.state === state).length;
  return { ...r, dots: { working: count("working") + (s?.checks.length ?? 0), asks: count("asks"), idle: count("idle"), other: count(null), waiting: r.waiting } };
}
