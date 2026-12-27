import { randomUUID } from "node:crypto";
import { type FSWatcher, readFileSync, watch } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, matchesGlob, relative, sep } from "node:path";
import type { WebSocket } from "ws";
import { ISSUES_DIR } from "./config.ts";
import { Disposable, EventEmitter, Uri, type Event } from "./extensions.ts";
import * as sync from "./sync.ts";

export interface CustomEditorContribution {
  viewType: string;
  displayName: string;
  selector: { filenamePattern: string }[];
  priority?: "default" | "option";
}

export interface TextDocument {
  readonly uri: Uri;
  readonly fileName: string;
  getText(): string;
}

export interface Webview {
  options: { enableScripts?: boolean };
  html: string;
  postMessage(message: unknown): Promise<boolean>;
  readonly onDidReceiveMessage: Event<any>;
}

export interface WebviewPanel {
  readonly webview: Webview;
  title: string;
  readonly onDidDispose: Event<void>;
  dispose(): void;
}

export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  readonly onCancellationRequested: Event<void>;
}

export interface CustomTextEditorProvider {
  resolveCustomTextEditor(document: TextDocument, webviewPanel: WebviewPanel, token: CancellationToken): void | Promise<void>;
}

interface Registered {
  owner: string;
  contribution: CustomEditorContribution;
  provider: CustomTextEditorProvider;
}

interface Opened {
  document: TextDocument;
  text: string;
  panels: number;
  watcher: FSWatcher;
  timer: NodeJS.Timeout | null;
}

const CONNECT_WAIT = 30_000;
const SETTLE = 100;
const DISPOSED = 4000;

const providers = new Map<string, Registered>();
const panels = new Map<string, Panel>();
const documents = new Map<string, Opened>();
const listeners = new Set<{ owner: string; listener: (e: { document: TextDocument }) => unknown }>();

function filesChanged(path: string) {
  const parts = relative(ISSUES_DIR, path).split(sep);
  if (parts.length === 2 && parts[0] !== "..") sync.filesChanged([parts[0]!]);
}

function reread(path: string) {
  const d = documents.get(path);
  if (!d) return;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return;
  }
  if (text === d.text) return;
  d.text = text;
  filesChanged(path);
  for (const { owner, listener } of listeners) {
    try {
      void Promise.resolve(listener({ document: d.document })).catch((error) => console.error(`rein: ${owner}`, error));
    } catch (error) {
      console.error(`rein: ${owner}`, error);
    }
  }
}

function hold(path: string): TextDocument {
  let d = documents.get(path);
  if (!d) {
    const name = basename(path);
    const opened: Opened = {
      document: { uri: Uri.file(path), fileName: path, getText: () => opened.text },
      text: readFileSync(path, "utf8"),
      panels: 0,
      timer: null,
      watcher: watch(dirname(path), (_, changed) => {
        if (changed !== name) return;
        if (opened.timer) clearTimeout(opened.timer);
        opened.timer = setTimeout(() => reread(path), SETTLE);
      }),
    };
    opened.watcher.on("error", (error) => console.error(`rein: watching ${path}`, error));
    documents.set(path, (d = opened));
  }
  d.panels++;
  return d.document;
}

function release(path: string) {
  const d = documents.get(path);
  if (!d || --d.panels) return;
  d.watcher.close();
  if (d.timer) clearTimeout(d.timer);
  documents.delete(path);
}

class Panel implements WebviewPanel {
  readonly id = randomUUID();
  readonly owner: string;
  readonly path: string;
  title: string;
  disposed = false;
  #socket: WebSocket | null = null;
  #queue: { message: string; sent: (delivered: boolean) => void }[] = [];
  readonly #disposing = new EventEmitter<void>();
  readonly #received = new EventEmitter<any>();
  readonly #unconnected: NodeJS.Timeout;
  readonly onDidDispose = this.#disposing.event;
  readonly webview: Webview;

