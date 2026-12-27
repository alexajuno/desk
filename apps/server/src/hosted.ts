// rein's side of the session hosts (host.ts): starting one of the code checked out now when a session needs it, and at
// once beside one of older code, which drains; and asking each its things over its unix socket. Each rein port keeps
// its own, so a test copy's never meet the user's.
//
// Each host listens on a socket named by its version, rein-host-<port>-<version>.sock, so that one of new code starts
// beside one still running a turn. A new session starts on the host of the code checked out now; anything for a session
// goes to the host that holds it, and one idle on a host of older code moves to the newest on its next message (send).
// A host of older code takes no new session, closes each of its own once idle for IDLE_CLOSE (host.ts), and rein asks it
// to quit once it lists none (keepCurrent). Until 2 Nov one host ran on
// rein-host-<port>.sock, swapped only once every session had been quiet for 10 minutes, and on 2 Nov that took 46 ("i
// can't create new session for 10min. which is kinda suck", the user).
import { createHash } from "node:crypto";
import { mkdirSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { basename, dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { isAgyModel } from "./agy.ts";
import { DATA_DIR, HOME, PORT, REPO } from "./config.ts";
import { sleep, which } from "./proc.ts";
import type { Status, Task } from "./streamed.ts";
import { isAgy, pathOf } from "./transcript.ts";

type Provider = "claude" | "agy";

const RUN = process.env.XDG_RUNTIME_DIR || "/tmp";
const NAMED = new RegExp(`^rein-host-${PORT}-([0-9a-f]{12})\\.sock$`);
const AGY_NAMED = new RegExp(`^rein-agyhost-${PORT}-([0-9a-f]{12})\\.sock$`);
const socketOf = (version: string, provider: Provider = "claude") =>
  join(RUN, `rein-${provider === "agy" ? "agyhost" : "host"}-${PORT}-${version}.sock`);
const providerOfSocket = (socket: string): Provider => (AGY_NAMED.test(basename(socket)) ? "agy" : "claude");
const HOST = join(REPO, "apps", "server", "src", "host.ts");
const AGY_HOST = join(REPO, "apps", "server", "src", "agyhost.ts");
// The files a host runs, whose content is its version: the same list as host.ts's VERSION, or rein takes every host for
// an older one and starts another beside it, on the same socket, each time one says hello.
const CODE = ["host", "streamed"].map((f) => join(dirname(HOST), `${f}.ts`));
const AGY_CODE = ["agyhost", "agy"].map((f) => join(dirname(AGY_HOST), `${f}.ts`));
const LOG = join(HOME, ".cache", "rein", `host-${PORT}.log`);
const AGY_LOG = join(HOME, ".cache", "rein", `agyhost-${PORT}.log`);
const UNIT = `rein-host-${PORT}`;
const AGY_UNIT = `rein-agyhost-${PORT}`;

export interface HostRow {
  id: string;
  cwd: string;
  working: boolean;
  since: number;
  tasks: number; // running in the background
  watchers: number;
}

// A host that answers: its socket, and the version of the code it runs.
interface Host {
  socket: string;
  version: string;
  provider: Provider;
}

export type Content = string | Record<string, unknown>[];

// What a session starts with (host.ts): where it runs, and for a chat that keeps its own, the model and effort it was
// given, its agent (one of the user's agents in ~/.claude/agents, as `claude --agent` runs it), and the folders it may
// reach beside its own. Nothing else: the session runs as the user's `claude` does.
export interface StartOptions {
  id?: string;
  resume?: boolean;
  cwd: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  additionalDirectories?: string[];
  agent?: string;
  settings?: Record<string, unknown>;
  env?: Record<string, string>;
  message?: Content;
  uuid?: string;
  resumeAt?: string;
  compact?: boolean;
}

// The version a host of the code checked out now would report (host.ts computes it the same way).
const hashFiles = (files: string[]) => files.reduce((h, f) => h.update(readFileSync(f)), createHash("sha1")).digest("hex").slice(0, 12);
const current = (provider: Provider = "claude") => hashFiles(provider === "agy" ? AGY_CODE : CODE);
export const version = () => current("claude");

export class HostError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function call<T>(socket: string, method: string, path: string, body?: unknown, timeout = 30_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest({ socketPath: socket, path, method, timeout, headers: data ? { "content-type": "application/json" } : {} }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        let json: unknown = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = { message: text };
        }
        if ((res.statusCode ?? 500) >= 400) {
          const j = json as { detail?: string; message?: string } | null;
          reject(new HostError(j?.detail ?? j?.message ?? `The session host answered ${res.statusCode}`, res.statusCode ?? 500));
        } else resolve(json as T);
      });
    });
    req.on("timeout", () => req.destroy(new HostError("The session host did not answer", 504)));
    req.on("error", reject);
    req.end(data);
  });
}

const versionAt = async (socket: string) => (await call<{ version: string }>(socket, "GET", "/version", undefined, 2000)).version;

