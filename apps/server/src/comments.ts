// Comments on a session's diff lines that stay on their lines, as GitHub's review threads (rein issue "Comments stay on
// their diff lines, as GitHub's threads", the user, 28 Oct: "we need to clone github's comment system").
//
// The user's comment waits on its lines, pending, until Submit review sends every pending one of the session as one
// message to it (step 2); Ctrl Enter sends one at once. The message names each thread by its id, and the
// session answers on it (POST /api/sessions/<session>/comments/<thread>), which puts its words under the user's in Changes,
// and the chat draws the same answer where it sees that call: "for now, i want it to be in both" (the user, 16 Nov,
// step 3).
import { randomUUID } from "node:crypto";
import * as db from "./db.ts";
import { sql, type Db } from "./db.ts";
import { PORT } from "./config.ts";
import { git } from "./agents.ts";
import type { FileDiff, Placed } from "./diff.ts";
import { HttpError } from "./httperror.ts";
import { cwdOf, listed, ofOwner, ofSession, rowIn, rowsOf, type Owner } from "./owners.ts";

export type Side = "old" | "new";
export type Author = "you" | "claude";

export interface Thread {
  id: string;
  change: string;
  path: string;
  blob: string | null;
  old: string | null;
  start_side: Side;
  start_line: number;
  side: Side;
  line: number;
  quote: string;
  created: number;
  resolved: number | null;
  resolved_by: Author | null;
  fixed_in: string | null;
}

export interface Comment {
  id: string;
  thread: string;
  author: Author;
  body: string;
  at: number;
  sent: number | null;
  review: string | null;
}

const LONG = 20_000; // characters, as a reply to a thread (replies.ts)
const now = () => Date.now() / 1000;
const newId = (head: string) => `${head}-${randomUUID().slice(0, 6)}`;
const num = (v: unknown) => (v == null ? null : Number(v));
const asThread = (r: Record<string, unknown>): Thread =>
  ({ ...(r as unknown as Thread), start_line: Number(r.start_line), line: Number(r.line), created: Number(r.created), resolved: num(r.resolved) });
const asComment = (r: Record<string, unknown>): Comment => ({ ...(r as unknown as Comment), at: Number(r.at), sent: num(r.sent) });

function words(body: unknown): string {
  const text = String(body ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new HttpError(422, "The comment is empty: send its words as body.");
  if (text.length > LONG) throw new HttpError(422, `The comment is ${text.length} characters: keep it under ${LONG}.`);
  return text;
}

async function threadIn(q: Db, id: string): Promise<Thread> {
  const r = (await q.query<Record<string, unknown>>("select * from diff_threads where id = $1", [id])).rows[0];
  if (!r) throw new HttpError(404, `No thread ${id}: the review's message names each thread by its id, as t-1a2b3c.`);
  return asThread(r);
}

async function commentIn(q: Db, id: string): Promise<Comment> {
  const r = (await q.query<Record<string, unknown>>("select * from diff_comments where id = $1", [id])).rows[0];
  if (!r) throw new HttpError(404, `No comment ${id}.`);
  return asComment(r);
}

export async function list(session: string): Promise<(Thread & { comments: Comment[] })[]> {
  const ids = (await rowsOf((await ofSession(session)).id)).map((r) => r.id);
  const threads = (await sql().query<Record<string, unknown>>("select * from diff_threads where change = any($1) order by created", [ids])).rows.map(asThread);
  const comments = (await sql().query<Record<string, unknown>>(
    "select * from diff_comments where thread = any($1) order by at", [threads.map((t) => t.id)])).rows.map(asComment);
  return threads.map((t) => ({ ...t, comments: comments.filter((c) => c.thread === t.id) }));
}

export const threadsOn = async (change: string): Promise<Thread[]> =>
  (await sql().query<Record<string, unknown>>("select * from diff_threads where change = $1 order by created", [change])).rows.map(asThread);

type Hunk = { at: number; gone: number; came: number };
const moves = new Map<string, Promise<Hunk[] | null>>();

function movesOf(cwd: string, from: string, to: string): Promise<Hunk[] | null> {
  const key = `${from}\0${to}`, kept = moves.get(key);
  if (kept) return kept;
  if (moves.size > 1000) moves.delete(moves.keys().next().value!);
  const got = git(cwd, "diff", "--no-color", "--no-ext-diff", "-U0", from, to).then((text) => {
    if (text === null) moves.delete(key);
    return text === null ? null : [...text.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/gm)].map((m) => ({ at: Number(m[1]), gone: Number(m[2] ?? 1), came: Number(m[3] ?? 1) }));
  });
  moves.set(key, got);
  return got;
}

