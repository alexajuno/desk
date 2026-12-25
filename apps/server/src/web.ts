// desk's app (apps/web: React, MobX), the page behind every one of desk's addresses (ported from desk/web.py).
import { createReadStream, existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import type { FastifyReply } from "fastify";
import { git } from "./agents.ts";
import { REPO } from "./config.ts";
import { HttpError } from "./pages.ts";

const APP = join(REPO, "apps", "web"), DIST = join(APP, "dist");
export const FAVICON = join(DIST, "favicon.svg");

export const VERSION = (await git(REPO, "log", "-1", "--format=%h", "--", "apps", "extensions")) ?? "";

export function build(): string {
  try {
    return [...readFileSync(join(DIST, "index.html"), "utf8").matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]).sort().join(" ");
  } catch {
    return "";
  }
}

export function takeBuild(app = APP) {
  const next = join(app, "dist-next"), dist = join(app, "dist"), last = join(app, "dist-last");
  if (!existsSync(next)) return;
  rmSync(last, { recursive: true, force: true });
  if (existsSync(dist)) renameSync(dist, last);
  renameSync(next, dist);
  rmSync(last, { recursive: true, force: true });
}

// What Python's mimetypes, which Starlette's FileResponse asks, names each kind of file desk serves.
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".map": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".ico": "image/vnd.microsoft.icon", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2", ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".mp4": "video/mp4", ".webm": "video/webm",
  ".xml": "application/xml", ".zip": "application/zip", ".gz": "application/gzip", ".py": "text/x-python; charset=utf-8",
  ".sh": "application/x-sh", ".yaml": "application/yaml", ".yml": "application/yaml", ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};

// A file as it is, with its type, size and time, as Starlette's FileResponse sends one.
export function sendFile(reply: FastifyReply, path: string, cache?: string) {
  const stat = statSync(path), etag = `"${(stat.mtimeMs / 1000).toString(16)}-${stat.size.toString(16)}"`;
  reply.header("last-modified", stat.mtime.toUTCString());
  reply.header("etag", etag);
  if (cache) reply.header("cache-control", cache);
  if (reply.request.headers["if-none-match"] === etag) return reply.code(304).send();
  reply.header("content-type", TYPES[extname(path).toLowerCase()] ?? "text/plain; charset=utf-8");
  reply.header("content-length", stat.size);
  return reply.send(createReadStream(path));
}

const zip = promisify(gzip), shrink = promisify(brotliCompress);

export async function packed(reply: FastifyReply, value: unknown) {
  return reply.header("content-type", TYPES[".json"]).header("content-encoding", "gzip").send(await zip(JSON.stringify(value), { level: 4 }));
}

const small = new Map<string, Promise<Buffer>>();

async function sendSmall(reply: FastifyReply, path: string, cache: string) {
  let body = small.get(path);
  if (!body) small.set(path, (body = shrink(readFileSync(path), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })));
  return reply.header("content-type", TYPES[extname(path)]).header("content-encoding", "br").header("vary", "accept-encoding").header("cache-control", cache).send(await body);
}

// The app's page, for any of desk's own addresses: the app draws whichever page the address names.
export function index(reply: FastifyReply) {
  const page = join(DIST, "index.html");
  if (!existsSync(page)) throw new HttpError(503, "The app is not built: run bin/build.");
  return sendFile(reply, page, "no-cache");
}

// One of the build's own files, when the path stays inside it.
export function asset(reply: FastifyReply, path: string, cache: string) {
  const dist = resolve(DIST), file = resolve(dist, path);
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "Not Found");
  if (/\.(?:js|css)$/.test(file) && /\bbr\b/.test(String(reply.request.headers["accept-encoding"]))) return sendSmall(reply, file, cache);
  return sendFile(reply, file, cache);
}
