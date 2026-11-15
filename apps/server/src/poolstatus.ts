// pool, the daemon that decides when an agent session may start (~/projects/pool, on 127.0.0.1:7790): how much memory
// is free above its floor, how many sessions hold a lease and how many wait in its line (the user, 12 Nov: "i also
// want pool integration in desk. to display remaining resources, similar to current seat's integration"), and every
// Claude Code session on the machine (15 Nov: "there are running sessions that i don't even know it's running"). desk
// reads pool's `GET /room` and `GET /sessions`, never its files, and gives the status bar shapes of its own: every piece
// of pool's reply is read in `parse` and `sessions` below and nowhere else.
export interface Pool {
  memory: { free: number; floor: number }; // GB
  leases: { in_use: number; free: number | null }; // free: whole sessions that fit in the room above the floor; null when pool names no cost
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
  const free = room?.memory?.free, floor = room?.memory?.floor;
  if (room?.version !== 2 || typeof free !== "number" || typeof floor !== "number") throw new Error("pool's /room has a shape desk does not read");
  return {
    memory: { free: round(free / GB), floor: round(floor / GB) },
    leases: { in_use: Number(room.leases?.in_use ?? 0), free: typeof room.leases?.free === "number" ? room.leases.free : null },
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

// A Claude Code session on the machine, as the status bar's list shows it: desk's chat by its title, which the panel
// opens and Close ends, or a process desk did not start, by where it runs and its command.
export interface Session {
  pid: number | null;
  title: string;
  session: string | null; // the desk chat's session
  closable: boolean; // a session desk's host holds, which Close ends; its next message starts it again
  labels: Record<string, string>;
  memory: number; // GB, with all it started
  started: number; // seconds since the epoch
  where: string | null; // the systemd unit it runs in
  command: string | null;
}

export interface Sessions {
  running: Session[];
  waiting: (Session & { why: string | null })[];
}

interface PoolSession { pid: number | null; started: number; memory: number; cgroup: string | null; command: string | null;
  lease: { labels: Record<string, string> } | null }

// Every Claude Code session pool sees, running or in its line, with desk's titles; null when pool is down.
export async function sessions(): Promise<Sessions | null> {
  const res = await fetch(`${URL}/sessions`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!res?.ok) return null;
  const pool = (await res.json()) as { running: PoolSession[]; waiting: { lease: { labels: Record<string, string> }; asked: number; why: string | null }[] };
  const { chatOfSession } = await import("./chats.ts");
  const { chatTitleOf, titleOf } = await import("./sessions.ts");
  const hosted = await import("./hosted.ts");
  const shown = async (p: Omit<PoolSession, "lease"> & { labels: Record<string, string> }): Promise<Session> => {
    const session = p.labels.chat ?? null, chat = session ? chatOfSession(session) : null;
    const title = chat ? chatTitleOf(session!) || chat.named || chat.title : session ? titleOf(session) : "";
    return { pid: p.pid, title: title || p.labels.agent || p.labels.kind || "Claude Code", session: chat ? session : null,
      closable: Boolean(session && (await hosted.holds(session))), labels: p.labels, memory: round(p.memory / GB), started: p.started,
      where: p.cgroup?.split("/").pop() ?? null, command: p.command };
  };
  return {
    running: await Promise.all(pool.running.map((p) => shown({ ...p, labels: p.lease?.labels ?? {} }))),
    waiting: await Promise.all(pool.waiting.map(async (w) => ({
      ...(await shown({ pid: null, started: w.asked, memory: 0, cgroup: null, command: null, labels: w.lease.labels })), why: w.why }))),
  };
}
