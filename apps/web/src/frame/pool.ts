// pool, the daemon that decides when an agent session may start, as desk's server reads it (poolstatus.ts there): the
// room it can give new sessions, its line and brake, and how many sessions stand where, which the window's bar draws as
// a dot each (StatusBar.tsx). A phone, which has no bar, shows the room under the model menu's Usage (sessions/models.ts).
// The page asks again every 15 s while it is shown, so the dots follow the sessions' turns. One missed read (desk's own
// server may be too busy to answer in time) leaves the last numbers where they are; only when reads have failed for
// STALE_AFTER do they stop being true, and then the bar says "no reading" rather than draw nothing.
import { action, makeObservable, observableRef } from "mobx";

export interface Pool {
  room: number; // GB pool can give new sessions now
  floor: number; // GB
  waiting: number;
  brake: string | null; // why new sessions are held back; null while they are not
  dots: Record<Dot, number>; // the sessions pool holds, by where each stands, and those in its line
}

// Where a session stands, as its chat's dot (the Dock's Dot): working, a question for the user, idle, leased by
// someone other than desk, or waiting in pool's line.
export type Dot = "working" | "asks" | "idle" | "other" | "waiting";

const STALE_AFTER = 3 * 60_000; // ms without a good read before the numbers are called old

class Pools {
  pool: Pool | null = null; // the last good reading, kept through missed reads; null until one has come
  at = 0; // when it was read
  old = false; // reads have failed for STALE_AFTER: the numbers are no longer true

  constructor() {
    makeObservable(this, { pool: observableRef, at: true, old: true, set: action, miss: action });
  }

  set(pool: Pool) {
    this.pool = pool;
    this.at = Date.now();
    this.old = false;
  }

  miss() {
    if (this.pool && Date.now() - this.at > STALE_AFTER) this.old = true;
  }

  async load() {
    const res = await fetch("/api/pool").catch(() => null);
    const pool = res?.ok ? ((await res.json().catch(() => null)) as Pool | null) : null;
    if (pool) this.set(pool);
    else this.miss();
  }
}

export const pools = new Pools();

// The room, low while a session waits for it and stopped while the brake is on, with what it is, for its tooltip.
export function room(p: Pool): { text: string; tone: "" | "low" | "brake"; about: string } {
  const about = `Room for new sessions: what pool can give above its ${p.floor.toFixed(1)} GB floor, less what running sessions may still grow into and what its rules keep`;
  const waits = p.waiting ? `\n${p.waiting} ${p.waiting === 1 ? "session waits" : "sessions wait"} for it` : "";
  return { text: `${p.room.toFixed(1)} GB`, tone: p.brake ? "brake" : p.waiting ? "low" : "", about: p.brake ? `${about}\nBrake on: ${p.brake}` : about + waits };
}

// pool's numbers as lines of words, for a phone's model menu, which has no room for dots: the room, the line when it is
// not empty, and the brake while it is on.
export function readings(p: Pool): { word: string; text: string; about: string }[] {
  const out = [{ word: "Room", text: `${p.room.toFixed(1)} GB`, about: room(p).about.split("\n")[0]! }];
  if (p.waiting) out.push({ word: "Waiting", text: `${p.waiting}`, about: `${p.waiting} ${p.waiting === 1 ? "session waits" : "sessions wait"} for room` });
  if (p.brake) out.push({ word: "Brake", text: "on", about: p.brake });
  return out;
}
