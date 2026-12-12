import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as claudemcp from "./claudemcp.ts";
import { HOME, REPO } from "./config.ts";
import { HttpError } from "./httperror.ts";
import { which } from "./proc.ts";

export const OFFICIAL = "https://registry.modelcontextprotocol.io";
const FILE = join(REPO, "registry.json");
const DESK = "dev.desk";
const OWNER = "registry ";
const RUNNERS: Record<string, string> = { npm: "npx", pypi: "uvx", oci: "docker" };

interface Input {
  name?: string;
  value?: string;
  default?: string;
  isRequired?: boolean;
  isSecret?: boolean;
  description?: string;
}

interface Arg extends Input {
  type: "positional" | "named";
}

interface Remote {
  type: string;
  url: string;
  headers?: Input[];
  variables?: Record<string, Input>;
}

interface Package {
  registryType: string;
  identifier: string;
  version?: string;
  transport: { type: string; url?: string };
  packageArguments?: Arg[];
  environmentVariables?: Input[];
}

interface Server {
  name: string;
  title?: string;
  description?: string;
  version: string;
  websiteUrl?: string;
  repository?: { url?: string };
  remotes?: Remote[];
  packages?: Package[];
}

interface Listed {
  server: Server;
  _meta?: Record<string, unknown>;
}

const ours = (l: Listed) => l._meta?.[DESK] as { extension?: string; official?: boolean } | undefined;
const status = (l: Listed) => (l._meta?.["io.modelcontextprotocol.registry/official"] as { status?: string } | undefined)?.status;

function desks(): Listed[] {
  if (!existsSync(FILE)) return [];
  return (JSON.parse(readFileSync(FILE, "utf8")) as { servers?: Listed[] }).servers ?? [];
}

export function ofExtension(name: string) {
  const l = desks().find((l) => ours(l)?.extension === name);
  return l ? { name: l.server.name, version: l.server.version, official: ours(l)?.official === true } : null;
}

const missing = (inputs: Input[]) => inputs.filter((i) => i.isRequired && i.value === undefined && i.default === undefined).map((i) => i.name ?? "a value");

function argsOf(p: Package) {
  const args: string[] = [];
  for (const a of p.packageArguments ?? []) {
    const v = a.value ?? a.default;
    if (v === undefined) continue;
    if (a.type === "named" && a.name) args.push(a.name);
    args.push(v);
  }
  return args;
}

function configOf(s: Server): { config: claudemcp.McpServer | null; why: string | null } {
  const remote = s.remotes?.find((r) => r.type === "streamable-http") ?? s.remotes?.find((r) => r.type === "sse");
  if (remote) {
    const needs = [...missing(remote.headers ?? []), ...Object.keys(remote.variables ?? {}).filter((v) => remote.url.includes(`{${v}}`))];
    if (needs.length) return { config: null, why: `It needs ${needs.join(", ")}, which desk does not ask for yet.` };
    const headers = Object.fromEntries((remote.headers ?? []).filter((h) => h.name && h.value !== undefined).map((h) => [h.name!, h.value!]));
    return { config: { type: remote.type === "sse" ? "sse" : "http", url: remote.url, ...(Object.keys(headers).length ? { headers } : {}) }, why: null };
  }
  const p = s.packages?.find((p) => p.transport.type === "stdio" && p.registryType in RUNNERS);
  if (!p) return { config: null, why: s.packages?.length ? `desk cannot run its ${s.packages.map((p) => p.registryType).join(" or ")} package yet.` : "It names no server desk can reach." };
  const needs = [...missing(p.environmentVariables ?? []), ...missing(p.packageArguments ?? [])];
  if (needs.length) return { config: null, why: `It needs ${needs.join(", ")}, which desk does not ask for yet.` };
  const runner = RUNNERS[p.registryType]!;
  if (!which(runner)) return { config: null, why: `It runs with ${runner}, which is not on desk's PATH.` };
  const pinned = p.version ? (p.registryType === "npm" ? `${p.identifier}@${p.version}` : p.registryType === "pypi" ? `${p.identifier}==${p.version}` : p.identifier) : p.identifier;
  const lead = p.registryType === "npm" ? ["-y", pinned] : p.registryType === "pypi" ? [pinned] : ["run", "-i", "--rm", pinned];
  const env = Object.fromEntries((p.environmentVariables ?? []).filter((e) => e.name && (e.value ?? e.default) !== undefined).map((e) => [e.name!, (e.value ?? e.default)!]));
  return { config: { type: "stdio", command: runner, args: [...lead, ...argsOf(p)], ...(Object.keys(env).length ? { env } : {}) }, why: null };
}

