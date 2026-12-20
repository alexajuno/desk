import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as desk from "desk";
import { parseUsage, type Quota } from "./usage.ts";

const EVERY = 5 * 60_000;

function agyBin(): string | null {
  const dirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...dirs, join(process.env.HOME ?? "", ".local", "bin")]) {
    const candidate = join(dir, "agy");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function readUsage(): Promise<Quota[]> {
  const bin = agyBin();
  if (!bin) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    execFile(bin, ["usage"], { timeout: 30_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`agy usage: ${(stderr || stdout).trim() || error.message}`));
      else resolve(parseUsage(stdout));
    });
  });
}

function shortWord(label: string): string {
  if (/week/i.test(label)) return "Week";
  if (/5[- ]?hour|five/i.test(label)) return "5-hour";
  return label;
}

function resets(said: string): string {
  const at = new Date(said);
  return Number.isNaN(at.getTime()) ? said : at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 40);
  item.command = "agy.refreshQuota";
  context.subscriptions.push(item);

  let last: Quota[] = [];
  const look = async () => {
    try {
      last = await readUsage();
    } catch (error) {
      console.error("desk: reading agy usage", (error as Error).message);
      if (!last.length) return item.hide();
    }
    if (!last.length) return item.hide();
    item.name = "agy";
    item.text = last.map((q) => `${shortWord(q.label)} $(ring-${q.used}) ${q.used}%`).join("  ");
    item.tooltip = [
      ...last.map((q) => `${q.group} · ${q.label}: ${q.used}% used (${q.remaining}% left)${q.resets ? ` · resets ${resets(q.resets)}` : ""}`),
      "Refresh quota",
    ].join("\n");
    const worst = Math.max(...last.map((q) => q.used));
    item.color = worst >= 95
      ? new desk.ThemeColor("statusBarItem.errorForeground")
      : worst >= 80
        ? new desk.ThemeColor("statusBarItem.warningForeground")
        : undefined;
    item.show();
  };

  void look();
  const timer = setInterval(look, EVERY);
  timer.unref();
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  context.subscriptions.push(
    desk.commands.registerCommand("agy.refreshQuota", async () => {
      await look();
      if (!last.length) return void desk.window.showErrorMessage("agy did not report any quota.");
      const summary = last.map((q) => `${q.group} ${q.label}: ${q.remaining}% left`).join(" · ");
      void desk.window.showInformationMessage(summary);
    }),
  );
}
