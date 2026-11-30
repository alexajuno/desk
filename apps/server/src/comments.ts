// Comments on a session's diff lines that stay on their lines, as GitHub's review threads (desk issue "Comments stay on
// their diff lines, as GitHub's threads", the user, 28 Oct: "we need to clone github's comment system").
//
// A thread is the lines it sits on: the commit, the file, and its first and last line by side and number. A commit never
// changes, so a thread never drifts or goes outdated as GitHub's can: it stays on its lines in its commit's card for
// good, and a fix comes as a later commit with its own card (step 1, 16 Nov). One on lines not committed holds the
// file's blob in the commit's place, so it shows while the file stays as it was. Its comments are the user's and the
// session's words on it. Both belong to the session, whether or not it has an issue.
//
// The user's comment waits on its lines, pending, until Submit review sends every pending one of the session as one
// message to it (step 2); Ctrl Enter sends one at once. The message names each thread by its id, and the
// session answers on it (POST /api/sessions/<session>/comments/<thread>), which puts its words under the user's in Changes,
// and the chat draws the same answer where it sees that call: "for now, i want it to be in both" (the user, 16 Nov,
// step 3). The session resolves a thread when a later step fixed it; the user resolves or reopens any, and a reply of
// theirs on a sent thread goes at once, opening it again (step 4).
import { randomUUID } from "node:crypto";
import * as db from "./db.ts";
import { sql, type Db } from "./db.ts";
import { PORT } from "./config.ts";
import { HttpError } from "./httperror.ts";
import * as transcript from "./transcript.ts";

export type Side = "old" | "new";
export type Author = "you" | "claude";

export interface Thread {
  id: string;
  session: string;
  place: string;
  commit: string;
  path: string;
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

async function threadIn(q: Db, id: string, session?: string): Promise<Thread> {
  const r = (await q.query<Record<string, unknown>>("select * from diff_threads where id = $1", [id])).rows[0];
  if (!r || (session && r.session !== session)) throw new HttpError(404, `No thread ${id}${session ? ` on ${session}` : ""}: the review's message names each thread by its id, as t-1a2b3c.`);
  return asThread(r);
}

async function commentIn(q: Db, id: string): Promise<Comment> {
  const r = (await q.query<Record<string, unknown>>("select * from diff_comments where id = $1", [id])).rows[0];
  if (!r) throw new HttpError(404, `No comment ${id}.`);
  return asComment(r);
}

// Each thread of the session, oldest first, with its comments, oldest first.
export async function list(session: string): Promise<(Thread & { comments: Comment[] })[]> {
  const threads = (await sql().query<Record<string, unknown>>("select * from diff_threads where session = $1 order by created", [session])).rows.map(asThread);
  const comments = (await sql().query<Record<string, unknown>>(
    "select c.* from diff_comments c join diff_threads t on t.id = c.thread where t.session = $1 order by c.at", [session])).rows.map(asComment);
  return threads.map((t) => ({ ...t, comments: comments.filter((c) => c.thread === t.id) }));
}

// --- the messages the session reads ----------------------------------------------------------------------------------

// Where a thread sits, as the steps rule tells a session to read a quote (prompts.ts): "Step 2.1, apps/x.ts:483-484".
const lines = (t: Thread) =>
  t.start_side === t.side && t.start_line === t.line ? `${t.line}` : t.start_side === t.side ? `${t.start_line}-${t.line}` : `${t.start_line}-${t.line} (${t.start_side} to ${t.side})`;
export const where = (t: Thread) => `${t.place ? `Step ${t.place}, ` : ""}${t.path}:${lines(t)}`;

// One thread in a message: its id, where it sits, its lines in a diff block, then the words.
const told = (t: Thread, body: string) => `Thread ${t.id}, ${where(t)}\n${t.quote ? `\`\`\`diff\n${t.quote}\n\`\`\`\n` : ""}${body}`;

// The head line the chat knows a review by (Said.tsx draws it as one card), and the line that says how to answer.
export const REVIEW_HEAD = /^Review of (step [\d.]+|the changes), (\d+) comments?$/;
const HOW = (session: string) => `Answer each thread on its lines: curl -s "http://127.0.0.1:${PORT}/api/sessions/${session}/comments/<thread>" --json '{"body": "..."}', with "resolve": true and "fixed_in": "<step>" once a step fixed it.`;

// --- the user's, from desk's page ------------------------------------------------------------------------------------

export interface Pick {
  place: string;
  commit: string;
  path: string;
  start_side: Side;
  start_line: number;
  side: Side;
  line: number;
  quote: string;
}

function picked(b: Record<string, unknown>): Pick {
  const side = (v: unknown): Side => {
    if (v !== "old" && v !== "new") throw new HttpError(422, "A side is old or new.");
    return v;
  };
  const n = (v: unknown) => {
    if (!Number.isInteger(v) || (v as number) < 1) throw new HttpError(422, "A line is its number in the file, from 1.");
    return v as number;
  };
  for (const k of ["commit", "path"]) if (typeof b[k] !== "string" || !b[k]) throw new HttpError(422, `Send the thread's ${k}.`);
  return { place: String(b.place ?? ""), commit: b.commit as string, path: b.path as string, start_side: side(b.start_side),
    start_line: n(b.start_line), side: side(b.side), line: n(b.line), quote: String(b.quote ?? "") };
}