// The sockets a host of this rein may listen on: one per version that ran.
function sockets(): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(RUN);
  } catch {
    // no runtime folder, so no host
  }
  return names.filter((n) => NAMED.test(n) || AGY_NAMED.test(n)).map((n) => join(RUN, n));
}

let known: Host[] = []; // the hosts at the last look

// The hosts that answer now.
async function look(): Promise<Host[]> {
  const found = await Promise.all(sockets().map(async (socket): Promise<Host | null> => {
    const provider = providerOfSocket(socket);
    const pattern = provider === "agy" ? AGY_NAMED : NAMED;
    try {
      return { socket, version: await versionAt(socket), provider };
    } catch (e) {
      // One too busy to answer still runs, of the version it said before, or its socket's name says.
      if (e instanceof HostError && e.status === 504)
        return { socket, version: known.find((h) => h.socket === socket)?.version ?? pattern.exec(basename(socket))?.[1] ?? "", provider };
      // Nothing listens there: a host that ended left it, unless one is starting, which may be about to listen on it.
      if ((e as NodeJS.ErrnoException).code === "ECONNREFUSED" && !launching[provider]) rmSync(socket, { force: true });
      return null;
    }
  }));
  return (known = found.filter((h): h is Host => h !== null));
}

// Start a host of the code checked out now, on the socket of its version, in a systemd scope of its own, so that
// rein.service's restart, which stops everything in its cgroup, leaves it and its sessions running (on 15 Oct one
// restart of rein killed every session it had started); its output goes to LOG.
async function launch(version: string, provider: Provider): Promise<Host> {
  const socket = socketOf(version, provider);
  const log = provider === "agy" ? AGY_LOG : LOG;
  const entry = provider === "agy" ? AGY_HOST : HOST;
  const unit = provider === "agy" ? AGY_UNIT : UNIT;
  mkdirSync(dirname(log), { recursive: true });
  const out = openSync(log, "a");
  const node = process.execPath;
  const args = provider === "agy"
    ? ["--socket", socket, "--data", DATA_DIR, "--rein", `http://127.0.0.1:${PORT}`]
    : ["--socket", socket, "--rein", `http://127.0.0.1:${PORT}`]; // the host tells rein what each session does (turns.ts)
  const argv = which("systemd-run")
    ? ["systemd-run", "--user", "--scope", "--slice=agents.slice", `--unit=${unit}-${Date.now()}`, "--collect", "--quiet", "--", node, entry, ...args]
    : [node, entry, ...args];
  const { sessionEnv } = await import("./agents.ts");
  spawn(argv[0], argv.slice(1), { cwd: REPO, env: await sessionEnv(), detached: true, stdio: ["ignore", out, out] }).unref();
  for (let i = 0; i < 100; i++) {
    try {
      return { socket, version: await versionAt(socket), provider };
    } catch {
      await sleep(100);
    }
  }
  throw new Error(`The ${provider === "agy" ? "agy " : ""}session host did not start; see ${log}`);
}

// A start under way, one at a time: a session's and rein's tick could otherwise start two hosts on the same socket, and
// the second would leave the first running with no way in.
const launching: Record<Provider, Promise<Host> | null> = { claude: null, agy: null };

// The host of the code checked out now, started if none answers.
function newest(provider: Provider = "claude"): Promise<Host> {
  return (launching[provider] ??= (async () => {
    try {
      const version = current(provider);
      return (await look()).find((h) => h.provider === provider && h.version === version) ?? (await launch(version, provider));
    } finally {
      launching[provider] = null;
    }
  })());
}

// Which hosts answer now: none, or one of the code checked out now among them, or only older ones; and which holds
// each session (sessions).
export async function standing(): Promise<"none" | "current" | "older"> {
  const hosts = await look();
  await sessions(true);
  return !hosts.length ? "none" : hosts.some((h) => h.version === current(h.provider)) ? "current" : "older";
}

// rein's tick: each host of older code is asked to quit once it lists no session, and refuses while one works, so a
// later tick asks again. Once code lands, a host of it starts at once, beside the older ones, which take no new session.
export async function keepCurrent(): Promise<void> {
  const hosts = await look();
  const older = hosts.filter((h) => h.version !== current(h.provider));
  if (!older.length) return;
  const staleProviders = new Set<Provider>();
  for (const h of older) {
    staleProviders.add(h.provider);
    try {
      if (!(await call<HostRow[]>(h.socket, "GET", "/sessions", undefined, 3000)).length) await call(h.socket, "POST", "/quit", {}, 5000);
    } catch {
      // busy, or gone already
    }
  }
  for (const provider of staleProviders) await newest(provider);
}

const listed = new Map<string, HostRow[]>(); // what each host last listed, by its socket
const where = new Map<string, string>(); // each session, by the socket of the host that holds it
let cached: [number, HostRow[]] = [0, []];

