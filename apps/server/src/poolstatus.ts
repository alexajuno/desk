// pool, the daemon that decides when an agent session may start (~/projects/pool, on 127.0.0.1:7790): how much memory
// is free above its floor, how many sessions hold a lease and how many wait in its line (the user, 12 Nov: "i also
// want pool integration in desk. to display remaining resources, similar to current seat's integration"). desk reads
// pool's `GET /status`, never its files, and gives the status bar one small shape of its own. pool's reply is still
// strings such as "5.2 GB" and its own shape may change (its issue "Pool: a read endpoint for desk"): every piece of
// pool's text is read in `parse` below and nowhere else, so that a new shape from pool changes that function alone.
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

// "5.2 GB", "700 MB" in GB; null for anything else.
function gigabytes(text: unknown): number | null {
  const m = typeof text === "string" ? /^\s*([\d.]+)\s*(GB|MB|KB|B)\s*$/i.exec(text) : null;
  if (!m) return null;
  return Number(m[1]) / { gb: 1, mb: 1024, kb: 1024 ** 2, b: 1024 ** 3 }[m[2].toLowerCase() as "gb"];
}

// What pool's `/status` says, as desk's shape; throws when it lacks what the bar cannot do without.
export function parse(status: any): Pool {
  const free = gigabytes(status?.memoryFree), floor = gigabytes(status?.floor);
  if (free === null || floor === null || !Array.isArray(status?.sessions?.running)) throw new Error("pool's /status has a shape desk does not read");
  // pool does not say how many more sessions fit, so desk divides the room by the dearest cost pool has learned.
  const costs = Object.values(status.sessions.costs ?? {}).map(gigabytes).filter((n): n is number => n !== null && n > 0);
  const dearest = costs.length ? Math.max(...costs) : null;
  const line = status.sessions.line;
  const brake = status.sessions.brake;
  return {
    memory: { free: round(free), floor: round(floor) },
    leases: { in_use: status.sessions.running.length, free: dearest ? Math.max(0, Math.floor((free - floor) / dearest)) : null },
    waiting: Array.isArray(line) ? line.length : 0,
    brake: typeof brake === "string" && brake ? brake : null,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

async function read(): Promise<Pool | null> {
  reading ??= fetch(`${URL}/status`, { signal: AbortSignal.timeout(3000) })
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
