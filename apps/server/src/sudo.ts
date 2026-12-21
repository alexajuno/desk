import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { constants, userInfo } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { REPO, TEST, tilde } from "./config.ts";
import { run, shJoin } from "./proc.ts";

export const RUN = process.env.XDG_RUNTIME_DIR || "/tmp";
export const NAME = /^desk-sudo-[A-Za-z0-9]{10}$/;

const SUDO = TEST ? join(REPO, "apps/server/test/sudo") : "/usr/bin/sudo";
const PROMPT = "desk-sudo:password", STARTED = "desk-sudo:started";

const AS_ROOT = `mark=$1
shift
printf '%s\\n' "$mark"
printf '%s\\n' "$mark" >&2
exec 2>&1 </dev/null
exec -- "$@"`;

const AS_USER = `dir=$1 mark=$2
shift 2
"$@" >"$dir/out"
code=$?
! /usr/bin/grep -qaxF -- "$mark" "$dir/out" || printf '%s\\n' "$code" >"$dir/exit"
exit "$code"`;

export type Answer = "started" | "refused" | "again" | "gone";

export interface Ran { since: number; out: string; exit: number | null }

export interface Ask {
  id: string;
  tool: "sudo";
  input: { command: string; why: string; folder: string; who: string; user: string; checking: boolean; said: string; ran: Ran | null };
}

interface Waiting {
  ask: Ask;
  name: string;
  session: string;
  argv: string[];
  cwd: string;
  sudo: ChildProcess | null;
  settle: (answer: Answer) => void;
}

export class SudoError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Change = "ask" | "output";

const waiting = new Map<string, Waiting>();
const running = new Map<string, Pick<Waiting, "ask" | "session">>();
const listeners = new Set<(session: string, change: Change) => void>();
export const onChange = (fn: (session: string, change: Change) => void) => { listeners.add(fn); };
const tell = (w: Pick<Waiting, "session">, change: Change = "ask") => { for (const fn of listeners) fn(w.session, change); };

const UNSEEN = "[\\p{C}\\p{Zl}\\p{Zp}\\p{DI}\\u2800]|(?! )\\p{Zs}";
const escaped = (c: string) => {
  const code = c.codePointAt(0)!, hex = code.toString(16);
  return code < 0x80 ? `\\x${hex.padStart(2, "0")}` : code <= 0xffff ? `\\u${hex.padStart(4, "0")}` : `\\U${hex.padStart(8, "0")}`;
};

export const shown = (words: string[]) => words.map((w) => {
  if (!new RegExp(UNSEEN, "u").test(w.replace(/[\n\t]/g, ""))) return shJoin([w]);
  return `$'${w.replace(/[\\']/g, "\\$&").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(new RegExp(UNSEEN, "gu"), escaped)}'`;
}).join(" ");

const plain = (text: string) => text.replace(/\s+/g, " ").replace(new RegExp(UNSEEN, "gu"), escaped).trim();

export const asksOf = (session: string): Ask[] => [...running.values(), ...waiting.values()].filter((w) => w.session === session).map((w) => w.ask);
export const sessions = (): string[] => [...waiting.values()].map((w) => w.session);

export function ask(session: string, name: string, argv: string[], cwd: string, why: string, who: string): { answer: Promise<Answer>; drop: () => void } {
  for (const w of waiting.values()) if (w.name === name) end(w, "gone");
  let settle!: (answer: Answer) => void;
  const answer = new Promise<Answer>((done) => { settle = done; });
  const w: Waiting = {
    ask: { id: randomUUID(), tool: "sudo", input: { command: shown(argv), why: plain(why).slice(0, 500), folder: plain(tilde(cwd)), who, user: userInfo().username, checking: false, said: "", ran: null } },
    name, session, argv, cwd, sudo: null, settle,
  };
  waiting.set(w.ask.id, w);
  tell(w);
  return { answer, drop: () => end(w, "gone") };
}

function end(w: Waiting, answer: Answer) {
  if (!waiting.delete(w.ask.id)) return;
  w.sudo?.stdin?.end();
  w.settle(answer);
  tell(w);
}

const find = (session: string, id: string): Waiting => {
  const w = waiting.get(id);
  if (!w || w.session !== session) throw new SudoError(404, "The agent no longer asks for this command.");
  if (w.ask.input.checking) throw new SudoError(409, "sudo is still checking the password.");
  return w;
};

export const refuse = (session: string, id: string) => end(find(session, id), "refused");

export function enter(session: string, id: string, password: string) {
  const w = find(session, id);
  if (!password || /[\n\r\0]/.test(password)) throw new SudoError(422, "Type the password.");
  w.ask.input = { ...w.ask.input, checking: true, said: "" };
  if (w.sudo) w.sudo.stdin!.write(`${password}\n`);
  else start(w, password);
  tell(w);
}

