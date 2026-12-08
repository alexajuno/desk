import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as desk from "desk";

const LOG = join(homedir(), ".local", "share", "gsearch", "log.jsonl");
const EVERY = 10_000;
const LIMITS: Record<string, string> = {
  daily_quota: "Gemini’s free daily quota",
  quota: "Gemini’s free quota",
  minute_limit: "Gemini’s free per-minute limit",
};
const PACIFIC = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

interface Call {
  time: string;
  status: string;
}

async function today(): Promise<Call[]> {
  const text = await readFile(LOG, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const day = PACIFIC.format(new Date());
  return text.split("\n").flatMap((line) => {
    try {
      const call = JSON.parse(line) as Call;
      return PACIFIC.format(new Date(call.time)) === day ? [call] : [];
    } catch {
      return [];
    }
  });
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 120);
  item.name = "gsearch";
  context.subscriptions.push(item);

  const look = async () => {
    try {
      const calls = await today();
      const limit = LIMITS[calls.at(-1)?.status ?? ""];
      const about = `gsearch · ${calls.length} ${calls.length === 1 ? "search" : "searches"} asked of it since midnight Pacific, when the free daily quota resets, failed ones included`;
      item.text = `Searches ${calls.length}`;
      item.color = limit ? new desk.ThemeColor("statusBarItem.warningForeground") : undefined;
      item.tooltip = limit ? `${about}\nThe last one hit ${limit}, so its chat was told to search with WebSearch` : about;
    } catch (error) {
      item.text = "no reading";
      item.color = new desk.ThemeColor("statusBarItem.errorForeground");
      item.tooltip = `gsearch · no reading of ${LOG}: ${(error as Error).message}`;
    }
    item.show();
  };

  const server = () => {
    const c = desk.workspace.getConfiguration("gsearch");
    return new desk.McpStdioServerDefinition("gsearch", "uv", ["run", "--script", join(context.extensionPath, "gsearch.py")], {
      GSEARCH_KEY_COMMAND: c.get<string>("keyCommand")!.trim(),
      GSEARCH_MODEL: c.get<string>("model")!,
    });
  };

  const changed = new desk.EventEmitter<void>();
  context.subscriptions.push(changed, desk.lm.registerMcpServerDefinitionProvider("gsearch", {
    onDidChangeMcpServerDefinitions: changed.event,
    provideMcpServerDefinitions: () => [server()],
  }));
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("gsearch")) changed.fire();
  }));

  await look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
}
