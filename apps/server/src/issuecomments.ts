import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { clock } from "./activity.ts";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { PORT } from "./config.ts";
import * as db from "./db.ts";
import { sql, type Db } from "./db.ts";
import { HttpError } from "./httperror.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";

export type Author = "you" | "claude";

export interface Thread {
  id: string;
  issue: number;
  created: number;
  asked: number | null;
  resolved: number | null;
  resolved_by: Author | null;
}

export interface Comment {
  id: string;
  thread: string;
  author: Author;
  body: string;
  at: number;
  edited: number | null;
}

export interface Route {
  find: (slug: string) => string | null;
  open: (i: Issue, message: string) => Promise<string>;
}

type Sent = { message: string | null; to: string | null; failed?: string };

const LONG = 20_000;
const newId = (head: string) => `${head}-${randomUUID().slice(0, 6)}`;
const num = (v: unknown) => (v == null ? null : Number(v));
const asThread = (r: Record<string, unknown>): Thread =>
  ({ ...(r as unknown as Thread), issue: Number(r.issue), created: Number(r.created), asked: num(r.asked), resolved: num(r.resolved) });
const asComment = (r: Record<string, unknown>): Comment => ({ ...(r as unknown as Comment), at: Number(r.at), edited: num(r.edited) });

const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

export const chatRoute: Route = {
  find: (slug) => chats.ofIssue(slug)?.session ?? null,
  open: async (i, message) => {
    if (!isDir(agents.workdir(i))) throw new Error(`the issue's folder, ${i.folder}, is gone`);
    for (let going; (going = chats.startingOn(i.slug)); ) await going;
    const session = chats.sessionOfIssue(i.slug);
    if (session) {
      await agents.tell(session, message);
      return session;
    }
    return (await chats.onIssue(i, `${message}\n\n${agents.issueText(i)}`)).session;
  },
};