const said = (text: string) => stripVTControlCharacters(text).split("\n").map((l) => l.trim()).filter((l) => l && l !== "Sorry, try again.").join(" ");

export function lockedUntil(failures: string, conf: string, now: number): { until: string; after: number } | null {
  const set = (name: string, otherwise: number) => Number(new RegExp(`^\\s*${name}\\s*=\\s*(\\d+)`, "m").exec(conf)?.[1] ?? otherwise);
  const times = [...failures.matchAll(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) .*\sV\s*$/gm)].map((m) => Date.parse(`${m[1]}T${m[2]}`));
  const last = Math.max(...times), after = set("deny", 3), ends = last + set("unlock_time", 600) * 1000;
  if (!after || times.filter((t) => last - t < set("fail_interval", 900) * 1000).length < after || ends <= now) return null;
  return { until: new Date(ends).toTimeString().slice(0, 5), after };
}

async function locked(): Promise<string> {
  if (TEST) return "";
  const { stdout } = await run(["faillock", "--user", userInfo().username], { timeout: 2 }).catch(() => ({ stdout: "" }));
  const lock = lockedUntil(stdout, await readFile("/etc/security/faillock.conf", "utf8").catch(() => ""), Date.now());
  return lock ? `The account is locked until ${lock.until}, after ${lock.after} wrong passwords, so sudo refuses the right one too.` : "";
}

function start(w: Waiting, password: string) {
  const sudo = spawn("/usr/bin/systemd-run", [
    "--user", "--scope", "--quiet", "--collect", "--expand-environment=no", `--unit=${w.name}`, "--",
    "/usr/bin/bash", "-p", "-c", AS_USER, "desk sudo", join(RUN, w.name), STARTED,
    SUDO, "-k", "-S", "-p", PROMPT, "--", "/usr/bin/bash", "-c", AS_ROOT, "desk sudo", STARTED, ...w.argv,
  ], { cwd: w.cwd, detached: true, stdio: ["pipe", "ignore", "pipe"] });
  w.sudo = sudo;
  let first: string | null = password, heard = "", started = false;
  const rests = async (why: string) => {
    w.ask.input = { ...w.ask.input, checking: false, said: (await locked()) || why };
    if (waiting.has(w.ask.id)) tell(w);
  };
  sudo.stdin.on("error", () => {});
  sudo.stderr.setEncoding("utf8").on("data", (text: string) => {
    if (started) return;
    heard += text;
    if (heard.includes(STARTED)) {
      started = true;
      follow(w, sudo);
      end(w, "started");
      return;
    }
    const at = heard.lastIndexOf(PROMPT);
    if (at < 0) return;
    const why = said(heard.slice(0, at).replaceAll(PROMPT, "\n"));
    heard = heard.slice(at + PROMPT.length);
    if (first === null) return void rests(why || "Sorry, try again.");
    sudo.stdin.write(`${first}\n`);
    first = null;
  });
  const ended = (why: string) => {
    if (w.sudo !== sudo) return;
    w.sudo = null;
    first = null;
    if (!started) void rests(why);
  };
  sudo.on("error", (error) => ended(error.message));
  sudo.on("close", () => ended(said(heard) || "sudo ended without running it."));
  sudo.unref();
}

const LOOK = 300, LINGER = 5000, TAIL = 65536, LINES = 100;

function tail(file: number): string {
  const { size } = fstatSync(file), from = Math.max(0, size - TAIL), bytes = Buffer.alloc(size - from);
  let text = bytes.toString("utf8", 0, readSync(file, bytes, 0, bytes.length, from));
  if (!from) text = text.replace(new RegExp(`^[^]*?^${STARTED}$\\n?`, "m"), "");
  const lines = stripVTControlCharacters(text).trimEnd().split("\n").slice(-LINES);
  return lines.map((l) => l.replace(/\r$/, "").replace(/.*\r/, "")).join("\n");
}

function follow({ ask: { id, input, tool }, session, name }: Waiting, sudo: ChildProcess) {
  let file: number;
  try {
    file = openSync(join(RUN, name, "out"), "r");
  } catch {
    return;
  }
  let ran: Ran = { since: Date.now(), out: "", exit: null };
  const put = () => running.set(id, { ask: { id, tool, input: { ...input, checking: false, said: "", ran } }, session });
  put();
  const show = (exit: number | null) => {
    const out = tail(file);
    if (out === ran.out && exit === ran.exit) return;
    ran = { ...ran, out, exit };
    put();
    tell({ session }, "output");
  };
  const looking = setInterval(() => show(null), LOOK).unref();
  sudo.on("close", (code, signal) => {
    clearInterval(looking);
    show(code ?? 128 + constants.signals[signal!]);
    closeSync(file);
    setTimeout(() => {
      running.delete(id);
      tell({ session }, "output");
    }, LINGER).unref();
  });
}

export function letGo() {
  for (const w of [...waiting.values()]) end(w, "again");
}
