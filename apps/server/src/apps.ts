import { type IncomingHttpHeaders, type IncomingMessage, request } from "node:http";
import type { Readable } from "node:stream";
import type { FastifyReply, FastifyRequest } from "fastify";
import { HttpError } from "./httperror.ts";
import * as web from "./web.ts";

export interface App {
  url: string;
  title?: string;
  refuse?(method: string, path: string): string | null;
}

export interface Listed { name: string; href: string; mark: string }

const HOPS = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];
const DESK: Listed = { name: "desk", href: "/", mark: "/favicon.svg" };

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

export const list = (): Listed[] => [DESK, ...[...apps].map(([id, app]) => ({ name: app.title, href: `/${id}/`, mark: `/${id}/icon.svg` }))];

const passed = (headers: IncomingHttpHeaders) => Object.fromEntries(Object.entries(headers).filter(([name, value]) => value !== undefined && !HOPS.includes(name)));

export function door(req: FastifyRequest<{ Params: Record<string, string> }>, reply: FastifyReply) {
  const id = req.params.app!;
  if (!apps.has(id)) throw new HttpError(404, "Not Found");
  return reply.redirect(`/${id}/${new URL(req.url, "http://desk").search}`, 308);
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
  if (!answer) {
    if (req.method === "GET" && req.headers.accept?.includes("text/html")) return web.index(reply.code(503));
    return reply.code(503).send({ error: `${app.title} is not answering.` });
  }
  reply.hijack();
  answer.on("error", () => reply.raw.destroy());
  reply.raw.writeHead(answer.statusCode!, passed(answer.headers));
  reply.raw.flushHeaders();
  answer.pipe(reply.raw);
}
