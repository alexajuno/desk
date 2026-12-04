import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import * as desk from "desk";

const UNIT = "drawio-mcp.service";
const UNIT_FILE = join(homedir(), ".config", "systemd", "user", UNIT);
const MARK = "# Written by desk's draw.io extension from its settings in desk's settings.json; desk rewrites it as they change.";
const EVERY = 60_000;

let test = false;

interface Settings {
  port: number;
  folder: string;
  version: string;
}

const expand = (path: string) => (path.startsWith("~") ? join(homedir(), path.slice(1)) : path);

function settings(): Settings {
  const c = desk.workspace.getConfiguration("drawio");
  return { port: c.get<number>("port")!, folder: expand(c.get<string>("exportFolder")!), version: c.get<string>("version")! };
}

const url = (s: Settings) => `http://127.0.0.1:${s.port}/mcp`;

function systemctl(...args: string[]): Promise<string> {
  return new Promise((resolve, reject) => execFile("systemctl", ["--user", ...args], { timeout: 30_000 }, (error, stdout, stderr) => {
    if (error) reject(new Error(`systemctl --user ${args.join(" ")}: ${(stderr || stdout).trim() || error.message}`));
    else resolve(stdout);
  }));
}

function unit(s: Settings) {
  const path = process.env.PATH ?? "";
  const npx = path.split(delimiter).map((d) => join(d, "npx")).find((f) => existsSync(f));
  if (!npx) throw new Error("no npx on desk's PATH, which draw.io's server runs with");
  return `${MARK}
[Unit]
Description=draw.io MCP server and editor on 127.0.0.1:${s.port}

[Service]
Type=simple
WorkingDirectory=/tmp
Environment="PATH=${path}"
ExecStart=${npx} -y drawio-mcp-server@${s.version} --editor --transport http --http-port ${s.port} --export-dir "${s.folder}"
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
`;
}

async function serve(s: Settings) {
  const have = existsSync(UNIT_FILE) ? readFileSync(UNIT_FILE, "utf8") : null;
  if (have !== null && !have.startsWith(MARK)) return void (await systemctl("enable", "--now", UNIT));
  const want = unit(s);
  mkdirSync(s.folder, { recursive: true });
  if (have === want) return void (await systemctl("enable", "--now", UNIT));
  mkdirSync(dirname(UNIT_FILE), { recursive: true });
  writeFileSync(UNIT_FILE, want);
  await systemctl("daemon-reload");
  await systemctl("enable", UNIT);
  await systemctl("restart", UNIT);
}

async function tabs(s: Settings): Promise<number> {
  const client = new Client({ name: "desk", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url(s))), { timeout: 5_000 });
    const r = await client.callTool({ name: "list-documents", arguments: {} }, undefined, { timeout: 5_000 });
    const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
    return (JSON.parse(text) as { result: unknown[] }).result.length;
  } finally {
    await client.close();
  }
}

export async function activate(context: desk.ExtensionContext) {
  test = context.extensionMode === desk.ExtensionMode.Test;
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 150);
  item.name = "draw.io";
  context.subscriptions.push(item);

  const look = async () => {
    const s = settings();
    try {
      const n = await tabs(s);
      item.text = `Tabs ${n}`;
      item.color = undefined;
      item.tooltip = `draw.io · ${n} ${n === 1 ? "tab" : "tabs"} of the editor at http://localhost:${s.port}/ connected to its MCP server`;
    } catch (error) {
      item.text = "no reading";
      item.color = new desk.ThemeColor("statusBarItem.errorForeground");
      item.tooltip = `draw.io · its server on 127.0.0.1:${s.port} does not answer: ${(error as Error).message}`;
    }
    item.show();
  };

  const start = async () => {
    if (test) return;
    try {
      await serve(settings());
    } catch (error) {
      console.error("desk: drawio", error);
    }
  };

  const changed = new desk.EventEmitter<void>();
  context.subscriptions.push(changed, desk.lm.registerMcpServerDefinitionProvider("drawio", {
    onDidChangeMcpServerDefinitions: changed.event,
    provideMcpServerDefinitions: () => [new desk.McpHttpServerDefinition("draw.io", desk.Uri.parse(url(settings())))],
  }));
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration(async (e) => {
    if (!e.affectsConfiguration("drawio")) return;
    changed.fire();
    await start();
    await look();
  }));

  await start();
  void look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
}

export async function deactivate() {
  if (!test) await systemctl("disable", "--now", UNIT).catch((error) => console.error("desk: drawio", error));
}