// A comment on picked lines: a new thread, its comment pending in the user's review, or, sent at once (Ctrl Enter), sent
// now, with the message that carries it to the session.
export async function start(session: string, b: Record<string, unknown>): Promise<{ thread: Thread; comment: Comment; message: string | null }> {
  const pick = picked(b), body = words(b.body), at = now(), send = b.send === true;
  if (!transcript.pathOf(session)) throw new HttpError(404, `No session ${session}.`);
  return db.write(async (tx) => {
    const t = asThread((await tx.query<Record<string, unknown>>(
      `insert into diff_threads (id, session, place, "commit", path, start_side, start_line, side, line, quote, created)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
      [newId("t"), session, pick.place, pick.commit, pick.path, pick.start_side, pick.start_line, pick.side, pick.line, pick.quote, at])).rows[0]);
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'you', $3, $4, $5) returning *",
      [newId("c"), t.id, body, at, send ? at : null])).rows[0]);
    return { thread: t, comment: c, message: send ? `${told(t, body)}\n\n${HOW(session)}` : null };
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
export async function submit(session: string, overall: unknown): Promise<{ message: string; review: string; sent: number }> {
  const top = String(overall ?? "").replace(/\r\n/g, "\n").trim(), at = now(), review = newId("r");
  return db.write(async (tx) => {
    const pending = (await tx.query<Record<string, unknown>>(
      `select c.*, t.place, t."commit", t.path, t.start_side, t.start_line, t.side, t.line, t.quote, t.created, t.session
       from diff_comments c join diff_threads t on t.id = c.thread where t.session = $1 and c.sent is null order by t.created, c.at`, [session])).rows;
    if (!pending.length) throw new HttpError(409, "No comment waits in your review.");
    await tx.query("update diff_comments set sent = $2, review = $3 where id = any($1)", [pending.map((p) => p.id), at, review]);
    const places = new Set(pending.map((p) => String(p.place)));
    const of = places.size === 1 && [...places][0] ? `step ${[...places][0]}` : "the changes";
    const parts = pending.map((p) => told(asThread({ ...p, id: p.thread }), String(p.body)));
    const message = [`Review of ${of}, ${pending.length} comment${pending.length === 1 ? "" : "s"}`, ...(top ? [top] : []), ...parts, HOW(session)].join("\n\n");
    return { message, review, sent: pending.length };
  });
}

// The user's reply on a thread: on a sent one it goes at once, opening the thread again; on one still pending it joins
// the review.
export async function yours(id: string, body: unknown): Promise<{ comment: Comment; message: string | null }> {
  const text = words(body), at = now();
  return db.write(async (tx) => {
    const t = await threadIn(tx, id);
    const sent = (await tx.query("select 1 from diff_comments where thread = $1 and sent is not null", [id])).rows.length > 0;
    const c = asComment((await tx.query<Record<string, unknown>>(
      "insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'you', $3, $4, $5) returning *",
      [newId("c"), id, text, at, sent ? at : null])).rows[0]);
    if (sent && t.resolved != null) await tx.query("update diff_threads set resolved = null, resolved_by = null, fixed_in = null where id = $1", [id]);
    return { comment: c, message: sent ? `Reply on t${told({ ...t, quote: "" }, text).slice(1)}\n\n${HOW(t.session)}` : null };
  });
}

// Resolve or reopen, from desk's page. A reopen tells the session nothing: a reply does.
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
// call; with resolve, the thread folds, naming the step that fixed it.
export async function answer(session: string, id: string, b: Record<string, unknown>): Promise<Thread & { comments: Comment[] }> {
  const resolving = b.resolve === true, fixedIn = typeof b.fixed_in === "string" && b.fixed_in ? b.fixed_in : null;
  const text = b.body == null && resolving ? null : words(b.body);
  return db.write(async (tx) => {
    await threadIn(tx, id, session);
    const at = now();
    if (text) await tx.query("insert into diff_comments (id, thread, author, body, at, sent) values ($1, $2, 'claude', $3, $4, $4)", [newId("c"), id, text, at]);
    if (resolving) await tx.query("update diff_threads set resolved = $2, resolved_by = 'claude', fixed_in = $3 where id = $1", [id, at, fixedIn]);
    const t = await threadIn(tx, id);
    const comments = (await tx.query<Record<string, unknown>>("select * from diff_comments where thread = $1 order by at", [id])).rows.map(asComment);
    return { ...t, comments };
  });
}
