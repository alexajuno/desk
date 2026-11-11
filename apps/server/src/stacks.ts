// A repo's checks run in the pool (~/projects/pool, its HTTP API on 127.0.0.1:7790): its line of checks, and its pods that
// scale with the line and with the room the machine has, where desk ran one check at a time on one stack in the repo's
// main checkout ("we need to increase the pool for api. currently there are too many issues waiting to be tested and
// linting", "we should define the problem and make it a module, reusable", the user, 11 Nov; the desk issues "A reusable
// check pool that scales with the machine" and "desk sends its checks to the pool"). desk keeps what is its own: how a
// session asks, and what it is told.
//
// A session asks with POST /api/issues/<slug>/check and its worktree, once a step's code is committed, so it knows it waits
// its turn ("we shouldn't use the hook and swap for a pool, because the agent doesn't acknowledge of this single
// instance", the user, 9 Nov), and codes the next step meanwhile, its checked one waiting in its steps until the result
// comes ("if it just keeps coding and checks come back later and edit back later would be faster", "maybe step 1 can be
// marked as in wait status", the user, 11 Nov). desk hands the worktree to the pool, which answers where the check stands;
// the pool POSTs the whole check to desk as it ends, and desk messages the session what passed and what failed, at once or
// after its turn. The pool_checks table (db.ts) holds which of the pool's checks belong to which issue, so that a result finds
// its session, and a result a desk that was down missed is read from the pool as desk starts and while it runs.
//
// The checks themselves are the pool's: the repo's spec there (~/.config/pool/repos/<name>.json) lists them. The repo's
// main checkout still holds .claude/desk-stack.json for the guard, which refuses a session the stack's tools (guard.ts),
// and for bin/stack-composer, which adds a package.
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import * as agents from "./agents.ts";
import { PORT, REPO } from "./config.ts";
import { sql } from "./db.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import { run } from "./proc.ts";

const POOL = process.env.POOL_URL ?? "http://127.0.0.1:7790";
const SHOWN = 80; // lines of a failed check's output the message holds; the log holds all of it
const SWEEP = 15_000; // ms between looks at the pool for results a callback did not bring

// The pool's check (~/projects/pool/src/pool.ts): its result comes once it ended.
export interface Result { code: number; head: string | null; checks: { name: string; passed: boolean }[]; written: string[]; patch: string | null; error: string | null; log: string; seconds: number }
export interface Pooled { id: string; repo: string; worktree: string; asked: number; started: number | null; pod: number | null; why: string | null; result?: Result }

// A row of the pool_checks table: a check of the pool's that an issue's session asked for, and the desk it asked.
interface Check { id: string; slug: string; worktree: string }

// A request that cannot go on; the message says why.
export class Refused extends Error {}

const now = () => Date.now() / 1000;
const rows = async () => (await sql().query<Check>("select id, slug, worktree from pool_checks where desk = $1 order by asked", [PORT])).rows;

// One call to the pool; its refusals say why, and a pool that does not answer says how to start it.
async function pool<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${POOL}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Refused(`The pool does not answer at ${POOL}: start it with systemctl --user start pool, then ask again.`);
  }
  const data = (await r.json().catch(() => ({}))) as { detail?: string };
  if (!r.ok) throw new Refused(data.detail ?? `The pool answered ${r.status} to ${method} ${path}.`);
  return data as T;
}

