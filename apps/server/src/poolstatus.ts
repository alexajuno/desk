// pool, the daemon that decides when an agent session may start (~/projects/pool, on 127.0.0.1:7790): the room it can
// give new sessions (the user, 12 Nov: "i also want pool integration in desk. to display remaining resources, similar to
// current seat's integration"; 15 Nov: "i think it's best to just show the room that pool allows"). desk reads pool's
// `GET /room`, never its files, and gives the status bar a shape of its own: every piece of pool's reply is read in
// `parse` below and nowhere else. The sessions desk runs are desk's own list (pages.ts, workingNow), not pool's.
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
