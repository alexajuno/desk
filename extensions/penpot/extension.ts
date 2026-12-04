import { execFile } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import * as desk from "desk";

const EVERY = 60_000;
const SESSION = /^\S+: "(.*)" \(file [0-9a-f-]+\)$/gm;

interface Settings {
  address: string;
  tokenCommand: string;
}

function settings(): Settings {
  const c = desk.workspace.getConfiguration("penpot");
  return { address: c.get<string>("address")!, tokenCommand: c.get<string>("tokenCommand")!.trim() };
}

const stream = (s: Settings) => new URL("/mcp/stream", s.address);

function read(command: string): Promise<string> {
  return new Promise((resolve, reject) => execFile("sh", ["-c", command], { timeout: 30_000 }, (error, stdout, stderr) => {
    if (error) reject(new Error(`penpot.tokenCommand failed: ${stderr.trim() || error.message}`));
    else if (!stdout.trim()) reject(new Error("penpot.tokenCommand printed nothing"));
    else resolve(stdout.trim());
  }));
}

let key: { command: string; value: Promise<string> } | null = null;

function keyOf(command: string): Promise<string> {
  if (key?.command !== command) {
    const value = read(command);
    key = { command, value };
    value.catch(() => {
      if (key?.value === value) key = null;
    });
  }
  return key.value;
}

async function keyed(s: Settings): Promise<URL> {
  const u = stream(s);
  u.searchParams.set("userToken", await keyOf(s.tokenCommand));
  return u;
}

async function tabs(u: URL): Promise<string[]> {
  const client = new Client({ name: "desk", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(u), { timeout: 10_000 });
    const r = await client.callTool({ name: "execute_code", arguments: { code: "return penpot.currentFile?.name ?? null" } }, undefined, { timeout: 10_000 });
    const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
    if (text.includes("No Penpot sessions are connected")) return [];
    if (text.includes("Multiple Penpot sessions are connected")) return [...text.matchAll(SESSION)].map((m) => m[1]!);
    if (r.isError || text.startsWith("Tool execution failed")) throw new Error(text.replace(/^Tool execution failed: (Error: )?/, ""));
    const name = (JSON.parse(text) as { result?: unknown }).result;
    return [typeof name === "string" ? name : "a file"];
  } finally {
    await client.close();
  }
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 200);
  item.name = "Penpot";
  context.subscriptions.push(item);

  const look = async () => {
    const s = settings();
    if (!s.tokenCommand) return void item.hide();
    try {
      const files = await tabs(await keyed(s));
      item.text = `Tabs ${files.length}`;
      item.color = undefined;
      item.tooltip = files.length
        ? `Penpot · ${files.length} ${files.length === 1 ? "tab" : "tabs"} connected to its MCP server: ${files.join(", ")}`
        : "Penpot · no tab connected to its MCP server: open a file, then the MCP plugin in it";
    } catch (error) {
      key = null;
      item.text = "no reading";
      item.color = new desk.ThemeColor("statusBarItem.errorForeground");
      item.tooltip = `Penpot · no reading from its MCP server at ${s.address}: ${(error as Error).message}`;
    }
    item.show();
  };

  const changed = new desk.EventEmitter<void>();
  context.subscriptions.push(changed, desk.lm.registerMcpServerDefinitionProvider("penpot", {
    onDidChangeMcpServerDefinitions: changed.event,
    provideMcpServerDefinitions: () => [new desk.McpHttpServerDefinition("Penpot", desk.Uri.parse(stream(settings()).href))],
    resolveMcpServerDefinition: async (server) => {
      const s = settings();
      return s.tokenCommand ? new desk.McpHttpServerDefinition(server.label, desk.Uri.parse((await keyed(s)).href)) : server;
    },
  }));
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration("penpot")) return;
    key = null;
    changed.fire();
    void look();
  }));

  void look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
}
