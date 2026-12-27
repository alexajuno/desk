import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { type IncomingHttpHeaders, type IncomingMessage, request } from "node:http";
import { extname, resolve, sep } from "node:path";
import type { Readable } from "node:stream";
import type { FastifyReply, FastifyRequest } from "fastify";
import { HttpError } from "./httperror.ts";
import * as web from "./web.ts";

export interface App {
  url: string;
  files: string;
  title?: string;
  refuse?(method: string, path: string): string | null;
}

export interface Listed { name: string; href: string; mark: string }

const HOPS = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];

const marked = (href: string, file: string) => {
  const drawn = existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 8) : "";
  return drawn ? `${href}?v=${drawn}` : href;
};

const apps = new Map<string, App & { owner: string; title: string }>();

export function register(owner: string, id: string, app: App & { title: string }) {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`'${id}' cannot name an app: its address is /${id}/`);
  if (apps.has(id)) throw new Error(`app '${id}' already exists`);
  const held = { ...app, owner, url: new URL(app.url).origin };
  apps.set(id, held);
  return () => { if (apps.get(id) === held) apps.delete(id); };
}

export function drop(owner: string) {
  for (const [id, app] of apps) if (app.owner === owner) apps.delete(id);
}

const rein = (): Listed => ({ name: "rein", href: "/", mark: marked("/favicon.svg", web.FAVICON) });

export const list = (): Listed[] => [rein(), ...[...apps].map(([id, app]) => ({ name: app.title, href: `/${id}/`, mark: marked(`/${id}/icon.svg`, resolve(app.files, "icon.svg")) }))];

const passed = (headers: IncomingHttpHeaders) => Object.fromEntries(Object.entries(headers).filter(([name, value]) => value !== undefined && !HOPS.includes(name)));

export function page(req: FastifyRequest<{ Params: Record<string, string> }>, reply: FastifyReply) {
  const app = apps.get(req.params.app!), path = req.params["*"] ?? "";
  if (!app && !extname(path) && req.headers.accept?.includes("text/html")) return web.index(reply.code(404));
  if (!app) throw new HttpError(404, "Not Found");
  if (!extname(path)) return web.index(reply);
  const root = resolve(app.files), file = resolve(root, path);
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "Not Found");
  return web.sendFile(reply, file, "no-cache");
}

export async function pass(req: FastifyRequest<{ Params: Record<string, string> }>, reply: FastifyReply) {
  const app = apps.get(req.params.app!);
  if (!app) throw new HttpError(404, "Not Found");
  const no = app.refuse?.(req.method, req.url);
  if (no) return reply.code(403).send({ error: no });
  const answer = await new Promise<IncomingMessage | null>((done) => {
    const asked = request(app.url, { method: req.method, path: req.raw.url, headers: passed(req.headers) }, done);
    asked.on("error", () => done(null));
    reply.raw.on("close", () => asked.destroy());
    if (req.body) (req.body as Readable).pipe(asked);
    else asked.end();
  });
  if (!answer) return reply.code(503).send({ error: `${app.title} is not answering.` });
  reply.hijack();
  answer.on("error", () => reply.raw.destroy());
  reply.raw.writeHead(answer.statusCode!, passed(answer.headers));
  reply.raw.flushHeaders();
  answer.pipe(reply.raw);
}
