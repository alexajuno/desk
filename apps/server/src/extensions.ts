// desk's extensions, cloned from VS Code's: "i feel like we need an unified format of extensions similar to vscode",
// "we should clone vscode just clone their design" (the user, 29 Nov). Each is a folder in the repo's extensions/, as VS
// Code's built-in ones sit in its repo's extensions/: a package.json, VS Code's manifest (its name, displayName,
// description, icon, main, and contributes.configuration and contributes.commands), and the module main names, whose
// activate(context) desk calls as it starts and whose deactivate() it calls when the extension is switched off. The
// module imports desk's API as `import * as desk from "desk"`, as one of VS Code's imports "vscode" (deskapi.ts): the
// window's status bar items, quick picks and messages, commands, and the settings, which live in desk's settings.json under the names the
// manifest contributes (settings.ts). desk keeps which extensions are switched off, as VS Code keeps
// it apart from the settings, and runs every other one ("a toggle for all extension that desk connects to it or not
// similar to vscode's", the user, 29 Nov). An extension runs inside desk's process, as VS Code's extension host runs
// all of them in one.
//
// What the window draws comes to the app over the sync (sync.ts, extensions): the status bar items shown, and the
// commands the running extensions contribute, which the app's command menu lists. A command the app runs answers over
// HTTP, step by step: each quick pick it opens is an answer, and the app's pick runs it on (run, answer).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as apps from "./apps.ts";
import * as claudemcp from "./claudemcp.ts";
import * as customeditors from "./customeditors.ts";
import * as push from "./push.ts";
import * as registry from "./registry.ts";
import { EXT, HOME, REPO, TEST } from "./config.ts";
import { sql } from "./db.ts";
import { HttpError } from "./httperror.ts";
import * as inboxItems from "./inboxitems.ts";
import * as jira from "./jira.ts";
import * as lasting from "./lasting.ts";
import * as settings from "./settings.ts";
import * as sync from "./sync.ts";
import * as threadkinds from "./threadkinds.ts";
import * as threads from "./threads.ts";
import * as turns from "./turns.ts";
import * as chatstore from "./chats.ts";
import type { Notice } from "./notices.ts";

export const DIR = join(REPO, "extensions");

// --- VS Code's manifest, the parts desk reads -------------------------------------------------------------------------

export interface Property {
  type?: string | string[];
  default?: unknown;
  description?: string;
  enum?: unknown[];
  enumDescriptions?: string[];
  pattern?: string;
  patternErrorMessage?: string;
  minimum?: number;
  maximum?: number;
  items?: Property;
  order?: number;
}

interface Manifest {
  name: string;
  displayName?: string;
  version?: string;
  description?: string;
  icon?: string;
  main?: string;
  optional?: boolean;
  contributes?: {
    configuration?: { title?: string; properties?: Record<string, Property> };
    commands?: { command: string; title: string; category?: string }[];
    mcpServerDefinitionProviders?: { id: string; label: string }[];
    customEditors?: customeditors.CustomEditorContribution[];
  };
}

interface Extension {
  name: string;
  dir: string;
  manifest: Manifest;
  running: { context: ExtensionContext; deactivate?: () => unknown } | null;
}

const all = new Map<string, Extension>(); // by name, as the folders give them

// --- VS Code's classes, as the API module gives them (deskapi.ts) ------------------------------------------------------

export class Disposable {
  #dispose: () => unknown;
  constructor(dispose: () => unknown) {
    this.#dispose = dispose;
  }
  static from(...all: { dispose(): unknown }[]) {
    return new Disposable(() => all.forEach((d) => d.dispose()));
  }
  dispose() {
    const dispose = this.#dispose;
    this.#dispose = () => {};
    dispose();
  }
}

export class ThemeColor {
  readonly id: string;
  constructor(id: string) {
    this.id = id;
  }
}

export type Event<T> = (listener: (e: T) => unknown) => Disposable;

