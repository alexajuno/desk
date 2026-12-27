import { accessSync, constants, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { delimiter, join } from "node:path";
import { PORT, TEST } from "./config.ts";
import { run, sleep, which } from "./proc.ts";
import * as window from "./window.ts";

const RUN = process.env.XDG_RUNTIME_DIR || "/tmp";
const CLASS = TEST ? "agent-watch" : "rein-run";
const socketOf = (session: string) => join(RUN, `rein-run-${PORT}-${session}.sock`);
const unitOf = (session: string) => `rein-run-${PORT}-${session}`;

const WRAPPER = `cmd=$1; login=$2; shell=$3
printf '\\033[2m'
printf '%s\\n' "$cmd" | sed -e '1s/^/$ /' -e '2,$s/^/  /'
printf '\\033[0m'
trap : INT
"$shell" -c "$cmd"
code=$?
trap - INT
[ "$code" -eq 0 ] || printf '\\033[31mexit %s\\033[0m\\n' "$code"
exec "$login" -l`;

const kitty = (session: string, ...args: string[]) => run(["kitty", "@", "--to", `unix:${socketOf(session)}`, ...args], { timeout: 10 });

async function alive(session: string): Promise<boolean> {
  if (!existsSync(socketOf(session))) return false;
  try {
    return (await kitty(session, "ls")).code === 0;
  } catch {
    return false;
  }
}

const say = (r: { stdout: string; stderr: string }) => (r.stderr || r.stdout).trim().split("\n").pop() ?? "";

async function raise(session: string) {
  if (TEST) return;
  const pid = Number((await run(["systemctl", "--user", "show", "-p", "MainPID", "--value", unitOf(session)], { timeout: 10 })).stdout.trim());
  if (pid > 0) await window.raisePid(pid).catch(() => false);
}

export class RunError extends Error {}

export const SHELLS = ["bash", "fish"];

const opening = new Map<string, Promise<unknown>>();

export function open(session: string, command: string, folder: string, title: string, shell = "bash"): Promise<{ tab: boolean }> {
  const turn = (opening.get(session) ?? Promise.resolve()).then(() => start(session, command, folder, title, shell));
  const done = turn.then(() => undefined, () => undefined).finally(() => {
    if (opening.get(session) === done) opening.delete(session);
  });
  opening.set(session, done);
  return turn;
}

async function start(session: string, command: string, folder: string, title: string, shell: string): Promise<{ tab: boolean }> {
  if (!SHELLS.includes(shell)) throw new RunError(`Only ${SHELLS.join(" and ")} blocks run here.`);
  if (!which(shell)) throw new RunError(`${shell} is not installed here.`);
  if (!which("kitty")) throw new RunError("kitty is not installed here.");
  const login = userInfo().shell || "/bin/sh";
  const first = command.split("\n").find((l) => l.trim()) ?? command;
  const tabTitle = first.trim().slice(0, 40);
  if (await alive(session)) {
    const r = await kitty(session, "launch", "--type=tab", "--cwd", folder, "--tab-title", tabTitle, "bash", "-c", WRAPPER, "rein", command, login, shell);
    if (r.code) throw new RunError(`kitty said: ${say(r)}`);
    await raise(session);
    return { tab: true };
  }
  rmSync(socketOf(session), { force: true });
  const argv = [
    "systemd-run", "--user", "--collect", "--quiet", `--unit=${unitOf(session)}`,
    "kitty", "--class", CLASS, "--title", title.slice(0, 80), "--listen-on", `unix:${socketOf(session)}`, "--directory", folder,
    "bash", "-c", WRAPPER, "rein", command, login, shell,
  ];
  let r = await run(argv, { timeout: 10 });
  if (r.code && /already|exists|loaded/i.test(r.stderr)) {
    await sleep(700);
    r = await run(argv, { timeout: 10 });
  }
  if (r.code) throw new RunError(`systemd-run said: ${say(r)}`);
  for (let n = 0; n < 50; n++) {
    if (await alive(session)) return { tab: false };
    await sleep(100);
  }
  throw new RunError("kitty opened no window within 5 s.");
}

const LINES = 300, CHARS = 30_000;

export async function read(session: string): Promise<{ text: string; lines: number; cut: boolean } | null> {
  if (!(await alive(session))) return null;
  const r = await kitty(session, "get-text", "--extent", "all");
  if (r.code) return null;
  const all = r.stdout.split("\n").map((l) => l.replace(/\s+$/, ""));
  while (all.length && !all[all.length - 1]) all.pop();
  let lines = all.slice(-LINES), cut = all.length > lines.length;
  let text = lines.join("\n");
  if (text.length > CHARS) {
    text = text.slice(-CHARS);
    cut = true;
  }
  return { text, lines: text.split("\n").length, cut };
}

let known: { at: number; names: string[] } | null = null;

export function programs(): string[] {
  if (known && Date.now() - known.at < 5 * 60_000) return known.names;
  const names = new Set<string>();
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!/^[\w.+-]+$/.test(name) || names.has(name)) continue;
      try {
        const path = join(dir, name);
        if (!statSync(path).isFile()) continue;
        accessSync(path, constants.X_OK);
        names.add(name);
      } catch {
      }
    }
  }
  known = { at: Date.now(), names: [...names].sort() };
  return known.names;
}
