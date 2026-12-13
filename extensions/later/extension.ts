import { execFile } from "node:child_process";
import { watch, type FSWatcher } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as desk from "desk";

const DATA = join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "later");
const EVERY = 60_000;
const SETTLE = 300;
const RETRY = 2000;
const RETRIES = 3;
const DAY = 86_400_000;

interface Job {
  line: string;
  issue: string | null;
  agent: string | null;
  next: number | null;
}

function nextRuns(): Promise<Map<string, number>> {
  return new Promise((resolve, reject) => execFile("systemctl", ["--user", "list-timers", "later-*", "--all", "--output=json"], { timeout: 5000 }, (error, stdout) => {
    if (error) return reject(error);
    const timers = JSON.parse(stdout) as { unit: string; next: number | null }[];
    resolve(new Map(timers.filter((t) => t.next).map((t) => [t.unit.replace(/^later-|\.timer$/g, ""), t.next! / 1000])));
  }));
}

const firstLine = (text: string) => {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !/^(```|~~~|---|\|?\s*:?-{3})/.test(l)) ?? "";
  return line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^(#{1,6}|>|[-*+]|\d+\.)\s+/, "").slice(0, 240);
};

async function read(): Promise<Job[]> {
  const files = (await readdir(DATA).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  })).filter((n) => n.endsWith(".json"));
  if (!files.length) return [];
  const next = await nextRuns().catch((error: Error) => (console.error("desk: reading later's timers", error.message), new Map<string, number>()));
  const jobs: Job[] = [];
  for (const file of files) {
    try {
      const job = JSON.parse(await readFile(join(DATA, file), "utf8"));
      const name = file.slice(0, -".json".length);
      jobs.push({
        line: firstLine(String(job.message ?? "")) || name,
        issue: typeof job.target?.issue === "string" ? job.target.issue : null,
        agent: typeof job.target?.agent === "string" ? job.target.agent : null,
        next: next.get(name) ?? null,
      });
    } catch {
      continue;
    }
  }
  return jobs.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity));
}

function when(ms: number): string {
  const at = new Date(Math.round(ms / 60_000) * 60_000), now = new Date();
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const off = at.getTime() - now.getTime();
  if (off < 20 * 3_600_000) return time;
  if (off < 6 * DAY) return `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
  const year = at.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return `${at.toLocaleDateString([], { day: "numeric", month: "short", year })} ${time}`;
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 75);
  item.name = "Later";
  item.command = "later.showScheduled";
  context.subscriptions.push(item);

  let watcher: FSWatcher | null = null;
  let timer: NodeJS.Timeout | undefined;
  let latest = 0, gone = false;

  const soon = (ms: number, retries: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void look(retries), ms);
  };

  const attach = () => {
    if (watcher) return;
    try {
      watcher = watch(DATA, () => soon(SETTLE, RETRIES));
      watcher.on("error", () => {
        watcher?.close();
        watcher = null;
      });
    } catch {
      watcher = null;
    }
  };

  const look = async (retries = 0) => {
    const turn = ++latest;
    attach();
    const jobs = await read().catch((error: Error) => (console.error("desk: reading later's jobs", error.message), null));
    if (gone || turn !== latest) return;
    if (!jobs?.length) return item.hide();
    const first = jobs[0]!;
    item.text = [`Jobs ${jobs.length}`, ...(first.next ? [`Next ${when(first.next)}`] : [])].join("  ");
    item.tooltip = `Next: ${first.line}\nShow scheduled jobs`;
    item.show();
    if (retries && jobs.some((j) => !j.next)) soon(RETRY, retries - 1);
  };

  await look();
  const interval = setInterval(() => void look(), EVERY);
  context.subscriptions.push({
    dispose: () => {
      gone = true;
      clearInterval(interval);
      clearTimeout(timer);
      watcher?.close();
    },
  });

  context.subscriptions.push(desk.commands.registerCommand("later.showScheduled", async () => {
    const jobs = await read();
    if (!jobs.length) return desk.window.showInformationMessage("Nothing is scheduled.");
    const items = jobs.map((job) => ({
      label: job.line,
      description: job.next ? when(job.next) : "not sent",
      detail: job.issue ?? `@${job.agent}`,
      job,
    }));
    const pick = await desk.window.showQuickPick(items, { placeHolder: "Scheduled jobs…" });
    if (pick?.job.issue) await desk.commands.executeCommand("vscode.open", desk.Uri.parse(`desk:/issue/${pick.job.issue}`));
  }));
}