// The sessions every host holds now; none when no host runs (rein starts one only when a session needs it). A host too
// busy to answer in time still holds what it last listed: read as none, every working session would be your turn.
export async function sessions(fresh = false): Promise<HostRow[]> {
  if (!fresh && performance.now() - cached[0] < 300) return cached[1];
  const all = sockets();
  await Promise.all(all.map(async (socket) => {
    try {
      listed.set(socket, await call<HostRow[]>(socket, "GET", "/sessions", undefined, 3000));
    } catch (e) {
      if (!(e instanceof HostError && e.status === 504)) listed.delete(socket); // otherwise no host there
    }
  }));
  where.clear();
  for (const [socket, rows] of listed) {
    if (!all.includes(socket)) listed.delete(socket);
    else for (const r of rows) where.set(r.id, socket);
  }
  cached = [performance.now(), [...listed.values()].flat()];
  return cached[1];
}

export async function holds(id: string | null | undefined): Promise<HostRow | null> {
  return id ? (await sessions(true)).find((r) => r.id === id) ?? null : null;
}

// The socket of the host holding the session, as last listed; with none, the newest's, where each session starts.
const at = (id: string) => where.get(id) ?? socketOf(current());

// Each session starts on the host of the code checked out now. One an older host still holds stays there, as one host
// would refuse a second process of a session it holds.
export async function start(o: StartOptions): Promise<HostRow> {
  if (o.resume && o.id && !pathOf(o.id)) o = { ...o, resume: false }; // never got a message: starts afresh, under the same id
  const provider: Provider = isAgyModel(o.model) || isAgy(o.id) ? "agy" : "claude";
  const host = await newest(provider);
  if (o.id && (await holds(o.id)) && where.get(o.id) !== host.socket) throw new HostError("An older session host still holds this session", 409);
  const row = await call<HostRow>(host.socket, "POST", "/sessions", o);
  where.set(row.id, host.socket);
  cached = [0, []];
  return row;
}

// Now: Claude reads it at once, as Claude Code's send now (host.ts, /send). A session idle on a host of older code, not
// working or running a task, moves to the newest instead: closed there, and the 404 tells the caller to start
// it again with the message (agents.ts, tell), as one the host closed.
export async function send(id: string, content: Content, uuid?: string, now = false, compact = false): Promise<HostRow> {
  const socket = at(id), provider = providerOfSocket(socket), row = listed.get(socket)?.find((r) => r.id === id);
  if (socket !== socketOf(current(provider), provider) && row && !row.working && !row.tasks) {
    await close(id);
    throw new HostError("It moves to the newest session host", 404);
  }
  return call<HostRow>(socket, "POST", `/sessions/${id}/send`, { content, ...(uuid ? { uuid } : {}), ...(now ? { priority: "now" } : {}), ...(compact ? { compact } : {}) });
}

export const withdraw = async (id: string, uuid: string) => (await call<{ withdrawn: boolean }>(at(id), "POST", `/sessions/${id}/withdraw`, { uuid })).withdrawn;

export const interrupt = (id: string) => call(at(id), "POST", `/sessions/${id}/interrupt`, {});
export const commands = (id: string) => call<{ name: string; description: string; argumentHint?: string }[]>(at(id), "GET", `/sessions/${id}/commands`);
export const settings = (id: string, set: { model?: string; effort?: StartOptions["effort"] }) => call<HostRow>(at(id), "POST", `/sessions/${id}/settings`, set);
export const context = (id: string) => call<{ tokens: number; max: number; percent: number; parts: { name: string; tokens: number }[]; buffer: number; window?: number; compactsAt?: number }>(at(id), "GET", `/sessions/${id}/context`);
// The model and effort the session sends with its next request, as Claude Code says; effort null when it sends none.
export const runs = async (id: string) => (await call<{ runs: { model: string; effort: string | null } }>(at(id), "GET", `/sessions/${id}/runs`)).runs;

// The session runs in the folder from its next start: the host ends its process once its turn ends, and messages that
// came meanwhile start it again there. Refused while a task runs in the background, which would end with the process.
export const move = (id: string, cwd: string) => call<HostRow>(at(id), "POST", `/sessions/${id}/move`, { cwd });

// /compact goes in as the session's turn ends, and the note once the compaction has (host.ts).
export const compact = (id: string, focus: string, note: string, failed: string) => call<HostRow>(at(id), "POST", `/sessions/${id}/compact`, { focus, note, failed });

// The session's event stream from the host holding it (host.ts says what comes over it).
export const events = (id: string) => new WebSocket(`ws+unix://${at(id)}:/sessions/${id}/events`);

export const live = (id: string) => new Promise<{ status: Status | null; tasks: Task[] }>((resolve, reject) => {
  const ws = events(id), late = setTimeout(() => ws.terminate(), 3000);
  ws.once("message", (data) => {
    const { status = null, tasks = [] } = JSON.parse(String(data)) as { status?: Status | null; tasks?: Task[] };
    resolve({ status, tasks });
    ws.close();
  });
  ws.once("error", reject);
  ws.once("close", () => {
    clearTimeout(late);
    reject(new HostError("The session host did not answer", 504));
  });
});

// Close the session's process; its transcript stays, and its next message starts it again. The host answers once the
// process has ended (15 s at most), so that it can start again at once on any host.
export async function close(id: string): Promise<void> {
  await call(at(id), "POST", `/sessions/${id}/close`, {});
  cached = [0, []];
}
