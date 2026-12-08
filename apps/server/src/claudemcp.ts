import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DATA_DIR, HOME, TEST } from "./config.ts";
import { sql } from "./db.ts";
import { run, which } from "./proc.ts";

export type McpServer =
  | { type: "http" | "sse"; url: string; headers?: Record<string, string> }
  | { type: "stdio"; command: string; args?: string[]; env?: Record<string, string> };

const DIR = TEST ? join(DATA_DIR, "claude") : process.env.CLAUDE_CONFIG_DIR;
const FILE = join(DIR ?? HOME, ".claude.json");

export const SHOWN = FILE.startsWith(`${HOME}/`) ? `~${FILE.slice(HOME.length)}` : FILE;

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

async function claude(args: string[], input?: string) {
  const bin = which("claude");
  if (!bin) throw new Error("no claude on desk's PATH");
  if (DIR) mkdirSync(DIR, { recursive: true });
  const r = await run([bin, "mcp", ...args, "-s", "user"], { env: env(), input, timeout: 30 });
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

export function failed(error: unknown): string {
  if ((error as { code?: unknown }).code === 401) return "It asks for a sign-in, which Claude Code makes and desk cannot: run /mcp in claude to sign in.";
  return `desk could not list its tools: ${(error as Error).message}`;
}
