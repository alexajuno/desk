// The pool of test desks: each slot runs a session's branch on a port of its own, from 8791, on a fresh copy of the
// user's data, so that 8790 runs main only (2 Nov: "desk is an important part of the workflow on the machine, we can't
// allow it to be interrupted while i'm working, with experiments on certain things").
import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { DATA_DIR, HOME, PORT, REPO } from "./config.ts";
import * as db from "./db.ts";
import { sql } from "./db.ts";
import * as store from "./issues.ts";
import { run } from "./proc.ts";
import * as settings from "./settings.ts";
import { pool, Refused } from "./stacks.ts";
import * as turns from "./turns.ts";

export { Refused };

const FIRST = 8791; // the slots' ports count up from here
const LINE_GRACE = 120; // seconds a slot stays its session's after it was told, whatever its turns do
const LABELS = { by: "desk", kind: "test-desk" };
const SLICE = "agents-test\\x2ddesk.slice";
const WAIT = 60;
const RETRY = 30_000;

// Where a slot's copy lives, in the cache, out of the data folder and out of the user's way.
export const dataOf = (port: number) => join(HOME, ".cache", "desk", `test-${port}`);
// The copy of 8790's database the slot's desk starts on (db.ts, DESK_DB_FROM).
export const dumpOf = (port: number) => join(dataOf(port), ".db", "copy.sqlite");
const unitOf = (port: number) => `desk-test-${port}`;
const snapshotOf = (session: string) => join(REPO, ".claude", "worktrees", `test-${session.slice(0, 8)}`);

const WAKE = "A test desk is yours on http://127.0.0.1:{port}: desk runs {code} there, on a fresh copy of the user’s data. Wait until http://127.0.0.1:{port}/version answers (its log: `journalctl --user -u desk-test-{port}`), then carry on where you stopped: test the path you changed there and screenshot it. Give it back once you have your screenshots: `curl -s -X DELETE http://127.0.0.1:{desk}/api/sessions/{session}/test`. desk takes it back on its own once your turn and your teammates’ have ended.";

interface Test { session: string; folder: string; code: string; lease: string | null; port: number | null; asked: number; told: number | null }
interface Lease { id: string; granted: number | null; why: string | null; high: number; max: number }

// ask, release and the pool's looks all hand out slots: one at a time.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

const rows = async () => (await sql().query<Test>("select session, folder, code, lease, port, asked, told from test_desks where desk = $1 order by asked", [PORT])).rows;
const rowOf = async (session: string) => (await rows()).find((t) => t.session === session) ?? null;
const now = () => Date.now() / 1000;
const where = (t: Pick<Test, "folder" | "code">) => (t.code === t.folder ? t.code : `${t.code}, a copy of ${t.folder} as it stood when you asked`);
const fill = (text: string, t: Test) =>
  text.replace(/\{code\}/g, where(t)).replace(/\{port\}/g, String(t.port)).replace(/\{session\}/g, t.session).replace(/\{desk\}/g, String(PORT));

const gone = (error: unknown) => {
  if (error instanceof Refused && error.status === 404) return null;
  throw error;
};
const leaseOf = (id: string, wait = 0) => pool<Lease>("GET", `/leases/${id}${wait ? `?wait=${wait}` : ""}`).catch(gone);
const giveBack = (id: string | null) => (id ? pool("DELETE", `/leases/${id}`).catch(() => {}) : Promise.resolve());

