// pool, the daemon that decides when an agent session may start, as desk's server reads it (poolstatus.ts there): the
// memory free above its floor, the leases in use and free, the line and the brake. The window's bar shows them left of
// seat's numbers; a phone, which has no bar, shows them under the model menu's Usage (sessions/models.ts). The page
// asks again each minute while it is shown, as seat's does (StatusBar.tsx). One missed read (desk's own server may be
// too busy to answer in time) leaves the last numbers where they are; only when reads have failed for STALE_AFTER do
// they stop being true, and then the bar says "no reading" rather than draw nothing.
import { action, makeObservable, observableRef } from "mobx";

export interface Pool {
  memory: { free: number; floor: number }; // GB
  leases: { in_use: number; free: number | null }; // free: whole sessions that fit above the floor; null when pool names no cost
  waiting: number;
  brake: string | null; // why new sessions are held back; null while they are not
}

const STALE_AFTER = 3 * 60_000; // ms without a good read before the numbers are called old: three of the page's minutes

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

export interface Reading {
  word: string;
  text: string;
  about: string; // the tooltip, and a phone's grey line
  percent?: number; // a ring's, when the number has a whole to be a part of
}

// pool's numbers, each after a grey word: the room above the floor, the leases, the line when it is not empty, and the
// brake while it is on. The bar draws them and the phone's model menu lists them, so the two always say the same.
export function readings(p: Pool): Reading[] {
  const room = Math.max(0, p.memory.free - p.memory.floor), { in_use, free } = p.leases;
  const out: Reading[] = [
    { word: "Memory", text: `${p.memory.free.toFixed(1)} GB`, about: `${room.toFixed(1)} GB above pool’s ${p.memory.floor.toFixed(1)} GB floor` },
    free === null
      ? { word: "Leases", text: `${in_use}`, about: `${in_use} sessions hold a lease` }
      : { word: "Leases", text: `${in_use} of ${in_use + free}`, percent: Math.round((in_use / Math.max(1, in_use + free)) * 100), about: `${in_use} in use, room for ${free} more` },
  ];
  if (p.waiting) out.push({ word: "Line", text: `${p.waiting}`, about: `${p.waiting} ${p.waiting === 1 ? "session waits" : "sessions wait"} for a lease` });
  if (p.brake) out.push({ word: "Brake", text: "on", about: p.brake });
  return out;
}