async function moved(cwd: string, from: string | null, to: string | null | undefined, start: number, end: number): Promise<[number, number] | null> {
  if (!from || !to) return null;
  if (from === to) return [start, end];
  let by = 0;
  for (const h of (await movesOf(cwd, from, to)) ?? [{ at: start, gone: 1, came: 0 }]) {
    if (h.gone ? h.at > end : h.at >= end) break;
    if (h.gone ? h.at + h.gone > start : h.at >= start) return null;
    by += h.came - h.gone;
  }
  return [start + by, end + by];
}

async function placed(cwd: string, t: Thread, f: FileDiff): Promise<Placed> {
  const to = (side: Side, start: number, end: number) => (side === "old" ? moved(cwd, t.old, f.old, start, end) : moved(cwd, t.blob, f.blob, start, end));
  if (t.start_side === t.side) {
    const at = await to(t.side, t.start_line, t.line);
    return at ? { id: t.id, start_line: at[0], line: at[1] } : { id: t.id, outdated: true };
  }
  const start = await to(t.start_side, t.start_line, t.start_line), end = await to(t.side, t.line, t.line);
  return start && end ? { id: t.id, start_line: start[0], line: end[0] } : { id: t.id, outdated: true };
}

export async function sit(cwd: string, threads: Thread[], files: FileDiff[], outdated: boolean): Promise<FileDiff[]> {
  const paths = new Set(files.map((f) => f.path));
  const on = async (f: FileDiff, whole: FileDiff) => {
    const here = threads.filter((t) => t.path === whole.path || (t.path === whole.was && !paths.has(t.path)) || renamed(t, whole));
    return (await Promise.all(here.map((t) => placed(cwd, t, f)))).filter((p) => outdated || !("outdated" in p));
  };
  const renamed = (t: Thread, f: FileDiff) => !paths.has(t.path) && t.blob !== null && t.blob === f.blob;
  return Promise.all(files.map(async (f) => ({ ...f, threads: await on(f, f), ...(f.since ? { since: { ...f.since, threads: await on(f.since, f) } } : {}) })));
}

const lines = (t: Thread) =>
  t.start_side === t.side && t.start_line === t.line ? `${t.line}` : t.start_side === t.side ? `${t.start_line}-${t.line}` : `${t.start_line}-${t.line} (${t.start_side} to ${t.side})`;
export const where = (t: Thread, repo?: string) => `${repo ? `${repo}/` : ""}${t.path}:${lines(t)}`;

async function reposOf(o: Owner, changes: string[]): Promise<Map<string, string>> {
  const rows = await rowsOf(o.id), many = new Set(listed(rows).map((r) => r.name)).size > 1;
  return new Map(many ? rows.filter((r) => changes.includes(r.id)).map((r) => [r.id, r.name]) : []);
}