async function checkout(folder: string) {
  const common = await agents.git(folder, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const mine = await agents.git(REPO, "rev-parse", "--path-format=absolute", "--git-common-dir");
  if (!common || common !== mine) throw new Refused(`${folder} is no checkout of ${REPO}: a test desk runs desk's code, from the folder you work on it in.`);
}

async function snapshot(session: string, main: string): Promise<string> {
  const into = snapshotOf(session);
  const made = (await agents.git(main, "stash", "create")) || (await agents.git(main, "rev-parse", "HEAD"));
  if (!made) throw new Refused(`git could not read ${main}.`);
  const ok = async (cwd: string, ...args: string[]) => {
    const r = await run(["git", ...args], { cwd });
    if (r.code) throw new Refused(`git ${args.join(" ")} failed in ${cwd}: ${(r.stderr || r.stdout).trim()}`);
  };
  if (existsSync(into)) {
    await ok(into, "reset", "-q", "--hard", made);
    await ok(into, "clean", "-qfd");
  } else await ok(main, "worktree", "add", "-q", "--detach", into, made);
  const untracked = ((await agents.git(main, "ls-files", "-z", "--others", "--exclude-standard")) ?? "").split("\0").filter(Boolean);
  for (const file of untracked) {
    await mkdir(dirname(join(into, file)), { recursive: true });
    await cp(join(main, file), join(into, file), { recursive: true });
  }
  return into;
}

async function unsnapshot(t: Pick<Test, "folder" | "code">) {
  if (t.code !== t.folder) await run(["git", "worktree", "remove", "--force", t.code], { cwd: REPO });
}

async function build(code: string) {
  const built = await run([join(code, "bin", "build")], { cwd: code, timeout: 300 })
    .catch((error: Error) => ({ code: 1, stdout: "", stderr: error.message }));
  if (built.code) throw new Refused(`bin/build failed in ${code}:\n${(built.stdout + built.stderr).trim().slice(-4000)}`);
}

// A fresh copy of the user’s data for the slot on this port: the files as they are now, the settings, and a copy of the database,
// which the slot's desk loads into a new folder of its own, whose birth makes its chats' forks new (transcript.ts,
// forkOf). Whatever an earlier slot on the port left goes first.
const LEFT = new Set([".db", ".git", ".playwright-mcp"]); // the database comes as a dump; history and leftovers stay out
export async function copy(port: number): Promise<string> {
  const dir = dataOf(port);
  await drop(port);
  await cp(DATA_DIR, dir, { recursive: true, filter: (src) => !LEFT.has(relative(DATA_DIR, src)) });
  // The user's settings, which a test desk reads from its copy of the data (settings.ts, FILE).
  if (existsSync(settings.FILE)) await cp(settings.FILE, join(dir, "settings.json"));
  await mkdir(join(dir, ".db"), { recursive: true });
  await db.copyTo(dumpOf(port));
  return dir;
}

// The slot's copy goes once its session gives the slot back.
export async function drop(port: number) {
  if (!Number.isInteger(port) || port < FIRST) throw new Error(`no test slot on port ${port}`);
  await rm(dataOf(port), { recursive: true, force: true });
}

const free = (port: number) => new Promise<boolean>((ok) => {
  const s = createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true)));
});

// The lowest port from FIRST that no slot holds and nothing else listens on.
async function portFor(held: Set<number>): Promise<number> {
  for (let port = FIRST; ; port++) if (!held.has(port) && (await free(port))) return port;
}

async function launch(port: number, code: string, lease: Lease): Promise<number> {
  await stop(port);
  const env = { PORT: String(port), DESK_DATA: dataOf(port), DESK_DB_FROM: dumpOf(port), DESK_ENV: "test", PATH: process.env.PATH ?? "" };
  const r = await run(["systemd-run", "--user", `--unit=${unitOf(port)}`, "--collect", "--quiet", `--working-directory=${code}`,
    `--slice=${SLICE}`, "-p", `MemoryHigh=${lease.high}`, "-p", `MemoryMax=${lease.max}`, "-p", "MemorySwapMax=256M",
    ...Object.entries(env).map(([k, v]) => `--setenv=${k}=${v}`), process.execPath, join(code, "apps", "server", "src", "main.ts")]);
  if (r.code) throw new Refused(`The test desk on ${port} did not start: ${(r.stderr || r.stdout).trim()}`);
  const pid = Number((await run(["systemctl", "--user", "show", "-p", "MainPID", "--value", unitOf(port)])).stdout.trim());
  if (!pid) throw new Refused(`The test desk on ${port} ended as it started: journalctl --user -u ${unitOf(port)}`);
  await pool("PATCH", `/leases/${lease.id}`, { pid });
  return pid;
}

