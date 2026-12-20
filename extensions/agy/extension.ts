// Antigravity (`agy`) quota in desk's status bar, matching seat's extension contract: runs `agy usage` every few
// minutes and displays used quota with a ring icon, clicking refreshes immediately. Read-only on a test desk too.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as desk from "desk";

const EVERY = 5 * 60_000; // ms between readings

interface Quota {
  group: string;
  label: string;
  remaining: number;
  used: number;
  resets: string;
}

function agyBin(): string | null {
  const dirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...dirs, join(process.env.HOME ?? "", ".local", "bin")]) {
    const candidate = join(dir, "agy");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function clean(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      return parts[parts.length - 1] ?? "";
    })
    .join("\n")
    .trim();
}

function parseUsage(stdout: string): Quota[] {
  const quotas: Quota[] = [];
  for (const line of clean(stdout).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^quota:?$/i.test(trimmed)) continue;
    const parts = trimmed.split(/\t+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) continue;
    const pctIndex = parts.findIndex((p) => /^\d{1,3}%$/.test(p));
    if (pctIndex < 2) continue;
    const pct = Math.max(0, Math.min(100, Number(parts[pctIndex].slice(0, -1))));
    const rawLabel = parts[pctIndex - 1];
    const isRemaining = /remaining/i.test(rawLabel);
    const label = rawLabel.replace(/\s*remaining\s*$/i, "").trim() || rawLabel;
    const remaining = isRemaining ? pct : 100 - pct;
    quotas.push({
      group: parts.slice(0, pctIndex - 1).join(" "),
      label,
      remaining,
      used: 100 - remaining,
      resets: parts.slice(pctIndex + 1).join(" "),
    });
  }
  return quotas;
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
      ...last.map((q) => `${q.group} · ${q.label}: ${q.used}% used (${q.remaining}% left)${q.resets ? ` · resets ${q.resets}` : ""}`),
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