// One thread in a message: its id, where it sits, its lines in a diff block, then the words.
const told = (t: Thread, body: string, repo?: string) => `Thread ${t.id}, ${where(t, repo)}\n${t.quote ? `\`\`\`diff\n${t.quote}\n\`\`\`\n` : ""}${body}`;

// The head line the chat knows a review by (Said.tsx draws it as one card), and the line that says how to answer.
const HOW = (session: string) => `Answer each thread on its lines: curl -s "http://127.0.0.1:${PORT}/api/sessions/${session}/comments/<thread>" --json '{"body": "..."}', with "resolve": true and "fixed_in": "<commit>" once a commit fixed it.`;

// --- the user's, from rein's page ------------------------------------------------------------------------------------

type Pick = Omit<Thread, "id" | "created" | "resolved" | "resolved_by" | "fixed_in">;

function picked(b: Record<string, unknown>): Pick {
  const side = (v: unknown): Side => {
    if (v !== "old" && v !== "new") throw new HttpError(422, "A side is old or new.");
    return v;
  };
  const n = (v: unknown) => {
    if (!Number.isInteger(v) || (v as number) < 1) throw new HttpError(422, "A line is its number in the file, from 1.");
    return v as number;
  };
  const blob = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{40,64}$/.test(v) ? v : null);
  for (const k of ["change", "path"]) if (typeof b[k] !== "string" || !b[k]) throw new HttpError(422, `Send the thread's ${k}.`);
  const pick = { change: b.change as string, path: b.path as string, blob: blob(b.blob), old: blob(b.old), start_side: side(b.start_side),
    start_line: n(b.start_line), side: side(b.side), line: n(b.line), quote: String(b.quote ?? "") };
  for (const s of [pick.start_side, pick.side]) if (!(s === "old" ? pick.old : pick.blob)) throw new HttpError(422, `Send the blob of the file's ${s} side, as the diff gives it.`);
  return pick;
}

type Sent = { message: string | null; to: string };