function entry(source: "desk" | "mcp", l: Listed, owned: Map<string, string>) {
  const s = l.server, mine = ours(l);
  const remote = s.remotes?.[0], p = s.packages?.[0];
  const { config, why } = mine?.extension ? { config: null, why: null } : configOf(s);
  return {
    source, name: s.name, title: s.title || s.name, description: s.description ?? "", version: s.version,
    extension: mine?.extension ?? null, official: mine?.official === true,
    remote: remote ? { type: remote.type, url: remote.url } : null,
    package: p ? { registryType: p.registryType, identifier: p.identifier, version: p.version ?? null, transport: p.transport.type } : null,
    repository: s.repository?.url ?? null, website: s.websiteUrl ?? null,
    config, why,
    installed: [...owned].find(([, owner]) => owner === OWNER + s.name)?.[0] ?? null,
  };
}

export type Entry = ReturnType<typeof entry>;

async function official(path: string): Promise<unknown> {
  const r = await fetch(`${OFFICIAL}/v0.1${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (r.status === 404) throw new HttpError(404, "The MCP Registry has no such server.");
  if (!r.ok) throw new Error(`the MCP Registry answered ${r.status}`);
  return r.json();
}

const haystack = (s: Server) => `${s.title ?? ""} ${s.name} ${s.description ?? ""}`.toLowerCase();
const matches = (s: Server, q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => haystack(s).includes(w));

function variants(q: string) {
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const reversed = q.includes(".") ? [q.toLowerCase().split(".").reverse().join(".")] : [];
  return [...new Set([q, ...reversed, ...words])].slice(0, 4);
}

function rank(s: Server, q: string) {
  const t = (s.title ?? "").toLowerCase(), n = s.name.toLowerCase(), w = q.toLowerCase();
  if (t === w || n.split("/").pop() === w) return 4;
  if (t.includes(w) || n.includes(w)) return 3;
  if (matches(s, q)) return 2;
  return 1;
}

export async function search(q: string) {
  const query = q.trim(), owned = await claudemcp.owners();
  const desk = desks().filter((l) => !query || matches(l.server, query)).map((l) => entry("desk", l, owned));
  if (!query) return { desk, mcp: [], error: null };
  try {
    const pages = await Promise.all(variants(query).map((v) => official(`/servers?${new URLSearchParams({ search: v, version: "latest", limit: "30" })}`) as Promise<{ servers?: Listed[] }>));
    const seen = new Map<string, Listed>();
    for (const l of pages.flatMap((p) => p.servers ?? [])) if (!seen.has(l.server.name) && status(l) !== "deleted") seen.set(l.server.name, l);
    for (const d of desk) seen.delete(d.name);
    const found = [...seen.values()].map((l, n) => ({ l, n, r: rank(l.server, query) })).sort((a, b) => b.r - a.r || a.n - b.n);
    return { desk, mcp: found.slice(0, 30).map(({ l }) => entry("mcp", l, owned)), error: null };
  } catch (error) {
    return { desk, mcp: [], error: `desk could not search the MCP Registry: ${(error as Error).message}` };
  }
}

export async function one(name: string) {
  if (!name) throw new HttpError(422, "Name the server, as ?name=io.draw/mcp.");
  const owned = await claudemcp.owners();
  const d = desks().find((l) => l.server.name === name);
  if (d) return entry("desk", d, owned);
  return entry("mcp", (await official(`/servers/${encodeURIComponent(name)}/versions/latest`)) as Listed, owned);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");

function nameFor(e: Entry, taken: Record<string, unknown>) {
  const tries = [slug(e.title), slug(e.name)];
  for (let n = 2; n < 10; n++) tries.push(`${slug(e.name)}-${n}`);
  const free = tries.find((t) => t && taken[t] === undefined);
  if (!free) throw new HttpError(409, `Claude Code already has servers named ${tries.slice(0, 2).join(" and ")}.`);
  return free;
}

export async function install(name: string) {
  const e = await one(name);
  if (e.extension) throw new HttpError(409, `${e.title} comes with desk as an extension: switch it on instead.`);
  if (e.installed) return e;
  if (!e.config) throw new HttpError(409, e.why ?? `desk cannot install ${e.title}.`);
  await claudemcp.put(nameFor(e, claudemcp.servers()), e.config, OWNER + e.name);
  return one(name);
}

const tilde = (path: string) => (path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path);

function where(raw: Record<string, unknown>) {
  if (typeof raw.url === "string") {
    try {
      const u = new URL(raw.url);
      return u.host + u.pathname;
    } catch {
      return raw.url.split("?")[0]!;
    }
  }
  const lead = (Array.isArray(raw.args) ? raw.args : []).find((a): a is string => typeof a === "string" && !a.startsWith("-"));
  return [tilde(String(raw.command ?? "")), lead].filter(Boolean).join(" ");
}

const typed = (raw: Record<string, unknown>) => ({ ...raw, type: typeof raw.type === "string" ? raw.type : raw.url ? "http" : "stdio" }) as claudemcp.McpServer;

export async function claudes() {
  const owned = await claudemcp.owners();
  const servers = await Promise.all(Object.entries(claudemcp.servers()).map(async ([name, value]) => {
    const raw = (value ?? {}) as Record<string, unknown>, owner = owned.get(name) ?? null, server = typed(raw);
    return {
      name, type: server.type, where: where(raw),
      by: owner === null ? "hand" : owner.startsWith(OWNER) ? "registry" : "extension",
      registry: owner?.startsWith(OWNER) ? owner.slice(OWNER.length) : null,
      extension: owner !== null && !owner.startsWith(OWNER) ? owner : null,
      auth: await claudemcp.auth(name, server),
    };
  }));
  return { file: claudemcp.SHOWN, credentials: claudemcp.CREDENTIALS_SHOWN, servers };
}

function configured(name: string) {
  const raw = claudemcp.servers()[name] as Record<string, unknown> | undefined;
  if (!raw) throw new HttpError(404, `Claude Code has no MCP server named ${name}.`);
  return typed(raw);
}

const listed = async (name: string, server: claudemcp.McpServer) => ({ tools: await claudemcp.tools(claudemcp.withGrant(name, server)) });
const unauthorized = (error: unknown) => (error as { code?: unknown }).code === 401;

export async function toolsOf(name: string) {
  const server = configured(name);
  try {
    return await listed(name, server);
  } catch (error) {
    if (!unauthorized(error) || !claudemcp.hasGrant(name, server)) return { error: claudemcp.failed(error) };
  }
  try {
    await claudemcp.check(name);
    return await listed(name, server);
  } catch (error) {
    if (unauthorized(error)) return { error: "Claude Code's sign-in did not let desk list its tools: Disconnect, then Connect again." };
    return { error: claudemcp.failed(error) };
  }
}

export async function signIn(name: string) {
  if (configured(name).type === "stdio") throw new HttpError(409, `${name} runs on this machine, so it has no sign-in.`);
  try {
    return { url: await claudemcp.signIn(name) };
  } catch (error) {
    throw new HttpError(409, `Claude Code did not start the sign-in: ${(error as Error).message}`);
  }
}

export async function signedIn(name: string) {
  const done = claudemcp.signingIn(name);
  if (!done) throw new HttpError(404, `No sign-in to ${name} is waiting.`);
  try {
    await done;
  } catch (error) {
    throw new HttpError(409, (error as Error).message);
  }
  return claudes();
}

export async function signOut(name: string) {
  configured(name);
  await claudemcp.signOut(name);
  return claudes();
}

export async function uninstall(name: string) {
  const owner = await claudemcp.ownerOf(name);
  if (!owner?.startsWith(OWNER)) throw new HttpError(409, `desk did not install ${name} from a registry, so it leaves it as it is.`);
  await claudemcp.drop(name, owner);
  return claudes();
}
