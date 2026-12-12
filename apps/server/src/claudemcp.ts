import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DATA_DIR, HOME, TEST } from "./config.ts";
import { sql } from "./db.ts";
import { run, shJoin, which } from "./proc.ts";

export type McpServer =
  | { type: "http" | "sse"; url: string; headers?: Record<string, string> }
  | { type: "stdio"; command: string; args?: string[]; env?: Record<string, string> };

const DIR = TEST ? join(DATA_DIR, "claude") : process.env.CLAUDE_CONFIG_DIR;
const FILE = join(DIR ?? HOME, ".claude.json");
const CREDENTIALS = join(DIR ?? join(HOME, ".claude"), ".credentials.json");

const tilde = (path: string) => (path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path);
export const SHOWN = tilde(FILE);
export const CREDENTIALS_SHOWN = tilde(CREDENTIALS);

export function servers(): Record<string, unknown> {
  if (!existsSync(FILE)) return {};
  return (JSON.parse(readFileSync(FILE, "utf8")).mcpServers ?? {}) as Record<string, unknown>;
}

function env() {
  const e: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("CLAUDE")) e[k] = v;
  if (DIR) e.CLAUDE_CONFIG_DIR = DIR;
  return e;
}

function claudeBin() {
  const bin = which("claude");
  if (!bin) throw new Error("no claude on desk's PATH");
  if (DIR) mkdirSync(DIR, { recursive: true });
  return bin;
}

async function claude(args: string[], input?: string, scope: string[] = ["-s", "user"]) {
  const r = await run([claudeBin(), "mcp", ...args, ...scope], { env: env(), input, timeout: 30 });
  if (r.code) throw new Error(`claude mcp ${args[0]} ${args[1]}: ${(r.stderr || r.stdout).trim()}`);
}

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(f: () => Promise<T>): Promise<T> {
  const next = queue.then(f);
  queue = next.catch(() => {});
  return next;
}

const key = (name: string) => `mcp ${name}`;
export const ownerOf = async (name: string) => (await sql().query<{ value: string }>("select value from meta where name = $1", [key(name)])).rows[0]?.value;
const own = (name: string, owner: string) =>
  sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [key(name), owner]);

export const put = (name: string, server: McpServer, owner: string) => serial(async () => {
  const now = servers()[name];
  if (isDeepStrictEqual(now, server)) return void (await own(name, owner));
  if (now !== undefined) {
    if ((await ownerOf(name)) !== owner) throw new Error(`Claude Code already has an MCP server named ${name} that desk did not add for ${owner}, so desk left it as it is.`);
    await claude(["remove", name]);
  }
  await claude(["add-json", name, "-"], JSON.stringify(server));
  await own(name, owner);
});

export const drop = (name: string, owner: string) => serial(async () => {
  if ((await ownerOf(name)) !== owner) return;
  if (servers()[name] !== undefined) await claude(["remove", name]);
  await sql().query("delete from meta where name = $1", [key(name)]);
});

export async function owners(): Promise<Map<string, string>> {
  const rows = (await sql().query<{ name: string; value: string }>("select name, value from meta where name like 'mcp %'")).rows;
  return new Map(rows.map((r) => [r.name.slice(4), r.value]));
}

function transport(server: McpServer) {
  if (server.type === "stdio") return new StdioClientTransport({ command: server.command, args: server.args, env: server.env });
  const url = new URL(server.url), requestInit = { headers: server.headers };
  return server.type === "sse" ? new SSEClientTransport(url, { requestInit }) : new StreamableHTTPClientTransport(url, { requestInit });
}

export async function tools(server: McpServer, start = false) {
  if (server.type === "stdio" && !start) return null;
  const client = new Client({ name: "desk", version: "1" });
  try {
    await client.connect(transport(server), { timeout: server.type === "stdio" ? 60_000 : 10_000 });
    return (await client.listTools(undefined, { timeout: 10_000 })).tools.map((t) => ({ name: t.name, description: t.description ?? "" }));
  } finally {
    await client.close();
  }
}