// Stop the slot's desk and the session host it started, whose sessions end with it.
async function stop(port: number) {
  await run(["systemctl", "--user", "stop", unitOf(port), `desk-host-${port}-*`]);
  await run(["systemctl", "--user", "reset-failed", unitOf(port)]);
}

async function scrap(t: Test, port: number, lease: string | null) {
  await stop(port);
  await drop(port);
  await giveBack(lease);
  await unsnapshot(t);
  await sql().query("delete from test_desks where session = $1 and desk = $2", [t.session, PORT]);
}

async function give(t: Test, lease: Lease): Promise<Test> {
  const held = new Set((await rows()).flatMap((r) => (r.port === null ? [] : [r.port])));
  const port = await portFor(held);
  try {
    await copy(port);
    await launch(port, t.code, lease);
  } catch (error) {
    await scrap(t, port, lease.id);
    throw error;
  }
  console.log(`test desk on ${port}: ${t.code} for ${t.session}`);
  await sql().query("update test_desks set port = $3, lease = $4, told = null where session = $1 and desk = $2", [t.session, PORT, port, lease.id]);
  return { ...t, port, lease: lease.id, told: null };
}

async function restart(t: Test & { port: number }, lease: Lease) {
  try {
    await pool("PATCH", `/leases/${lease.id}`, { pid: process.pid });
    await launch(t.port, t.code, lease);
  } catch (error) {
    await scrap(t, t.port, lease.id);
    throw error;
  }
}

export async function ask(session: string, folder: string): Promise<{ message: string; url?: string }> {
  const chat = chats.agentChatOf(session);
  if (!chat) throw new Refused("desk runs no such session: a test desk goes to a session desk runs, which it can message.");
  await checkout(folder);
  const reply = await locked(async () => {
    let mine = await rowOf(session);
    const code = resolve(folder) === resolve(REPO) ? await snapshot(session, folder) : folder;
    if (mine && mine.code !== code) await unsnapshot(mine);
    await build(code);
    const held = mine?.port != null && mine.lease ? await leaseOf(mine.lease) : null;
    if (mine?.port != null && held?.granted) {
      const t = { ...mine, port: mine.port, folder, code, told: now() };
      await sql().query("update test_desks set folder = $3, code = $4, told = $5 where session = $1 and desk = $2", [session, PORT, folder, code, t.told]);
      await restart(t, held);
      return { t, again: true, lease: held };
    }
    if (mine?.port != null) {
      await stop(mine.port);
      await drop(mine.port);
    }
    const lease = (mine?.lease && mine.port === null ? await leaseOf(mine.lease) : null) ?? await pool<Lease>("POST", "/leases", { labels: LABELS });
    await sql().query(`insert into test_desks (session, desk, folder, code, lease, port, asked, told) values ($1, $2, $3, $4, $5, null, $6, null)
      on conflict (session) do update set desk = $2, folder = $3, code = $4, lease = $5, port = null, told = null`, [session, PORT, folder, code, lease.id, mine?.asked ?? now()]);
    mine = (await rowOf(session))!;
    if (lease.granted === null) return { t: mine, again: false, lease };
    const t = await give(mine, lease);
    await sql().query("update test_desks set told = $3 where session = $1 and desk = $2", [session, PORT, now()]);
    return { t, again: false, lease };
  });
  look();
  if (reply.t.port !== null) {
    const url = `http://127.0.0.1:${reply.t.port}`;
    return { message: reply.again ? `desk starts again on ${where(reply.t)} at ${url}, on the same copy.` : fill(WAKE, reply.t), url };
  }
  follow(session);
  const i = chat.issue && (await store.exists(chat.issue)) ? await store.load(chat.issue) : null;
  if (i?.state === "running") await store.move(i, { state: "waiting", waiting_on: "a test desk" });
  return { message: `Queued in the pool's line (lease ${reply.lease.id}): ${reply.lease.why ?? "waiting for its turn"}. End your turn; desk messages you here once a test desk runs ${where(reply.t)}.` };
}

