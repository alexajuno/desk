// The test desks: each runs a session's folder on a port of its own, from 8791, on a fresh copy of the user's data, so
// that 8790 runs main only (2 Nov: "desk is an important part of the workflow on the machine, we can't allow it to be
// interrupted while i'm working, with experiments on certain things").
import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { DATA_DIR, HOME, PORT, REPO } from "./config.ts";
import * as db from "./db.ts";
import { sql } from "./db.ts";
import { run } from "./proc.ts";
import * as settings from "./settings.ts";
import * as turns from "./turns.ts";

// A request that cannot go on; the message says why.
export class Refused extends Error {}

const FIRST = 8791; // the test desks' ports count up from here
const GRACE = 120; // seconds a test desk stays its session's after it asked, whatever its turns do
const SLICE = "agents-test\\x2ddesk.slice";
// The highest memory peak of a test desk's unit in the journal was 2.5G, so only a runaway reaches these.
const MEMORY = ["MemoryHigh=3G", "MemoryMax=4G", "MemorySwapMax=256M"];

// Where a test desk's copy lives, in the cache, out of the data folder and out of the user's way.
export const dataOf = (port: number) => join(HOME, ".cache", "desk", `test-${port}`);
// The copy of 8790's database the test desk starts on (db.ts, DESK_DB_FROM).
export const dumpOf = (port: number) => join(dataOf(port), ".db", "copy.sqlite");
const unitOf = (port: number) => `desk-test-${port}`;
const snapshotOf = (session: string) => join(REPO, ".claude", "worktrees", `test-${session.slice(0, 8)}`);

interface Test { session: string; folder: string; code: string; port: number; told: number }

// ask, release and tick start and stop desks one at a time.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

const rows = async () => (await sql().query<Test>("select session, folder, code, port, told from test_desks where desk = $1", [PORT])).rows;
const rowOf = async (session: string) => (await rows()).find((t) => t.session === session) ?? null;
const now = () => Date.now() / 1000;
const where = (t: Pick<Test, "folder" | "code">) => (t.code === t.folder ? t.code : `${t.code}, a copy of ${t.folder} as it stood when you asked`);
const yours = (t: Test) =>
  `A test desk is yours on http://127.0.0.1:${t.port}: desk runs ${where(t)} there, on a fresh copy of the user’s data. Wait until http://127.0.0.1:${t.port}/version answers (its log: \`journalctl --user -u ${unitOf(t.port)}\`), then carry on where you stopped: test the path you changed there and screenshot it. Give it back once you have your screenshots: \`curl -s -X DELETE http://127.0.0.1:${PORT}/api/sessions/${t.session}/test\`. desk takes it back on its own once your turn and your teammates’ have ended.`;

async function checkout(folder: string) {
  const common = await agents.git(folder, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const mine = await agents.git(REPO, "rev-parse", "--path-format=absolute", "--git-common-dir");
  if (!common || common !== mine) throw new Refused(`${folder} is no checkout of ${REPO}: a test desk runs desk's code, from the folder you work on it in.`);
}

async function snapshot(into: string, main: string) {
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
}

async function unsnapshot(t: Pick<Test, "folder" | "code">) {
  if (t.code !== t.folder) await run(["git", "worktree", "remove", "--force", t.code], { cwd: REPO });
}

async function build(code: string) {
  const built = await run([join(code, "bin", "build")], { cwd: code, timeout: 300 })
    .catch((error: Error) => ({ code: 1, stdout: "", stderr: error.message }));
  if (built.code) throw new Refused(`bin/build failed in ${code}:\n${(built.stdout + built.stderr).trim().slice(-4000)}`);
}

// A fresh copy of the user’s data for the test desk on this port: the files as they are now, the settings, and a copy of the database,
// which the test desk loads into a new folder of its own, whose birth makes its chats' forks new (transcript.ts,
// forkOf). Whatever an earlier one on the port left goes first.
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

// Its copy goes once its session gives it back.
export async function drop(port: number) {
  if (!Number.isInteger(port) || port < FIRST) throw new Error(`no test desk on port ${port}`);
  await rm(dataOf(port), { recursive: true, force: true });
}

const free = (port: number) => new Promise<boolean>((ok) => {
  const s = createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true)));
});