// The main checkout of the worktree's repo, which holds its stack's file.
async function mainOf(worktree: string): Promise<string> {
  const r = await run(["git", "-C", worktree, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"]);
  const [common, top] = r.stdout.trim().split("\n");
  if (r.code || !common || !top) throw new Refused(`${worktree} is not a git worktree.`);
  const main = dirname(common);
  if (resolve(top) !== resolve(worktree)) throw new Refused(`Give the worktree's own folder, ${top}, not a folder inside it.`);
  if (resolve(top) === resolve(main)) throw new Refused(`${main} is the main checkout: ask from the worktree you code in.`);
  return main;
}

// The stack's name, from its file in the main checkout, such as genai-api.
async function nameOf(main: string): Promise<string> {
  const file = join(main, ".claude", "desk-stack.json");
  let stack: { name?: unknown };
  try {
    stack = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Refused(`${main} has no stack: desk runs checks only for a repo whose main checkout has ${file}.`);
  }
  if (typeof stack.name !== "string" || !stack.name) throw new Refused(`${file} names no stack: give it a "name".`);
  return stack.name;
}

const GO_ON = "Tick the step you committed as waiting in your steps, and go on to the next step: desk messages you here with " +
  "the result, at once or after your turn. When you have nothing left to code, end your turn on Waiting on the stack.";

// The issue's session asks for a check of its worktree's code: the pool runs it now in a free pod, or it waits for one,
// and the message says which, and why. A check takes the worktree as it stands when it starts, so asking while one waits
// changes nothing (the pool keeps one), and asking while one runs puts one more in line after it. Either way desk
// messages the session each result, and the session codes on meanwhile.
export async function ask(i: Issue, worktree: string): Promise<{ message: string; place: number }> {
  worktree = resolve(worktree);
  await nameOf(await mainOf(worktree));
  const c = await pool<Pooled>("POST", "/checks", { worktree, callback: `http://127.0.0.1:${PORT}/api/issues/${i.slug}/check/result` });
  await sql().query("insert into pool_checks (id, slug, desk, worktree, asked) values ($1, $2, $3, $4, $5) on conflict (id) do nothing", [c.id, i.slug, PORT, worktree, now()]);
  const place = (await line()).filter((x) => x.repo === c.repo && x.started === null).findIndex((x) => x.id === c.id) + 1;
  if (c.started !== null) return { message: `Checking now: ${c.repo}’s pool runs your worktree’s code in pod ${c.pod}, as it stands, uncommitted files included. ${GO_ON}`, place: 0 };
  return { message: `Queued, number ${place} in line for ${c.repo}’s pool${c.why ? ` (${c.why})` : ""}: it checks your worktree as it stands when a pod is free. ${GO_ON}`, place };
}

// The pool's line, the checks waiting and running.
const line = async () => (await pool<{ line: Pooled[] }>("GET", "/checks")).line;

const COMPOSER = join(REPO, "bin", "stack-composer");
const COMPOSER_SECONDS = 600; // a resolve that cannot finish in 10 minutes is not coming back

// The issue's session adds, changes or removes a package of its worktree: composer runs in the stack's container on the
// worktree's path and writes only composer.json and composer.lock there, no vendor (bin/stack-composer). It runs at
// once, outside the line, since it touches nothing in main; the check installs the lock's packages there as it did
// before ("it should be able to add packages", "don't install the vendor dir in worktree", the user, 11 Nov).
export async function packages(worktree: string, command: unknown, names: unknown): Promise<string> {
  worktree = resolve(worktree);
  if (typeof command !== "string" || !Array.isArray(names) || !names.length || names.some((n) => typeof n !== "string")) {
    throw new Refused('Send {"worktree": "<its folder>", "command": "require", "packages": ["vendor/name:^1.0"]}: command is require, remove or update.');
  }
  const main = await mainOf(worktree);
  await nameOf(main);
  let r;
  try {
    r = await run([COMPOSER, main, worktree, command, ...names], { timeout: COMPOSER_SECONDS });
  } catch (error) {
    throw new Refused(error instanceof Error ? error.message : String(error));
  }
  const output = `${r.stdout}${r.stderr}`.trim();
  if (r.code) throw new Refused(output || `bin/stack-composer exited ${r.code}.`);
  return output;
}

// The issue leaves the line, and checks of its that run stop.
export async function release(slug: string): Promise<string> {
  const mine = (await sql().query<Check>("delete from pool_checks where slug = $1 and desk = $2 returning id, slug, worktree", [slug, PORT])).rows;
  if (!mine.length) return "You had no check running or waiting.";
  let running = false;
  for (const c of mine) {
    const gone = await pool<Pooled>("DELETE", `/checks/${c.id}`).catch(() => null);
    if (gone?.started != null) running = true;
  }
  return running ? "Your check stopped." : "Out of the line for a check.";
}

// Who runs and who waits in the pool, for the user and for sessions: its line, and each repo's pods.
export async function lines(): Promise<{ line: Pooled[]; status: unknown }> {
  return { line: await line(), status: await pool("GET", "/status") };
}

// What a run's output says: each check passed or failed, the lines a failed one printed, and the files the checks
// wrote back to the worktree (Pint's fixes), or the patch that holds them when the session edited those lines since.
export function readOutput(text: string) {
  const plain = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  const passed: string[] = [], failed: { name: string; lines: string[] }[] = [], written: string[] = [];
  let patch: string | null = null;
  let section: string[] = [], into: "check" | "written" | null = null;
  for (const line of plain.split("\n")) {
    const result = /^== (.+): (passed|failed)$/.exec(line);
    if (result) {
      if (result[2] === "passed") passed.push(result[1]);
      else {
        // Every failure's headline first, such as Pest's FAILED lines and its count, then the first ones in full.
        const kept = section.filter((l) => l.trim() && !/^\s*[.⨯x!s-]+\s*$/.test(l));
        const heads = kept.filter((l) => /^\s*(FAILED|ERROR)\b|^\s*Tests:\s|\[ERROR\]|"result":"fail"/.test(l));
        failed.push({ name: result[1], lines: [...heads, ...(heads.length ? [""] : []), ...kept.slice(0, SHOWN)] });
      }
      into = null;
    } else if (line === "== written back to the worktree:") into = "written";
    else if (line.startsWith("== kept as a patch: ")) [patch, into] = [line.slice("== kept as a patch: ".length).trim(), null];
    else if (line.startsWith("== ")) [section, into] = [[], "check"];
    else if (into === "written" && line.trim()) written.push(line.trim());
    else if (into === "check") section.push(line);
  }
  return { passed, failed, written, patch };
}

// The check ended in the pool: its row goes, and its session hears the result.
export async function heard(c: Pooled) {
  const mine = (await sql().query<Check>("delete from pool_checks where id = $1 and desk = $2 returning id, slug, worktree", [c.id, PORT])).rows[0];
  if (!mine) return; // its issue let it go, or desk told it already
  if (!(await store.exists(mine.slug))) return;
  const output = c.result ? await readFile(c.result.log, "utf8").catch(() => "") : "";
  // A session that cannot be told (no chat) is the issue's to sort out, not the pool's: the pool hears it was told.
  await agents.say(await store.load(mine.slug), resultMessage(mine, c, output)).catch((error) => console.error("check", mine.slug, error));
}

// The message the session gets with its check's result.
// It names the commit it checked, so the session knows which waiting steps it covers, while it codes a later one.
export function resultMessage(c: Pick<Check, "worktree" | "slug">, check: Pick<Pooled, "id" | "repo" | "result">, output: string): string {
  const r = check.result;
  if (!r) return `The pool lost your check of ${c.worktree}: ask again.`;
  const { failed } = readOutput(output);
  const passed = r.checks.filter((x) => x.passed).map((x) => x.name);
  const took = r.seconds >= 90 ? `${Math.round(r.seconds / 60)} min` : `${r.seconds} s`;
  const what = `${c.worktree}${r.head ? ` at ${r.head.slice(0, 7)}` : ""}`;
  const back = r.written.length ? ` The checks changed ${r.written.length === 1 ? "this file" : "these files"} in your worktree, which you commit: ${r.written.join(", ")}.` : "";
  const missed = r.patch ? ` You edited what the checks fixed since, so their fixes are in ${r.patch}: apply it with git apply --3way, and commit.` : "";
  const full = ` The whole output: ${r.log}.`;
  if (r.code === 0) return `Your check of ${what} passed in ${took}: ${passed.join(", ")}. Tick done the waiting steps whose commits it covers.${back}${missed}${full}`;
  if (r.code === 2 || !failed.length) return `desk could not check ${what}: ${(r.error ?? `the pool ended it with ${r.code}`).replace(/\.$/, "")}.${full} Ask again once that is fixed.`;
  const shown = failed.map((f) => `${f.name} failed:\n\n\`\`\`\n${f.lines.join("\n")}\n\`\`\``).join("\n\n");
  return `Your check of ${what} failed in ${took}${passed.length ? `; ${passed.join(", ")} passed` : ""}.${back}${missed}\n\n${shown}\n\n${full.trim()} ` +
    `Fix each failure under the step it belongs to, as a sub-step of its own with its own commit, then ask for a check again.`;
}

// The results a callback did not bring, because desk was down or restarting as the check ended: each check of this desk's
// that the pool has ended is told, and one it has forgotten is told as lost.
async function sweep() {
  for (const c of await rows()) {
    const seen = await fetch(`${POOL}/checks/${c.id}`).catch(() => null);
    if (!seen) return; // the pool does not answer: try again later
    if (seen.status === 404) await heard({ id: c.id, repo: "", worktree: c.worktree, asked: 0, started: null, pod: null, why: null });
    else if (seen.ok) {
      const found = (await seen.json()) as Pooled;
      if (found.result) await heard(found).catch((error) => console.error("check", c.slug, error));
    }
  }
}

// As desk starts, it reads the results it missed, and keeps looking every few seconds. A test desk drops the rows its copy of
// the table brought from 8790's.
export async function start() {
  await sql().query("delete from pool_checks where desk != $1", [PORT]);
  const again = () => sweep().catch((error) => console.error("checks", error));
  void again();
  setInterval(again, SWEEP).unref();
}