export class EventEmitter<T = void> {
  #listeners = new Set<(e: T) => unknown>();
  readonly event: Event<T> = (listener) => {
    this.#listeners.add(listener);
    return new Disposable(() => this.#listeners.delete(listener));
  };
  fire(e: T) {
    for (const l of this.#listeners) l(e);
  }
  dispose() {
    this.#listeners.clear();
  }
}

export class Uri {
  readonly #value: string;
  private constructor(value: string) {
    this.#value = value;
  }
  static parse(value: string) {
    return new Uri(new URL(value).href);
  }
  static file(path: string) {
    return new Uri(pathToFileURL(path).href);
  }
  get scheme() {
    return new URL(this.#value).protocol.slice(0, -1);
  }
  get fsPath() {
    return fileURLToPath(this.#value);
  }
  toString() {
    return this.#value;
  }
}

export class McpHttpServerDefinition {
  label: string;
  uri: Uri;
  headers: Record<string, string>;
  version?: string;
  constructor(label: string, uri: Uri, headers: Record<string, string> = {}, version?: string) {
    this.label = label;
    this.uri = uri;
    this.headers = headers;
    this.version = version;
  }
}

export class McpStdioServerDefinition {
  label: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  version?: string;
  constructor(label: string, command: string, args: string[] = [], env: Record<string, string> = {}, version?: string) {
    this.label = label;
    this.command = command;
    this.args = args;
    this.env = env;
    this.version = version;
  }
}

export type McpServerDefinition = McpHttpServerDefinition | McpStdioServerDefinition;

type Maybe<T> = T | undefined | Promise<T | undefined>;

export interface McpServerDefinitionProvider {
  onDidChangeMcpServerDefinitions?: Event<void>;
  provideMcpServerDefinitions(): Maybe<McpServerDefinition[]>;
  resolveMcpServerDefinition?(server: McpServerDefinition): Maybe<McpServerDefinition>;
}

export interface ChatStart {
  message: string;
  title: string;
  folder?: string;
  threads?: string[];
}

async function startChat({ message, title, folder, threads }: ChatStart): Promise<{ session: string }> {
  const chat = await chatstore.start(message, title, folder, threads);
  for (const thread of threads ?? []) if (threadkinds.sourceOf(thread) === "jira") await jira.since(thread.slice("jira:".length));
  return { session: chat.session };
}

const chatBusy = (thread: string) => {
  const chat = chatstore.follower(thread);
  return chat !== null && turns.working(chat.session);
};

export interface PageRequest {
  method: string;
  path: string;
  query: string;
  body: unknown;
}
export interface PageAnswer {
  status: number;
  body: unknown;
}
export interface PageProvider {
  answer(request: PageRequest): Promise<PageAnswer>;
}
const pages = new Map<string, { owner: string; title: string; provider: PageProvider }>();

export const StatusBarAlignment = { Left: 1, Right: 2 } as const;
export type StatusBarAlignment = (typeof StatusBarAlignment)[keyof typeof StatusBarAlignment];
// On a test desk an extension runs in Test, so that it leaves the user's things alone, as desk's own code does there
// (config.ts, TEST).
export const ExtensionMode = { Production: 1, Development: 2, Test: 3 } as const;
export type ExtensionMode = (typeof ExtensionMode)[keyof typeof ExtensionMode];
export const QuickPickItemKind = { Separator: -1, Default: 0 } as const;

// VS Code's Memento, what an extension keeps of itself across restarts.
export interface Memento {
  get<T>(key: string, fallback?: T): T | undefined;
  update(key: string, value: unknown): Promise<void>;
}

export interface ExtensionContext {
  globalState: Memento;
  subscriptions: { dispose(): unknown }[];
  extensionPath: string;
  extensionMode: ExtensionMode;
}

export interface QuickPickItem {
  label: string;
  kind?: (typeof QuickPickItemKind)[keyof typeof QuickPickItemKind];
  description?: string;
  detail?: string;
  picked?: boolean;
}

// The two of VS Code's colours a status bar item takes, as desk's roles; any other is left out, since a colour comes
// from the theme.
const TONES: Record<string, string> = { "statusBarItem.warningForeground": "warning", "statusBarItem.errorForeground": "danger" };

let made = 0; // status bar items made, which orders those of one priority as VS Code does, first made first

export class StatusBarItem {
  readonly id: string;
  readonly seq: number;
  readonly owner: string;
  readonly alignment: StatusBarAlignment;
  readonly priority: number;
  #name: string | undefined;
  #text = "";
  #tooltip: string | undefined;
  #color: ThemeColor | undefined;
  #command: string | undefined;
  constructor(owner: string, alignment: StatusBarAlignment, priority: number) {
    this.seq = ++made;
    this.id = `${owner}.${this.seq}`;
    this.owner = owner;
    this.alignment = alignment;
    this.priority = priority;
  }
  get name() { return this.#name; }
  set name(v) { this.#name = v; barChanged(); }
  get text() { return this.#text; }
  set text(v) { this.#text = v; barChanged(); }
  get tooltip() { return this.#tooltip; }
  set tooltip(v) { this.#tooltip = v; barChanged(); }
  get color() { return this.#color; }
  set color(v) { this.#color = v; barChanged(); }
  get command() { return this.#command; }
  set command(v) { this.#command = v; barChanged(); }
  // An extension switched off shows nothing, even from a timer it left running.
  show() { if (all.get(this.owner)?.running) shown.add(this); barChanged(); }
  hide() { shown.delete(this); barChanged(); }
  dispose() { this.hide(); }
  // As the app draws it (StatusBar.tsx there).
  drawn() {
    return { id: this.id, left: this.alignment === StatusBarAlignment.Left, name: this.#name ?? null, text: this.#text, tooltip: this.#tooltip ?? null,
      tone: (this.#color && TONES[this.#color.id]) ?? null, command: this.#command ?? null };
  }
}

const shown = new Set<StatusBarItem>();
const commands = new Map<string, { owner: string; run: (...args: unknown[]) => unknown }>();
const configListeners = new Set<{ owner: string; listener: (e: { affectsConfiguration(section: string): boolean }) => unknown }>();

interface Provided {
  owner: string;
  provider: McpServerDefinitionProvider;
  server: McpServerDefinition | null;
  error: string | null;
}
const mcp = new Map<string, Provided>();

const toClaude = (s: McpServerDefinition): claudemcp.McpServer => s instanceof McpStdioServerDefinition
  ? { type: "stdio", command: s.command, ...(s.args.length ? { args: s.args } : {}), ...(Object.keys(s.env).length ? { env: s.env } : {}) }
  : { type: "http", url: s.uri.toString(), ...(Object.keys(s.headers).length ? { headers: s.headers } : {}) };

async function provide(id: string, p: Provided) {
  try {
    let server: McpServerDefinition | undefined = ((await p.provider.provideMcpServerDefinitions()) ?? [])[0];
    if (server && p.provider.resolveMcpServerDefinition) server = await p.provider.resolveMcpServerDefinition(server);
    if (mcp.get(id) !== p) return;
    p.server = server ?? null;
    if (server) await claudemcp.put(id, toClaude(server), p.owner);
    else await claudemcp.drop(id, p.owner);
    p.error = null;
  } catch (error) {
    p.error = (error as Error).message;
    console.error(`desk: ${p.owner}'s MCP server ${id}`, error);
  }
}

// --- the window's part, sent to the apps -------------------------------------------------------------------------------

let telling = false;
function barChanged() {
  if (telling) return;
  telling = true;
  queueMicrotask(() => {
    telling = false;
    sync.extensions(drawn());
  });
}

// The items in VS Code's order, the higher priority first on each side, and the running extensions' commands, each
// named as VS Code's palette names it, "Category: Title".
export function drawn() {
  const items = [...shown].sort((a, b) => b.priority - a.priority || a.seq - b.seq);
  return {
    bar: items.map((i) => i.drawn()),
    pages: [...pages].map(([id, p]) => ({ id, title: p.title })),
    apps: apps.list(),
    commands: [...all.values()].filter((e) => e.running).flatMap((e) => (e.manifest.contributes?.commands ?? [])
      .filter((c) => commands.has(c.command))
      .map((c) => ({ command: c.command, title: `${c.category ?? e.manifest.displayName ?? e.name}: ${c.title}` }))),
  };
}

// --- a command run from the app, and the quick picks it opens ---------------------------------------------------------

export interface Step {
  toasts: string[]; // what showInformationMessage and the like said since the last step
  ask?: { id: string; placeholder: string | null; items: QuickPickItem[] }; // a quick pick, which the app answers
  error?: string;
}

interface Run {
  id: string;
  toasts: string[];
  pick: ((index: number | null) => void) | null; // the quick pick waiting for the app
  next: { promise: Promise<Step>; resolve: (step: Step) => void }; // the app's request waiting for the next step
}

const ASK_WAIT = 10 * 60_000; // ms a quick pick waits for the app, which may have closed, before it gives undefined

const runs = new Map<string, Run>();
const running = new AsyncLocalStorage<Run>();

const waiting = (): Run["next"] => {
  let resolve!: (step: Step) => void;
  const promise = new Promise<Step>((r) => (resolve = r));
  return { promise, resolve };
};

// Run a command as the app asked, giving the first step: its end, or the first quick pick it opens.
export function run(id: string, args: unknown[]): Promise<Step> {
  const command = commands.get(id);
  if (!command) throw new HttpError(404, `No running extension has the command ${id}.`);
  const r: Run = { id: randomUUID(), toasts: [], pick: null, next: waiting() };
  runs.set(r.id, r);
  void running.run(r, async () => command.run(...args)).then(
    () => undefined,
    (error: Error) => (console.error(`desk: ${id}`, error), error.message || String(error)),
  ).then((error) => {
    runs.delete(r.id);
    r.next.resolve({ toasts: r.toasts.splice(0), ...(error ? { error } : {}) });
  });
  return r.next.promise;
}

export function askPage(id: string, request: PageRequest): Promise<PageAnswer> {
  const page = pages.get(id);
  if (!page) throw new HttpError(404, `No running extension has the page ${id}.`);
  return page.provider.answer(request);
}

// The app's pick in the quick pick open, an index of its items or null when it was closed, and the step after it.
export function answer(id: string, index: number | null): Promise<Step> {
  const r = runs.get(id);
  if (!r?.pick) throw new HttpError(404, "No quick pick waits for that answer.");
  const pick = r.pick;
  r.pick = null;
  pick(index);
  return r.next.promise;
}

function showQuickPick<T extends string | QuickPickItem>(items: T[] | Promise<T[]>, options?: { placeHolder?: string; title?: string }): Promise<T | undefined> {
  const r = running.getStore();
  if (!r) return Promise.resolve(undefined); // no app asked, so nobody to show it to
  return Promise.resolve(items).then((list) => new Promise<T | undefined>((resolve) => {
    const timeout = setTimeout(() => r.pick?.(null), ASK_WAIT);
    r.pick = (index) => {
      clearTimeout(timeout);
      resolve(index === null ? undefined : list[index]);
    };
    const was = r.next;
    r.next = waiting();
    const quick = list.map((i): QuickPickItem => (typeof i === "string" ? { label: i }
      : { label: i.label, kind: i.kind, description: i.description, detail: i.detail, picked: i.picked }));
    was.resolve({ toasts: r.toasts.splice(0), ask: { id: r.id, placeholder: options?.placeHolder ?? options?.title ?? null, items: quick } });
  }));
}

// A message for the app that ran the command, as a toast; one said with no app to show it goes to desk's log.
function message(owner: string, text: string): Promise<undefined> {
  const r = running.getStore();
  if (r) r.toasts.push(text);
  else console.log(`desk: ${owner}: ${text}`);
  return Promise.resolve(undefined);
}

// --- the settings ------------------------------------------------------------------------------------------------------

// Every setting the extensions contribute, by its name.
const properties = () => new Map([...all.values()].flatMap((e) => Object.entries(e.manifest.contributes?.configuration?.properties ?? {})));

const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);

const WORDS: Record<string, string> = { integer: "a whole number", number: "a number", string: "text", boolean: "true or false", array: "a list", object: "an object", null: "null" };

// Why the value does not fit the setting, or "" when it does: its JSON Schema type, enum, pattern and bounds, which is
// what VS Code's Settings checks of a setting too.
export function wrong(p: Property, v: unknown): string {
  const types = p.type === undefined ? [] : [p.type].flat();
  const t = typeOf(v);
  if (types.length && !types.includes(t) && !(t === "integer" && types.includes("number"))) return `it must be ${types.map((x) => WORDS[x] ?? x).join(" or ")}`;
  if (p.enum && !p.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) return `it must be one of ${p.enum.map((e) => JSON.stringify(e)).join(", ")}`;
  if (p.pattern && typeof v === "string" && !new RegExp(p.pattern).test(v)) return p.patternErrorMessage ?? `it must match ${p.pattern}`;
  if (typeof v === "number" && p.minimum !== undefined && v < p.minimum) return `it must be ${p.minimum} or more`;
  if (typeof v === "number" && p.maximum !== undefined && v > p.maximum) return `it must be ${p.maximum} or less`;
  return "";
}

// The value a setting holds: the file's when it fits, else its default.
function valueOf(name: string): unknown {
  const p = properties().get(name), v = settings.value(name);
  return v !== undefined && (!p || !wrong(p, v)) ? v : p?.default;
}

// Set a contributed setting, checked against what its extension says it holds; one set to its default leaves the file,
// as desk's own do.
async function update(name: string, v: unknown) {
  const p = properties().get(name);
  if (!p) throw new HttpError(404, `No extension contributes the setting ${name}.`);
  const why = v === undefined ? "" : wrong(p, v);
  if (why) throw new HttpError(422, `${name}: ${why}.`);
  await settings.put(name, v === undefined || JSON.stringify(v) === JSON.stringify(p.default) ? undefined : v);
}

function configuration(section = "") {
  const full = (key: string) => (section ? `${section}.${key}` : key);
  return {
    get<T>(key: string, fallback?: T): T {
      const v = valueOf(full(key));
      return (v === undefined ? fallback : v) as T;
    },
    has: (key: string) => valueOf(full(key)) !== undefined,
    inspect: (key: string) => ({ key: full(key), defaultValue: properties().get(full(key))?.default, globalValue: settings.value(full(key)) }),
    update: (key: string, v: unknown) => update(full(key), v),
  };
}

// A hand edit that does not fit its setting is said once, as desk's own are (settings.ts, read); then the change goes
// to each running extension that listens.
settings.onChange((names) => {
  const props = properties();
  for (const name of names) {
    const p = props.get(name), v = settings.value(name);
    const why = p && v !== undefined ? wrong(p, v) : "";
    if (why) console.error(`desk: ${settings.FILE}: ${name} is left at its default, since ${why}`);
  }
  const e = { affectsConfiguration: (s: string) => names.some((n) => n === s || n.startsWith(`${s}.`)) };
  for (const { owner, listener } of configListeners) {
    try {
      void Promise.resolve(listener(e)).catch((error) => console.error(`desk: ${owner}`, error));
    } catch (error) {
      console.error(`desk: ${owner}`, error);
    }
  }
});

// Each extension's state in meta, read once as it activates, since a Memento's get answers at once.
async function memento(owner: string): Promise<Memento> {
  const prefix = `extension ${owner} `;
  const rows = (await sql().query<{ name: string; value: string }>("select name, value from meta where name like $1", [`${prefix}%`])).rows;
  const kept = new Map<string, unknown>(rows.map((r) => [r.name.slice(prefix.length), JSON.parse(r.value)]));
  return {
    get: <T>(key: string, fallback?: T) => (kept.has(key) ? (kept.get(key) as T) : fallback),
    async update(key, value) {
      kept.set(key, value);
      await sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [prefix + key, JSON.stringify(value)]);
    },
  };
}

// --- the API, one for each extension, as VS Code makes one for each (deskapi.ts) ---------------------------------------

export function api(owner: string) {
  return {
    window: {
      createStatusBarItem: (alignment: StatusBarAlignment = StatusBarAlignment.Left, priority = 0) => new StatusBarItem(owner, alignment, priority),
      showQuickPick,
      showInformationMessage: (text: string) => message(owner, text),
      showWarningMessage: (text: string) => message(owner, text),
      showErrorMessage: (text: string) => message(owner, text),
      registerCustomEditorProvider(viewType: string, provider: customeditors.CustomTextEditorProvider) {
        const contribution = all.get(owner)?.manifest.contributes?.customEditors?.find((c) => c.viewType === viewType);
        if (!contribution) throw new Error(`${owner} does not contribute the custom editor ${viewType} in its package.json`);
        return customeditors.register(owner, contribution, provider);
      },
      registerPageProvider(id: string, provider: PageProvider) {
        if (pages.has(id)) throw new Error(`page '${id}' already has a provider`);
        pages.set(id, { owner, title: all.get(owner)?.manifest.displayName ?? owner, provider });
        barChanged();
        return new Disposable(() => {
          if (pages.get(id)?.provider === provider) pages.delete(id);
          barChanged();
        });
      },
      registerApp(id: string, app: apps.App) {
        const drop = apps.register(owner, id, { title: all.get(owner)?.manifest.displayName ?? owner, ...app });
        barChanged();
        return new Disposable(() => {
          drop();
          barChanged();
        });
      },
      async setInboxItem(id: string, item: inboxItems.InboxItem | null) {
        const page = pages.get(id);
        if (page?.owner !== owner) throw new Error(`${owner} has no page ${id} for its Inbox item to open`);
        if (await (item ? inboxItems.put({ ...item, owner, page: id, agent: page.title }) : inboxItems.take(id))) sync.frameChanged();
      },
      quietUntil: (until: number | null) => push.quietUntil(until),
    },
    jira: { search: jira.search, catchUp: jira.catchUp },
    threads: {
      registerThreadProvider: (source: Notice["source"], provider: threadkinds.ThreadProvider) => new Disposable(threadkinds.register(source, provider)),
      followed: (source: Notice["source"]) => threads.followed(source),
      add: (source: Notice["source"], message: threadkinds.ThreadMessage) => threads.take(source, message),
      onDidChangeFollowed: (listener: () => unknown) => new Disposable(chatstore.onFollows(listener)),
    },
    chats: {
      keepOneChat: (agent: string) => new Disposable(lasting.keep(agent)),
      start: startChat,
      busy: chatBusy,
    },
    commands: {
      registerCommand(id: string, run: (...args: unknown[]) => unknown) {
        if (commands.has(id)) throw new Error(`command '${id}' already exists`);
        commands.set(id, { owner, run });
        barChanged();
        return new Disposable(() => {
          if (commands.get(id)?.run === run) commands.delete(id);
          barChanged();
        });
      },
      async executeCommand<T>(id: string, ...args: unknown[]): Promise<T> {
        const command = commands.get(id);
        if (!command) throw new Error(`command '${id}' not found`);
        return (await command.run(...args)) as T;
      },
    },
    lm: {
      registerMcpServerDefinitionProvider(id: string, provider: McpServerDefinitionProvider) {
        if (!all.get(owner)?.manifest.contributes?.mcpServerDefinitionProviders?.some((p) => p.id === id))
          throw new Error(`${owner} does not contribute the MCP server definition provider ${id} in its package.json`);
        if (mcp.has(id)) throw new Error(`MCP server definition provider '${id}' already exists`);
        const p: Provided = { owner, provider, server: null, error: null };
        mcp.set(id, p);
        const changed = provider.onDidChangeMcpServerDefinitions?.(() => void provide(id, p));
        void provide(id, p);
        return new Disposable(() => {
          changed?.dispose();
          if (mcp.get(id) === p) mcp.delete(id);
          return claudemcp.drop(id, owner);
        });
      },
    },
    workspace: {
      getConfiguration: configuration,
      onDidChangeConfiguration(listener: (e: { affectsConfiguration(section: string): boolean }) => unknown) {
        const entry = { owner, listener };
        configListeners.add(entry);
        return new Disposable(() => configListeners.delete(entry));
      },
      fs: customeditors.fs,
      onDidChangeTextDocument: (listener: (e: { document: customeditors.TextDocument }) => unknown) => customeditors.onDidChangeTextDocument(owner, listener),
    },
  };
}

// --- loading, and switching on and off ---------------------------------------------------------------------------------

// `import ... from "desk"` in an extension is deskapi.ts, bound to the extension by its folder, as VS Code's loader
// answers "vscode" with that extension's API.
const API = pathToFileURL(fileURLToPath(new URL(`./deskapi${EXT}`, import.meta.url))).href;
registerHooks({
  resolve(specifier, context, next) {
    const path = context.parentURL?.startsWith("file:") ? relative(DIR, fileURLToPath(context.parentURL)) : "";
    const owner = path && !path.startsWith("..") ? path.split(sep)[0]! : "";
    if (specifier === "desk") return { url: `${API}?extension=${encodeURIComponent(owner)}`, shortCircuit: true };
    if (owner && /^(@|[^./#])/.test(specifier) && !/^[a-z][a-z0-9+.-]*:/i.test(specifier)) return next(specifier, { ...context, parentURL: import.meta.url });
    return next(specifier, context);
  },
});

// Each folder of extensions/ with a manifest; read as desk starts, as VS Code reads its extensions as it starts.
function readAll() {
  for (const name of existsSync(DIR) ? readdirSync(DIR).sort() : []) {
    const dir = join(DIR, name), file = join(dir, "package.json");
    if (!existsSync(file)) continue;
    try {
      all.set(name, { name, dir, manifest: JSON.parse(readFileSync(file, "utf8")) as Manifest, running: null });
    } catch (error) {
      console.error(`desk: extensions/${name}/package.json does not read`, error);
    }
  }
}

async function activate(e: Extension) {
  const context: ExtensionContext = { globalState: await memento(e.name), subscriptions: [], extensionPath: e.dir,
    extensionMode: TEST ? ExtensionMode.Test : ExtensionMode.Production };
  e.running = { context };
  try {
    if (!e.manifest.main) return;
    const module = (await import(pathToFileURL(join(e.dir, e.manifest.main)).href)) as { activate?: (c: ExtensionContext) => unknown; deactivate?: () => unknown };
    e.running.deactivate = module.deactivate;
    await module.activate?.(context);
  } catch (error) {
    console.error(`desk: extension ${e.name} did not activate`, error);
    await deactivate(e);
  } finally {
    barChanged();
  }
}

// deactivate(), then what it holds in its subscriptions, then whatever else it made and left out of them, since off
// means desk shows nothing of it.
async function deactivate(e: Extension) {
  const r = e.running;
  if (!r) return;
  e.running = null;
  const quietly = async (what: string, f: () => unknown) => {
    try {
      await f();
    } catch (error) {
      console.error(`desk: extension ${e.name}'s ${what}`, error);
    }
  };
  await quietly("deactivate", () => r.deactivate?.());
  for (const d of r.context.subscriptions.splice(0)) await quietly("dispose", () => d.dispose());
  for (const item of shown) if (item.owner === e.name) shown.delete(item);
  for (const [id, c] of commands) if (c.owner === e.name) commands.delete(id);
  for (const l of configListeners) if (l.owner === e.name) configListeners.delete(l);
  for (const [id, p] of pages) if (p.owner === e.name) pages.delete(id);
  apps.drop(e.name);
  customeditors.drop(e.name);
  await inboxItems.drop(e.name);
  for (const [id, p] of mcp) if (p.owner === e.name) {
    mcp.delete(id);
    await quietly(`MCP server ${id}`, () => claudemcp.drop(id, e.name));
  }
  barChanged();
}

const named = async (table: "extensions_off" | "extensions_installed") => new Set((await sql().query<{ name: string }>(`select name from ${table}`)).rows.map((r) => r.name));

export async function start() {
  readAll();
  const off = await named("extensions_off"), installed = await named("extensions_installed");
  for (const e of all.values()) if (e.manifest.optional ? installed.has(e.name) : !off.has(e.name)) await activate(e);
}

export async function turn(name: string, on: boolean) {
  const e = all.get(name);
  if (!e) throw new HttpError(404, `No extension named ${name}.`);
  const table = e.manifest.optional ? "extensions_installed" : "extensions_off";
  if (on === Boolean(e.manifest.optional)) await sql().query(`insert into ${table} (name) values ($1) on conflict do nothing`, [name]);
  else await sql().query(`delete from ${table} where name = $1`, [name]);
  if (on && !e.running) await activate(e);
  if (!on) await deactivate(e);
  return page(e);
}

// Set an extension's settings, as its page does: each name its own, null taking it back to its default.
export async function configure(name: string, changes: Record<string, unknown>) {
  const e = all.get(name);
  if (!e) throw new HttpError(404, `No extension named ${name}.`);
  const own = e.manifest.contributes?.configuration?.properties ?? {};
  for (const key of Object.keys(changes)) if (!(key in own)) throw new HttpError(404, `${e.manifest.displayName ?? name} has no setting ${key}.`);
  for (const [key, v] of Object.entries(changes)) await update(key, v === null ? undefined : v);
  return page(e);
}

// What the Extensions page draws of one (extensions/ExtensionsPage.tsx there): its manifest's words and icon, whether
// it runs, its settings in their order with the value each holds, and its commands.
const where = (s: McpServerDefinition) => {
  if (s instanceof McpStdioServerDefinition) return [s.command, ...s.args].map((a) => (a.startsWith(`${HOME}/`) ? `~${a.slice(HOME.length)}` : a)).join(" ");
  const u = new URL(s.uri.toString());
  return u.host + u.pathname;
};

function servers(e: Extension) {
  return (e.manifest.contributes?.mcpServerDefinitionProviders ?? []).map((c) => {
    const p = mcp.get(c.id);
    const mine = p?.owner === e.name ? p : null;
    return { id: c.id, label: mine?.server?.label ?? c.label, where: mine?.server ? where(mine.server) : null, error: mine?.error ?? null };
  });
}

export async function tools(name: string) {
  if (!all.has(name)) throw new HttpError(404, `No extension named ${name}.`);
  const running = [...mcp].filter(([, p]) => p.owner === name && p.server);
  return Promise.all(running.map(async ([id, p]) => {
    try {
      return { id, tools: (await claudemcp.tools(toClaude(p.server!), true)) ?? [] };
    } catch (error) {
      return { id, error: claudemcp.failed(error) };
    }
  }));
}

function page(e: Extension) {
  const m = e.manifest, icon = m.icon && join(e.dir, m.icon);
  return {
    name: e.name, displayName: m.displayName ?? e.name, description: m.description ?? "", on: e.running !== null, optional: Boolean(m.optional),
    version: m.version ?? null, registry: registry.ofExtension(e.name),
    icon: icon && icon.endsWith(".svg") && existsSync(icon) ? readFileSync(icon, "utf8") : null,
    file: settings.FILE.startsWith(`${HOME}/`) ? `~${settings.FILE.slice(HOME.length)}` : settings.FILE,
    settings: Object.entries(m.contributes?.configuration?.properties ?? {})
      .sort(([, a], [, b]) => (a.order ?? Infinity) - (b.order ?? Infinity))
      .map(([key, p]) => ({ key, ...p, value: valueOf(key), set: settings.value(key) !== undefined })),
    commands: m.contributes?.commands ?? [],
    mcp: servers(e),
  };
}

export const list = () => [...all.values()].map(page);
export const one = (name: string) => {
  const e = all.get(name);
  if (!e) throw new HttpError(404, `No extension named ${name}.`);
  return page(e);
};
