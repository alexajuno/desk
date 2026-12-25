import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import * as chats from "./chats.ts";
import { PORT } from "./config.ts";
import * as db from "./db.ts";
import * as rootruns from "./rootruns.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";

const HOST = new RegExp(`/desk-host-${PORT}-[^/]*\\.scope$`);
const CURSOR = "journal cursor";
const REACH = 4 << 20;

interface Sudo { id: string; at: number; text: string; session?: string | null }

const sudos = new Map<number, Sudo>();

const keep = (cursor: string) =>
  db.sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [CURSOR, cursor]);

export async function read(lines: AsyncIterable<string> | Iterable<string>) {
  for await (const line of lines) {
    try {
      const record = JSON.parse(line) as Record<string, unknown>;
      await take(record);
      await keep(String(record.__CURSOR));
    } catch (error) {
      console.error("desk: a sudo record in the journal", error);
    }
  }
}

async function take(record: Record<string, unknown>) {
  const message = Array.isArray(record.MESSAGE) ? Buffer.from(record.MESSAGE as number[]).toString("utf8") : String(record.MESSAGE ?? "");
  const said = /^\s*\S+ : (\(command continued\) )?([^]*)$/.exec(message);
  if (!said || !HOST.test(String(record._SYSTEMD_CGROUP ?? ""))) return;
  const [, continued, text] = said, pid = Number(record._PID);
  let sudo = sudos.get(pid);
  if (continued) {
    if (!sudo) return;
    sudo.text += ` ${text}`;
  } else {
    sudos.delete(pid);
    if (!/^(HOST|TTY|PWD|CHROOT)=/.test(text)) return;
    sudo = { id: String(record.__CURSOR), at: Number(record.__REALTIME_TIMESTAMP) / 1000, text };
    sudos.set(pid, sudo);
    if (sudos.size > 100) sudos.delete(sudos.keys().next().value!);
  }
  const cut = sudo.text.indexOf(" ; COMMAND=");
  if (cut < 0) return;
  const head = sudo.text.slice(0, cut + 3), command = sudo.text.slice(cut + " ; COMMAND=".length);
  if (!/^(\/|sudoedit )/.test(command)) return;
  if (sudo.session === undefined) {
    sudo.session = await chatOf(pid, sudo.at);
    if (!sudo.session) console.error(`desk: a command ran as root, in a chat desk cannot tell: ${command}`);
  }
  if (!sudo.session) return;
  await rootruns.add(sudo.session, {
    id: sudo.id, at: sudo.at, user: / ; USER=([^ ;]+) ; /.exec(` ; ${head}`)?.[1] ?? "root", command,
    folder: / ; PWD=(.*?) ; /.exec(` ; ${head}`)?.[1] ?? null, exit: null,
  });
}

async function chatOf(pid: number, at: number): Promise<string | null> {
  const own = chats.agentChatOf(await sessionInEnvironment(pid));
  if (own) return own.session;
  const running = turns.open().map((s) => s.id).filter((id) => chats.agentChatOf(id) && ranCommandAt(id, at));
  return running.length === 1 ? running[0] : null;
}

async function sessionInEnvironment(pid: number): Promise<string | null> {
  if ((await readFile(`/proc/${pid}/comm`, "utf8").catch(() => "")) !== "sudo\n") return null;
  for (let at = pid, up = 0; at > 1 && up < 64; up++) {
    const environment = await readFile(`/proc/${at}/environ`, "latin1").catch(() => "");
    const session = /(?:^|\0)CLAUDE_CODE_SESSION_ID=([^\0]+)/.exec(environment)?.[1];
    if (session) return session;
    const stat = await readFile(`/proc/${at}/stat`, "utf8").catch(() => "");
    at = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
  }
  return null;
}

const ranCommandAt = (session: string, at: number): boolean => transcript.allOf(session).some((path) => {
  const { size, mtimeMs } = statSync(path), working = turns.working(session);
  if (!working && mtimeMs < at - 1000) return false;
  const from = Math.max(0, size - REACH), started = new Map<string, number>();
  let whole = from === 0, ran = false;
  transcript.eachLine(path, from, size, (line) => {
    if (!whole) return void (whole = true);
    if (ran || !(line.includes('"tool_use') || line.includes('"tool_result'))) return;
    let entry: transcript.Entry;
    try {
      entry = JSON.parse(line.toString("utf8"));
    } catch {
      return;
    }
    const when = Date.parse(entry.timestamp);
    for (const block of Array.isArray(entry.message?.content) ? entry.message.content : []) {
      if (block.type === "tool_use" && block.name === "Bash") started.set(block.id, when);
      else if (block.type === "tool_result" && started.has(block.tool_use_id)) {
        ran ||= started.get(block.tool_use_id)! <= at && when >= at;
        started.delete(block.tool_use_id);
      }
    }
  });
  return ran || (working && [...started.values()].some((since) => since <= at));
});

let following: ChildProcess | null = null, stopped = false;

const journalctl = (args: string[]) => spawn("journalctl", ["--quiet", "--output=json", "--all", ...args, "_COMM=sudo"], { stdio: ["ignore", "pipe", "ignore"] })
  .on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") stopped = true;
  });

async function keptCursor(): Promise<string | undefined> {
  const kept = (await db.sql().query<{ value: string }>("select value from meta where name = $1", [CURSOR])).rows[0]?.value;
  if (kept) return kept;
  for await (const line of createInterface(journalctl(["--lines=1"]).stdout!)) {
    const cursor = String(JSON.parse(line).__CURSOR);
    await keep(cursor);
    return cursor;
  }
}

export async function start() {
  while (!stopped) {
    const cursor = await keptCursor();
    if (stopped) return;
    const child = journalctl(["--follow", ...(cursor ? [`--after-cursor=${cursor}`, "--no-tail"] : ["--lines=0"])]);
    following = child;
    const ended = new Promise<void>((done) => child.on("close", () => done()).on("error", () => done()));
    await read(createInterface(child.stdout!));
    await ended;
    if (!stopped) await sleep(10_000, undefined, { ref: false });
  }
}

export function stop() {
  stopped = true;
  following?.kill();
}
