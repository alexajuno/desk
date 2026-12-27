import type { Event } from "./extensions.ts";
import { HttpError } from "./httperror.ts";

export interface Follow {
  link: string;
  name: string;
}

export interface Wake {
  name: string;
  next: number | null;
  repeats: boolean;
  sending: boolean;
  failed: boolean;
  message: string;
}

export interface Waits {
  follows: Follow[];
  wakes: Wake[];
}

export interface WaitsProvider {
  onDidChangeWaits: Event<void>;
  provideWaits(): Map<string, Waits>;
  unfollow(link: string): Promise<void>;
  cancelWake(name: string): Promise<void>;
}

export interface Counted {
  follows: number;
  wakes: number;
  next: number | null;
}

const providers = new Map<string, WaitsProvider>();

export function register(owner: string, provider: WaitsProvider) {
  if (providers.has(owner)) throw new Error(`${owner} already has a waits provider`);
  providers.set(owner, provider);
  return () => { if (providers.get(owner) === provider) providers.delete(owner); };
}

export const drop = (owner: string) => providers.delete(owner);

export function of(session: string): Waits {
  const all = [...providers.values()].flatMap((p) => p.provideWaits().get(session) ?? []);
  return { follows: all.flatMap((w) => w.follows), wakes: all.flatMap((w) => w.wakes) };
}

export function counted(): Record<string, Counted> {
  const sessions = new Set([...providers.values()].flatMap((p) => [...p.provideWaits().keys()]));
  return Object.fromEntries([...sessions].sort().map((session) => {
    const { follows, wakes } = of(session);
    const times = wakes.flatMap((w) => w.next ?? []);
    return [session, { follows: follows.length, wakes: wakes.length, next: times.length ? Math.min(...times) : null }];
  }));
}

export async function stop(session: string, what: { follow?: unknown; wake?: unknown }) {
  for (const p of providers.values()) {
    const held = p.provideWaits().get(session);
    const follow = held?.follows.find((f) => f.link === what.follow), wake = held?.wakes.find((w) => w.name === what.wake);
    if (!follow && !wake) continue;
    try {
      return await (follow ? p.unfollow(follow.link) : p.cancelWake(wake!.name));
    } catch (error) {
      throw new HttpError(502, (error as Error).message);
    }
  }
  throw new HttpError(404, "This chat no longer waits for that.");
}
