import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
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

const page = (port: number) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>html, body { margin: 0; height: 100%; overflow: hidden } iframe { display: block; width: 100%; height: 100%; border: 0 }</style>
</head>
<body>
<script>addEventListener("DOMContentLoaded", () => {
  const vscode = acquireVsCodeApi();
  const origin = "http://localhost:${port}";
  const dark = () => document.body.classList.contains("vscode-dark");
  let frame = null, text = null, title = "", loading = true, exporting = false, stale = false, shown = dark();
  const send = (message) => frame.contentWindow.postMessage(JSON.stringify(message), origin);
  const open = () => {
    shown = dark();
    if (text === null) return;
    loading = true;
    exporting = stale = false;
    const next = document.createElement("iframe");
    next.src = origin + "/?embed=1&proto=json&ui=simple&spin=1&libraries=1&noSaveBtn=1&noExitBtn=1&saveAndExit=0&modified=0&dark=" + (shown ? 1 : 0);
    if (frame) frame.replaceWith(next);
    else document.body.append(next);
    frame = next;
  };
  const save = () => {
    if (exporting) return void (stale = true);
    exporting = true;
    send({ action: "export", format: "xmlsvg", theme: "auto" });
  };
  addEventListener("message", (e) => {
    if (e.source === null && e.data?.type === "load") {
      ({ text, title } = e.data);
      return open();
    }
    if (!frame || e.source !== frame.contentWindow || typeof e.data !== "string") return;
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.event === "init") send({ action: "load", xml: text, autosave: 1, title, dark: shown });
    else if (m.event === "load") loading = false;
    else if (loading) return;
    else if (m.event === "autosave" || m.event === "save") save();
    else if (m.event === "export") {
      text = new TextDecoder().decode(Uint8Array.from(atob(m.data.slice(m.data.indexOf(",") + 1)), (c) => c.charCodeAt(0)));
      vscode.postMessage({ type: "save", text });
      exporting = false;
      if (stale) {
        stale = false;
        save();
      } else send({ action: "status", modified: false });
    }
  });
  new MutationObserver(() => { if (dark() !== shown) open(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  vscode.postMessage({ type: "ready" });
});</script>
</body>
</html>`;

const unmarked = (svg: string) => svg.replace(/ge-svg-[\w-]+/g, "");
const whole = (svg: string) => svg.trimEnd().endsWith("</svg>");

function editor(): desk.CustomTextEditorProvider {
  const open = new Map<string, Set<desk.WebviewPanel>>();
  let saving = Promise.resolve();
  return {
    resolveCustomTextEditor(document, panel) {
      const show = (p: desk.WebviewPanel) => void p.webview.postMessage({ type: "load", title: basename(document.fileName), text: document.getText() });
      const panels = open.get(document.fileName) ?? new Set();
      open.set(document.fileName, panels.add(panel));
      const changed = desk.workspace.onDidChangeTextDocument((e) => {
        if (e.document.fileName === document.fileName && whole(e.document.getText())) show(panel);
      });
      panel.onDidDispose(() => {
        changed.dispose();
        panels.delete(panel);
        if (!panels.size) open.delete(document.fileName);
      });
      panel.webview.options = { enableScripts: true };
      panel.webview.html = page(settings().port);
      panel.webview.onDidReceiveMessage((m: { type: string; text?: string }) => {
        if (m.type === "ready") return show(panel);
        const text = m.text;
        if (m.type !== "save" || !text || !whole(text)) return;
        saving = saving.then(async () => {
          if (unmarked(text) === unmarked(document.getText())) return;
          await desk.workspace.fs.writeFile(document.uri, Buffer.from(text));
          for (const other of panels) if (other !== panel) show(other);
        }).catch((error) => console.error("desk: drawio", error));
      });
    },
  };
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
  context.subscriptions.push(desk.window.registerCustomEditorProvider("drawio.editor", editor()));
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