const following = new Set<string>();
function follow(session: string) {
  if (following.has(session)) return;
  following.add(session);
  void (async () => {
    try {
      for (;;) {
        const t = await rowOf(session);
        if (!t || t.port !== null) return;
        try {
          const lease = t.lease ? await leaseOf(t.lease, WAIT) : null;
          if (!lease) {
            await locked(async () => {
              const still = await rowOf(session);
              if (!still || still.port !== null || still.lease !== t.lease) return;
              const asked = await pool<Lease>("POST", "/leases", { labels: LABELS });
              await sql().query("update test_desks set lease = $3 where session = $1 and desk = $2", [session, PORT, asked.id]);
            });
            continue;
          }
          if (lease.granted === null) continue;
          const failed = await locked(async () => {
            const still = await rowOf(session);
            if (!still || still.port !== null || still.lease !== lease.id) return null;
            try {
              await give(still, lease);
              return null;
            } catch (error) {
              return (error as Error).message;
            }
          });
          if (failed) await agents.tell(session, `desk could not start your test desk on ${where(t)}: ${failed} Ask again once that is fixed.`).catch(() => {});
          look();
          return;
        } catch (error) {
          console.error("test desks: following", session, (error as Error).message);
          await sleep(RETRY);
        }
      }
    } finally {
      following.delete(session);
    }
  })();
}

export async function release(session: string): Promise<string> {
  const message = await locked(async () => {
    const mine = await rowOf(session);
    if (!mine) return "You had no test desk, and were not in line for one.";
    await sql().query("delete from test_desks where session = $1 and desk = $2", [session, PORT]);
    await giveBack(mine.lease);
    if (mine.port !== null) {
      await stop(mine.port);
      await drop(mine.port);
    }
    await unsnapshot(mine);
    if (mine.port === null) return "Out of the line for a test desk.";
    console.log(`test desk on ${mine.port}: back from ${session}`);
    return `The test desk on ${mine.port} stopped, and its copy of the data is gone.`;
  });
  look();
  return message;
}

let look: () => void = () => {}; // start's, once the pool runs

// Run tick now, on each word from the session host, and when a grace runs out; one at a time, and one more after it
// when asked meanwhile.
export function start() {
  let running: Promise<void> | null = null, again = false, grace: NodeJS.Timeout | null = null;
  look = () => {
    if (running) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        try {
          const at = await tick();
          if (grace) clearTimeout(grace);
          grace = at === null ? null : setTimeout(look, Math.max(0, at * 1000 - Date.now()));
        } catch (error) {
          console.error("test pool", error);
        }
      } while (again);
      running = null;
    })();
  };
  turns.onChange(look);
  look();
}

const working = (chat: chats.Chat) =>
  (chat.issue ? chats.everyOfIssue(chat.issue) : [chat]).some((c) => turns.working(c.session));

export async function tick(): Promise<number | null> {
  let next: number | null = null;
  const later = (at: number) => (next = next === null ? at : Math.min(next, at));
  for (const t of await rows()) {
    const chat = chats.agentChatOf(t.session);
    if (!chat) {
      await release(t.session);
      continue;
    }
    if (t.port === null) {
      follow(t.session);
      continue;
    }
    if (t.told === null) {
      try {
        await agents.tell(t.session, fill(WAKE, t));
        await sql().query("update test_desks set told = $3 where session = $1 and desk = $2 and port = $4", [t.session, PORT, now(), t.port]);
        later(now() + LINE_GRACE);
      } catch {
        // still in the turn that asked, or open in a terminal: its turn's end looks again
      }
      continue;
    }
    if (now() - t.told < LINE_GRACE) later(t.told + LINE_GRACE);
    else if (!working(chat)) await release(t.session);
  }
  return next;
}
