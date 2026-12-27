// What each chat waits for: the links it follows (follows.ts) and the times `later` wakes it.
import { join, resolve } from "node:path";
import { HOME, TEST } from "./config.ts";
import * as follows from "./follows.ts";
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
let listener = () => {};

export const onChange = (fn: () => void) => void (listener = fn);
follows.onChange(() => listener());

export async function open() {
  close();
  const own = join(HOME, ".local/share"), data = process.env.XDG_DATA_HOME || own;
  // A test copy's × would remove the user's own jobs, unless later keeps its jobs elsewhere.
  if (TEST && resolve(data) === own) return;
  later = new Listing({
    command: join(HOME, ".claude/skills/later/later"),
    list: ["list", "--json"],
    folder: join(data, "later"),
    file: /\.json$/,
    changed: () => listener(),
    read: ({ session, name, next, every, sending, failed, message }) => (text(session) && text(name)
      ? [{ session: text(session), name: text(name), next: typeof next === "number" ? next * 1000 : null, repeats: every === true, sending: sending === true, failed: failed === true, message: text(message) }] : []),
    again: (rows) => Math.min(...rows.filter((w) => w.next || !w.failed).map((w) => LATE + Math.max((w.next ?? 0) - Date.now(), 0))),
  });
  await later.look();
}

export function close() {
  later?.stop();
  later = null;
}

export function of(session: string): Waits {
  return {
    follows: follows.of(session).map(({ link, name }) => ({ link, name })),
    wakes: (later?.rows ?? []).filter((w) => w.session === session).map(({ session: _, ...wake }) => wake),
  };
}

export function counted(): Record<string, Counted> {
  const sessions = new Set([...follows.sessions(), ...(later?.rows ?? []).map((w) => w.session)]);
  return Object.fromEntries([...sessions].sort().map((session) => {
    const { follows, wakes } = of(session);
    const times = wakes.flatMap((w) => w.next ?? []);
    return [session, { follows: follows.length, wakes: wakes.length, next: times.length ? Math.min(...times) : null }];
  }));
}

// The window's bar says when later stops answering; a machine without it says nothing.
export function problems() {
  const problem = later?.problem;
  return problem && !problem.missing
    ? [{ id: "rein.later", left: false, name: "later", text: "later: no answer", tooltip: problem.said, tone: "warning", command: null }]
    : [];
}

export async function stop(session: string, what: { follow?: unknown; wake?: unknown }) {
  const held = of(session);
  const follow = held.follows.find((f) => f.link === what.follow), wake = held.wakes.find((w) => w.name === what.wake);
  if (!follow && !wake) throw new HttpError(404, "This chat no longer waits for that.");
  try {
    if (follow) await follows.unfollow(follow.link);
    else {
      await later!.run("rm", wake!.name);
      await later!.look();
    }
  } catch (error) {
    throw new HttpError(502, (error as Error).message);
  }
}