interface Grant {
  serverName?: string;
  serverUrl?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}

function grant(name: string, url: string): Grant | undefined {
  if (!existsSync(CREDENTIALS)) return undefined;
  const all = (JSON.parse(readFileSync(CREDENTIALS, "utf8")).mcpOAuth ?? {}) as Record<string, Grant>;
  return Object.values(all).find((g) => g.serverName === name && g.serverUrl === url && g.accessToken);
}

export type Auth = "in" | "needed" | null;

export async function auth(name: string, server: McpServer): Promise<Auth> {
  if (server.type === "stdio") return null;
  const g = grant(name, server.url);
  if (g && (g.refreshToken || !g.expiresAt || g.expiresAt > Date.now())) return "in";
  try {
    const r = await fetch(server.url, { headers: { ...server.headers, accept: "text/event-stream" }, signal: AbortSignal.timeout(5_000) });
    await r.body?.cancel();
    return r.status === 401 ? "needed" : null;
  } catch {
    return null;
  }
}

export function withGrant(name: string, server: McpServer): McpServer {
  if (server.type === "stdio") return server;
  const g = grant(name, server.url);
  return g ? { ...server, headers: { ...server.headers, Authorization: `Bearer ${g.accessToken}` } } : server;
}

export const hasGrant = (name: string, server: McpServer) => server.type !== "stdio" && grant(name, server.url) !== undefined;

export const check = (name: string) => claude(["get", name], undefined, []);

interface Signing {
  child: ChildProcess;
  done: Promise<void>;
  stop: (why: string) => void;
}

const signing = new Map<string, Signing>();
const SIGN_IN_WAIT = 10 * 60_000;
const plain = (s: string) => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");

export function signIn(name: string): Promise<string> {
  const bin = claudeBin(), script = which("script");
  if (!script) throw new Error("no script on desk's PATH, which gives Claude Code's sign-in the terminal it asks for");
  signing.get(name)?.stop("Another Connect started a new sign-in.");
  const child = spawn(script, ["-qfec", shJoin([bin, "mcp", "login", name]), "/dev/null"], {
    env: { ...env(), BROWSER: which("true") ?? "true" }, stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", stopped = "";
  let found!: (url: string) => void, lost!: (error: Error) => void;
  const url = new Promise<string>((resolve, reject) => { found = resolve; lost = reject; });
  const read = (chunk: Buffer) => {
    out += chunk.toString();
    const m = /(https?:\/\/[^\s\x07\x1b]+)[\s\x07\x1b]/.exec(out);
    if (m) found(m[1]!);
  };
  child.stdout!.on("data", read);
  child.stderr!.on("data", read);
  const stop = (why: string) => { stopped = why; child.kill(); };
  const timer = setTimeout(() => stop("The sign-in waited 10 minutes for the browser and gave up."), SIGN_IN_WAIT);
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", (error) => lost(error));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (signing.get(name)?.child === child) signing.delete(name);
      const why = stopped || plain(out).split("\n").map((l) => l.trim()).filter(Boolean).pop() || `claude mcp login ended with ${code}`;
      lost(new Error(why));
      if (code === 0 && !stopped) resolve();
      else reject(new Error(why));
    });
  });
  done.catch(() => {});
  signing.set(name, { child, done, stop });
  return url;
}

export const signingIn = (name: string) => signing.get(name)?.done ?? null;

export async function signOut(name: string) {
  signing.get(name)?.stop("Disconnect ended the sign-in.");
  await claude(["logout", name], undefined, []);
}

export function failed(error: unknown): string {
  if ((error as { code?: unknown }).code === 401) return "It asks for a sign-in, which Claude Code makes and desk cannot: run /mcp in claude to sign in.";
  return `desk could not list its tools: ${(error as Error).message}`;
}