  constructor(owner: string, path: string) {
    this.owner = owner;
    this.path = path;
    this.title = basename(path);
    this.webview = { options: {}, html: "", postMessage: (message) => this.#post(message), onDidReceiveMessage: this.#received.event };
    this.#unconnected = setTimeout(() => this.dispose(), CONNECT_WAIT);
    panels.set(this.id, this);
  }

  #post(message: unknown): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    const text = JSON.stringify(message ?? null);
    const socket = this.#socket;
    if (!socket) return new Promise((sent) => this.#queue.push({ message: text, sent }));
    if (socket.readyState !== socket.OPEN) return Promise.resolve(false);
    socket.send(text);
    return Promise.resolve(true);
  }

  connect(socket: WebSocket) {
    if (this.#socket) return socket.close(DISPOSED);
    clearTimeout(this.#unconnected);
    this.#socket = socket;
    socket.on("close", () => this.dispose());
    socket.on("error", () => this.dispose());
    socket.on("message", (data) => {
      try {
        this.#received.fire(JSON.parse(String(data)));
      } catch (error) {
        console.error(`rein: ${this.owner}`, error);
      }
    });
    for (const { message, sent } of this.#queue.splice(0)) {
      socket.send(message);
      sent(true);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.#unconnected);
    panels.delete(this.id);
    this.#socket?.close(DISPOSED);
    for (const { sent } of this.#queue.splice(0)) sent(false);
    try {
      this.#disposing.fire();
    } catch (error) {
      console.error(`rein: ${this.owner}`, error);
    }
    this.#disposing.dispose();
    this.#received.dispose();
    release(this.path);
  }
}

export function register(owner: string, contribution: CustomEditorContribution, provider: CustomTextEditorProvider) {
  const { viewType } = contribution;
  if (providers.has(viewType)) throw new Error(`Provider for viewType:${viewType} already registered`);
  const registered = { owner, contribution, provider };
  providers.set(viewType, registered);
  sync.frameChanged();
  return new Disposable(() => {
    if (providers.get(viewType) !== registered) return;
    providers.delete(viewType);
    for (const panel of [...panels.values()]) if (panel.owner === owner) panel.dispose();
    sync.frameChanged();
  });
}

const claiming = (name: string) => [...providers.values()].find(({ contribution: c }) =>
  c.priority !== "option" && c.selector.some((s) => matchesGlob(name, s.filenamePattern)));

export function editorFor(name: string) {
  const c = claiming(name)?.contribution;
  return c ? { viewType: c.viewType, displayName: c.displayName } : null;
}

const bootstrap = (id: string) => `<script>(() => {
  const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/webviews/${id}");
  const queue = [];
  ws.onopen = () => { for (const m of queue.splice(0)) ws.send(m); };
  ws.onmessage = (e) => window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(e.data) }));
  ws.onclose = (e) => {
    if (e.code === ${DISPOSED}) return;
    const again = () => fetch(location.href, { cache: "no-store" }).then((r) => (r.ok ? location.reload() : setTimeout(again, 1000)), () => setTimeout(again, 1000));
    setTimeout(again, 1000);
  };
  const light = matchMedia("(prefers-color-scheme: light)");
  const theme = () => {
    const kind = ["light", "dark"].includes(localStorage.theme) ? localStorage.theme : light.matches ? "light" : "dark";
    document.body?.classList.remove("vscode-light", "vscode-dark");
    document.body?.classList.add("vscode-" + kind);
  };
  document.addEventListener("DOMContentLoaded", theme);
  light.addEventListener("change", theme);
  addEventListener("storage", theme);
  let acquired = false, state;
  window.acquireVsCodeApi = () => {
    if (acquired) throw new Error("An instance of the VS Code API has already been acquired");
    acquired = true;
    return Object.freeze({
      postMessage: (message) => {
        const m = JSON.stringify(message ?? null);
        if (ws.readyState === WebSocket.OPEN) ws.send(m);
        else if (ws.readyState === WebSocket.CONNECTING) queue.push(m);
      },
      getState: () => state,
      setState: (next) => (state = next),
    });
  };
})();</script>`;

function inHead(html: string, script: string) {
  const at = /<head\b[^>]*>/i.exec(html) ?? /<html\b[^>]*>/i.exec(html) ?? /^\s*<!doctype[^>]*>/i.exec(html);
  const cut = at ? at.index + at[0].length : 0;
  return html.slice(0, cut) + script + html.slice(cut);
}

export async function open(path: string): Promise<{ html: string; scripts: boolean } | null> {
  const claimed = claiming(basename(path));
  if (!claimed) return null;
  const document = hold(path);
  const panel = new Panel(claimed.owner, path);
  try {
    await claimed.provider.resolveCustomTextEditor(document, panel, {
      get isCancellationRequested() { return panel.disposed; },
      onCancellationRequested: panel.onDidDispose,
    });
  } catch (error) {
    panel.dispose();
    throw error;
  }
  return { html: inHead(panel.webview.html, bootstrap(panel.id)), scripts: panel.webview.options.enableScripts === true };
}

export function connect(socket: WebSocket, id: string) {
  const panel = panels.get(id);
  if (panel) panel.connect(socket);
  else socket.close(DISPOSED);
}

export const fs = {
  readFile: async (uri: Uri): Promise<Uint8Array> => readFile(uri.fsPath),
  async writeFile(uri: Uri, content: Uint8Array) {
    const path = uri.fsPath, d = documents.get(path), was = d?.text;
    if (d) d.text = Buffer.from(content).toString("utf8");
    try {
      await writeFile(path, content);
    } catch (error) {
      if (d) d.text = was!;
      throw error;
    }
    filesChanged(path);
  },
};

export function onDidChangeTextDocument(owner: string, listener: (e: { document: TextDocument }) => unknown) {
  const entry = { owner, listener };
  listeners.add(entry);
  return new Disposable(() => listeners.delete(entry));
}

export function drop(owner: string) {
  for (const [viewType, p] of providers) if (p.owner === owner) providers.delete(viewType);
  for (const panel of [...panels.values()]) if (panel.owner === owner) panel.dispose();
  for (const l of listeners) if (l.owner === owner) listeners.delete(l);
}