// A comment on picked lines: a new thread, its comment pending in the user's review, or, sent at once (Ctrl Enter), sent
// now, with the message that carries it to the session.
export async function start(session: string, b: Record<string, unknown>): Promise<{ thread: Thread; comment: Comment } & Sent> {
  const pick = picked(b), body = words(b.body), at = now(), send = b.send === true, o = await ofSession(session);
  await rowIn(o, pick.change);
  const repos = await reposOf(o, [pick.change]);
  return db.write(async (tx) => {
    const t = asThread((await tx.query<Record<string, unknown>>(
      `insert into diff_threads (id, change, path, blob, old, start_side, start_line, side, line, quote, created)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
      [newId("t"), pick.change, pick.path, pick.blob, pick.old, pick.start_side, pick.start_line, pick.side, pick.line, pick.quote, at])).rows[0]);
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'you', $3, $4, $5) returning *",
      [newId("c"), t.id, body, at, send ? at : null])).rows[0]);
    return { thread: t, comment: c, message: send ? `${told(t, body, repos.get(t.change))}\n\n${HOW(o.lead)}` : null, to: o.lead };
  });
}

// A pending comment's words changed, before its review goes.
export async function edit(id: string, body: unknown): Promise<Comment> {
  const text = words(body);
  return db.write(async (tx) => {
    const c = await commentIn(tx, id);
    if (c.sent != null) throw new HttpError(409, "That comment went to the session already: reply under it instead.");
    return asComment((await tx.query<Record<string, unknown>>("update diff_comments set body = $2 where id = $1 returning *", [id, text])).rows[0]);
  });
}

// A pending comment dropped; a thread left with none goes with it.
export async function drop(id: string): Promise<void> {
  await db.write(async (tx) => {
    const c = await commentIn(tx, id);
    if (c.sent != null) throw new HttpError(409, "That comment went to the session already.");
    await tx.query("delete from diff_comments where id = $1", [id]);
    const left = (await tx.query("select 1 from diff_comments where thread = $1", [c.thread])).rows.length;
    if (!left) await tx.query("delete from diff_threads where id = $1", [c.thread]);
  });
}

// Submit review: every pending comment of the session goes, in one message, with the user's words over them if any.
export async function submit(session: string, overall: unknown): Promise<{ message: string; review: string; sent: number; to: string }> {
  const top = String(overall ?? "").replace(/\r\n/g, "\n").trim(), at = now(), review = newId("r"), o = await ofSession(session);
  const ids = listed(await rowsOf(o.id)).map((r) => r.id), repos = await reposOf(o, ids);
  return db.write(async (tx) => {
    const pending = (await tx.query<Record<string, unknown>>(
      `select c.*, t.change, t.path, t.start_side, t.start_line, t.side, t.line, t.quote, t.created
       from diff_comments c join diff_threads t on t.id = c.thread where t.change = any($1) and c.sent is null order by t.created, c.at`, [ids])).rows;
    if (!pending.length) throw new HttpError(409, "No comment waits in your review.");
    await tx.query("update diff_comments set sent = $2, review = $3 where id = any($1)", [pending.map((p) => p.id), at, review]);
    const parts = pending.map((p) => told(asThread({ ...p, id: p.thread }), String(p.body), repos.get(String(p.change))));
    const message = [`Review of the changes, ${pending.length} comment${pending.length === 1 ? "" : "s"}`, ...(top ? [top] : []), ...parts, HOW(o.lead)].join("\n\n");
    return { message, review, sent: pending.length, to: o.lead };
  });
}

async function ownerOf(t: Thread): Promise<Owner> {
  const owner = (await sql().query<{ owner: string }>("select owner from changes where id = $1", [t.change])).rows[0]?.owner;
  if (!owner) throw new HttpError(404, `The change of ${t.id} is gone.`);
  return ofOwner(owner);
}

// The user's reply on a thread: on a sent one it goes at once, opening the thread again; on one still pending it joins
// the review.
export async function yours(id: string, body: unknown): Promise<{ comment: Comment } & Sent> {
  const text = words(body), at = now(), on = await threadIn(sql(), id), o = await ownerOf(on), repos = await reposOf(o, [on.change]);
  return db.write(async (tx) => {
    const t = await threadIn(tx, id);
    const sent = (await tx.query("select 1 from diff_comments where thread = $1 and sent is not null", [id])).rows.length > 0;
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'you', $3, $4, $5) returning *",
      [newId("c"), id, text, at, sent ? at : null])).rows[0]);
    if (sent && t.resolved != null) await tx.query("update diff_threads set resolved = null, resolved_by = null, fixed_in = null where id = $1", [id]);
    return { comment: c, message: sent ? `Reply on t${told({ ...t, quote: "" }, text, repos.get(t.change)).slice(1)}\n\n${HOW(o.lead)}` : null, to: o.lead };
  });
}

// Resolve or reopen, from rein's page. A reopen tells the session nothing: a reply does.
export async function resolve(id: string, on: boolean, by: Author = "you", fixedIn: string | null = null): Promise<Thread> {
  return db.write(async (tx) => {
    await threadIn(tx, id);
    const r = await tx.query<Record<string, unknown>>(
      "update diff_threads set resolved = $2, resolved_by = $3, fixed_in = $4 where id = $1 returning *",
      [id, on ? now() : null, on ? by : null, on ? fixedIn : null]);
    return asThread(r.rows[0]);
  });
}

// --- the session's ---------------------------------------------------------------------------------------------------

// The session's answer on a thread, which shows under the user's comment in Changes and in the chat where it made the
// call.
export async function answer(session: string, id: string, b: Record<string, unknown>): Promise<Thread & { comments: Comment[] }> {
  const resolving = b.resolve === true, fixedIn = typeof b.fixed_in === "string" && b.fixed_in ? b.fixed_in : null;
  const text = b.body == null && resolving ? null : words(b.body);
  if ((await ownerOf(await threadIn(sql(), id))).id !== (await ofSession(session)).id) throw new HttpError(404, `No thread ${id} on ${session}.`);
  return db.write(async (tx) => {
    const at = now();
    if (text) await tx.query("insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'claude', $3, $4, $4)", [newId("c"), id, text, at]);
    if (resolving) await tx.query("update diff_threads set resolved = $2, resolved_by = 'claude', fixed_in = $3 where id = $1", [id, at, fixedIn]);
    const t = await threadIn(tx, id);
    const comments = (await tx.query<Record<string, unknown>>("select * from diff_comments where thread = $1 order by at", [id])).rows.map(asComment);
    return { ...t, comments };
  });
}