function words(body: unknown): string {
  const text = String(body ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new HttpError(422, "The comment is empty: send its words as body.");
  if (text.length > LONG) throw new HttpError(422, `The comment is ${text.length} characters: keep it under ${LONG}.`);
  return text;
}

const mentions = (text: string) => /(?<![\w@.])@claude(?![\w-])/i.test(text);

async function threadIn(q: Db, id: string): Promise<Thread> {
  const r = (await q.query<Record<string, unknown>>("select * from issue_threads where id = $1", [id])).rows[0];
  if (!r) throw new HttpError(404, `No thread ${id}: a comment's message names its thread by its id, as t-1a2b3c.`);
  return asThread(r);
}

async function commentIn(q: Db, id: string): Promise<Comment> {
  const r = (await q.query<Record<string, unknown>>("select * from issue_comments where id = $1", [id])).rows[0];
  if (!r) throw new HttpError(404, `No comment ${id}.`);
  return asComment(r);
}

async function numOf(slug: string, q: Db = sql()): Promise<number> {
  if (!(await store.exists(slug, q))) throw new HttpError(404, `No issue ${slug}.`);
  return (await store.load(slug, q)).num!;
}

async function slugFor(num: number, q: Db = sql()): Promise<string> {
  const row = (await q.query<{ slug: string }>("select slug from issues where num = $1", [num])).rows[0];
  if (!row) throw new HttpError(404, `No issue REIN-${num}.`);
  return row.slug;
}

const commentsOf = async (q: Db, threads: string[]): Promise<Comment[]> =>
  (await q.query<Record<string, unknown>>("select * from issue_comments where thread = any($1) order by at, rowid", [threads])).rows.map(asComment);

export async function list(slug: string): Promise<(Thread & { comments: Comment[] })[]> {
  const threads = (await sql().query<Record<string, unknown>>("select * from issue_threads where issue = $1 order by created, rowid", [await numOf(slug)])).rows.map(asThread);
  const all = await commentsOf(sql(), threads.map((t) => t.id));
  return threads.map((t) => ({ ...t, comments: all.filter((c) => c.thread === t.id) }));
}

const quoted = (c: Comment) => `${c.author === "you" ? "The user" : "Claude"}: ${c.body}`.split("\n").map((l) => `> ${l}`).join("\n");

const HOW = (id: string, thread: string) =>
  `Answer it there: curl -s "http://127.0.0.1:${PORT}/api/issues/${id}/comments/${thread}" --json '{"body": "..."}', with "resolve": true only once you did what it asks, never for an answer alone`;

function message(head: string, id: string, t: Thread, earlier: Comment[], text: string): string {
  const before = earlier.length ? `${earlier.map(quoted).join("\n")}\n\n` : "";
  return `${head} on ${id}, thread ${t.id}\n${before}${text}\n\n${HOW(id, t.id)}`;
}

async function deliver(slug: string, t: Thread, at: number, sent: string | null, route: Route): Promise<Sent & { thread: Thread }> {
  if (!sent) return { thread: t, message: null, to: null };
  const session = route.find(slug);
  if (session) return { thread: t, message: sent, to: session };
  try {
    return { thread: t, message: null, to: await route.open(await store.load(slug), sent) };
  } catch (error) {
    if (t.asked === at) await db.write((tx) => tx.query("update issue_threads set asked = null where id = $1", [t.id]));
    return { thread: t.asked === at ? { ...t, asked: null } : t, message: null, to: null, failed: (error as Error).message };
  }
}

export async function start(slug: string, body: unknown, route: Route = chatRoute): Promise<{ thread: Thread; comment: Comment } & Sent> {
  const text = words(body), at = clock.now();
  const made = await db.write(async (tx) => {
    const issue = await numOf(slug, tx);
    const asked = mentions(text);
    const t = asThread((await tx.query<Record<string, unknown>>(
      "insert into issue_threads (id, issue, created, asked) values ($1, $2, $3, $4) returning *", [newId("t"), issue, at, asked ? at : null])).rows[0]);
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into issue_comments (id, thread, author, body, at) values ($1, $2, 'you', $3, $4) returning *", [newId("c"), t.id, text, at])).rows[0]);
    return { thread: t, comment: c, sent: asked ? message("Comment", `REIN-${issue}`, t, [], text) : null };
  });
  return { comment: made.comment, ...(await deliver(slug, made.thread, at, made.sent, route)) };
}

export async function reply(id: string, body: unknown, route: Route = chatRoute): Promise<{ thread: Thread; comment: Comment } & Sent> {
  const text = words(body), at = clock.now();
  const made = await db.write(async (tx) => {
    const was = await threadIn(tx, id);
    const goes = was.asked != null || mentions(text);
    const earlier = was.asked == null && goes ? await commentsOf(tx, [id]) : [];
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into issue_comments (id, thread, author, body, at) values ($1, $2, 'you', $3, $4) returning *", [newId("c"), id, text, at])).rows[0]);
    const t = asThread((await tx.query<Record<string, unknown>>(
      "update issue_threads set resolved = null, resolved_by = null, asked = $2 where id = $1 returning *", [id, goes ? was.asked ?? at : was.asked])).rows[0]);
    return { thread: t, comment: c, slug: await slugFor(t.issue, tx), sent: goes ? message("Reply", `REIN-${t.issue}`, t, earlier, text) : null };
  });
  return { comment: made.comment, ...(await deliver(made.slug, made.thread, at, made.sent, route)) };
}

export async function resolve(id: string, on: boolean, by: Author = "you"): Promise<Thread> {
  return db.write(async (tx) => {
    await threadIn(tx, id);
    return asThread((await tx.query<Record<string, unknown>>(
      "update issue_threads set resolved = $2, resolved_by = $3 where id = $1 returning *", [id, on ? clock.now() : null, on ? by : null])).rows[0]);
  });
}

async function yours(tx: Db, id: string, what: string): Promise<Comment> {
  const c = await commentIn(tx, id);
  if (c.author !== "you") throw new HttpError(403, `Only your own comments can be ${what}.`);
  return c;
}

export async function edit(id: string, body: unknown): Promise<Comment> {
  const text = words(body);
  return db.write(async (tx) => {
    await yours(tx, id, "edited");
    return asComment((await tx.query<Record<string, unknown>>("update issue_comments set body = $2, edited = $3 where id = $1 returning *", [id, text, clock.now()])).rows[0]);
  });
}

export async function drop(id: string): Promise<void> {
  await db.write(async (tx) => {
    const c = await yours(tx, id, "deleted");
    const first = (await tx.query<{ id: string }>("select id from issue_comments where thread = $1 order by at, rowid limit 1", [c.thread])).rows[0];
    if (first?.id === id) {
      await tx.query("delete from issue_comments where thread = $1", [c.thread]);
      await tx.query("delete from issue_threads where id = $1", [c.thread]);
    } else await tx.query("delete from issue_comments where id = $1", [id]);
  });
}

export async function answer(slug: string, id: string, b: Record<string, unknown>): Promise<Thread & { comments: Comment[] }> {
  const resolving = b.resolve === true;
  const text = b.body == null && resolving ? null : words(b.body);
  return db.write(async (tx) => {
    const issue = await numOf(slug, tx);
    if ((await threadIn(tx, id)).issue !== issue) throw new HttpError(404, `No thread ${id} on REIN-${issue}: list them with GET /api/issues/REIN-${issue}/comments.`);
    const at = clock.now();
    if (text) await tx.query("insert into issue_comments (id, thread, author, body, at) values ($1, $2, 'claude', $3, $4)", [newId("c"), id, text, at]);
    if (resolving) await tx.query("update issue_threads set resolved = $2, resolved_by = 'claude' where id = $1", [id, at]);
    return { ...(await threadIn(tx, id)), comments: await commentsOf(tx, [id]) };
  });
}
