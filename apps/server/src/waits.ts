// What each chat waits for: the links the `follow` skill has it follow and the times `later` wakes it.
import { join, resolve } from "node:path";
import { HOME, TEST } from "./config.ts";
import { HttpError } from "./httperror.ts";
import { Listing } from "./listing.ts";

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

export interface Counted {
  follows: number;
  wakes: number;
  next: number | null;
}

const LATE = 15_000;
const text = (v: unknown) => (typeof v === "string" ? v : "");

let later: Listing<Wake & { session: string }> | null = null;
let follow: Listing<Follow & { session: string }> | null = null;
let listener = () => {};

export const onChange = (fn: () => void) => void (listener = fn);

export async function open() {
  close();
  const own = join(HOME, ".local/share"), data = process.env.XDG_DATA_HOME || own;
  // A test copy's × would remove the user's own jobs and follows, unless they are kept elsewhere.
  if (TEST && resolve(data) === own) return;
  const skill = (name: string) => ({ name, command: join(HOME, ".claude/skills", name, name), folder: join(data, name), changed: () => listener() });
  later = new Listing({
    ...skill("later"),
    list: ["list", "--json"],
    file: /\.json$/,
    read: ({ session, name, next, every, sending, failed, message }) => (text(session) && text(name)
      ? [{ session: text(session), name: text(name), next: typeof next === "number" ? next * 1000 : null, repeats: every === true, sending: sending === true, failed: failed === true, message: text(message) }] : []),
    again: (rows) => Math.min(...rows.filter((w) => w.next || !w.failed).map((w) => LATE + Math.max((w.next ?? 0) - Date.now(), 0))),
  });
  follow = new Listing({
    ...skill("follow"),
    list: ["list", "--all", "--json"],
    file: /^follows\.json$/,
    read: ({ session, link, name }) => (text(session) && text(link) ? [{ session: text(session), link: text(link), name: text(name) }] : []),
  });
  await Promise.all([later.look(), follow.look()]);
}

export function close() {
  later?.stop();
  follow?.stop();
  later = follow = null;
}

export function of(session: string): Waits {
  const mine = <T extends { session: string }>(rows: T[] = []) => rows.filter((r) => r.session === session).map(({ session: _, ...rest }) => rest);
  return { follows: mine(follow?.rows), wakes: mine(later?.rows) };
}

export function counted(): Record<string, Counted> {
  const sessions = new Set([...(follow?.rows ?? []), ...(later?.rows ?? [])].map((r) => r.session));
  return Object.fromEntries([...sessions].sort().map((session) => {
    const { follows, wakes } = of(session);
    const times = wakes.flatMap((w) => w.next ?? []);
    return [session, { follows: follows.length, wakes: wakes.length, next: times.length ? Math.min(...times) : null }];
  }));
}

export async function stop(session: string, what: { follow?: unknown; wake?: unknown }) {
  const held = of(session);
  const followed = held.follows.find((f) => f.link === what.follow), wake = held.wakes.find((w) => w.name === what.wake);
  if (!followed && !wake) throw new HttpError(404, "This chat no longer waits for that.");
  const [program, ...args] = followed ? [follow!, "rm", followed.link, "--session", session] as const : [later!, "rm", wake!.name] as const;
  try {
    await program.run(...args);
    await program.look();
  } catch (error) {
    throw new HttpError(502, (error as Error).message);
  }
}