// The lowest port from FIRST that no test desk holds and nothing else listens on.
async function portFor(held: Set<number>): Promise<number> {
  for (let port = FIRST; ; port++) if (!held.has(port) && (await free(port))) return port;
}

async function launch(port: number, code: string) {
  await stop(port);
  const env = { PORT: String(port), DESK_DATA: dataOf(port), DESK_DB_FROM: dumpOf(port), DESK_ENV: "test", PATH: process.env.PATH ?? "" };
  const r = await run(["systemd-run", "--user", `--unit=${unitOf(port)}`, "--collect", "--quiet", `--working-directory=${code}`,
    `--slice=${SLICE}`, ...MEMORY.flatMap((limit) => ["-p", limit]),
    ...Object.entries(env).map(([k, v]) => `--setenv=${k}=${v}`), process.execPath, join(code, "apps", "server", "src", "main.ts")]);
  if (r.code) throw new Refused(`The test desk on ${port} did not start: ${(r.stderr || r.stdout).trim()}`);
  const pid = Number((await run(["systemctl", "--user", "show", "-p", "MainPID", "--value", unitOf(port)])).stdout.trim());
  if (!pid) throw new Refused(`The test desk on ${port} ended as it started: journalctl --user -u ${unitOf(port)}`);
}

async function stop(port: number) {
  await run(["systemctl", "--user", "stop", unitOf(port)]);
  await run(["systemctl", "--user", "stop", `desk-host-${port}-*`, `desk-agyhost-${port}-*`]);
  await run(["systemctl", "--user", "reset-failed", unitOf(port)]);
}

async function scrap(t: Test) {
  await stop(t.port);
  await drop(t.port);
  await unsnapshot(t);
  await sql().query("delete from test_desks where session = $1 and desk = $2", [t.session, PORT]);
}

export async function ask(session: string, folder: string): Promise<{ message: string; url: string }> {
  if (!chats.agentChatOf(session)) throw new Refused("desk runs no such session: a test desk goes to a session desk runs.");
  await checkout(folder);
  const reply = await locked(async () => {
    const mine = await rowOf(session);
    const code = resolve(folder) === resolve(REPO) ? snapshotOf(session) : folder;
    try {
      if (code !== folder) await snapshot(code, folder);
      await build(code);
    } catch (error) {
      if (mine?.code !== code) await unsnapshot({ folder, code });
      throw error;
    }
    const port = mine?.port ?? await portFor(new Set((await rows()).map((t) => t.port)));
    const t = { session, folder, code, port, told: now() };
    await sql().query(`insert into test_desks (session, desk, folder, code, port, asked, told) values ($1, $2, $3, $4, $5, $6, $6)
      on conflict (session) do update set desk = $2, folder = $3, code = $4, port = $5, told = $6`, [session, PORT, folder, code, port, t.told]);
    if (mine && mine.code !== code) await unsnapshot(mine);
    try {
      if (!mine) await copy(port);
      await launch(port, code);
    } catch (error) {
      await scrap(t);
      throw error;
    }
    console.log(`test desk on ${port}: ${code} for ${session}`);
    return { t, again: mine !== null };
  });
  look();
  const url = `http://127.0.0.1:${reply.t.port}`;
  return { message: reply.again ? `desk starts again on ${where(reply.t)} at ${url}, on the same copy.` : yours(reply.t), url };
}

export function release(session: string): Promise<string> {
  return locked(async () => {
    const mine = await rowOf(session);
    if (!mine) return "You had no test desk.";
    await scrap(mine);
    console.log(`test desk on ${mine.port}: back from ${session}`);
    return `The test desk on ${mine.port} stopped, and its copy of the data is gone.`;
  });
}

let look: () => void = () => {}; // start's, once desk runs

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
          console.error("test desks", error);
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
    if (chat && now() - t.told < GRACE) later(t.told + GRACE);
    else if (!chat || !working(chat)) await release(t.session);
  }
  return next;
}
