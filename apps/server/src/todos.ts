import type { FastifyInstance } from "fastify";
import * as db from "./db.ts";
import { sql } from "./db.ts";
import { HttpError } from "./httperror.ts";
import type { Want } from "./inbox.ts";
import { shortDate } from "./when.ts";

export interface Todo {
  id: number;
  title: string;
  why: string | null;
  due: string | null;
  place: string | null;
  came: number | null;
  made: number;
  done: number | null;
  by: string | null;
}

const PLACES = ["home"];
const DUE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
const COLUMNS = "id, title, why, due, place, came, made, done, by";
const DUE_HOUR = 9;

function dueAt(due: string): Date | null {
  const m = DUE.exec(due);
  if (!m) return null;
  const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? DUE_HOUR), +(m[5] ?? 0)];
  const at = new Date(y, mo - 1, d, h, mi);
  return at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d && h < 24 && mi < 60 ? at : null;
}

export function moment(t: Pick<Todo, "due" | "place" | "came">): number | null {
  if (t.due) return (dueAt(t.due)?.getTime() ?? NaN) / 1000 || null;
  return t.place ? t.came : null;
}

const open = async () => (await sql().query<Todo>(`select ${COLUMNS} from todos where done is null`)).rows;

function dueWords(due: string | null, now: number): string {
  const today = new Date(now * 1000), day = due ? new Date(`${due.slice(0, 10)}T00:00`) : today;
  if (day.toDateString() !== today.toDateString()) return `Due ${shortDate(`${due!.slice(0, 10)}T00:00`)}`;
  return due && !due.includes("T") ? "Due today" : "Due now";
}

export async function wants(now = Date.now() / 1000): Promise<Want[]> {
  const found: Want[] = [];
  for (const t of await open()) {
    const at = moment(t);
    if (at === null || at > now) continue;
    found.push({ id: `todo:${t.id}`, slug: `todo:${t.id}`, issue: false, session: null, title: t.title, agent: null, why: "todo",
      says: t.why ?? dueWords(t.due, now), kind: "needs", waits: true, at, looked: 0, seed: null,
      source: null, who: null });
  }
  return found;
}

export async function nextAt(now = Date.now() / 1000): Promise<number | null> {
  const later = (await open()).map(moment).filter((at): at is number => at !== null && at > now);
  return later.length ? Math.min(...later) * 1000 + 1 : null;
}

const text = (body: Record<string, unknown>, name: string, required: boolean): string | null | undefined => {
  if (!(name in body)) return undefined;
  const v = body[name];
  if (v === null && !required) return null;
  if (typeof v !== "string") throw new HttpError(422, `${name} must be a string${required ? "" : " or null"}`);
  const t = v.trim();
  if (required && !t) throw new HttpError(422, `${name} is required: say what to do`);
  return t || null;
};

function fields(raw: unknown, creating: boolean) {
  if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) throw new HttpError(422, "Send the fields as a JSON object.");
  const body = (raw ?? {}) as Record<string, unknown>;
  const set: Partial<Pick<Todo, "title" | "why" | "due" | "place" | "came">> = {};
  const title = text(body, "title", true);
  if (creating && title === undefined) throw new HttpError(422, "title is required: say what to do");
  if (title) set.title = title;
  const why = text(body, "why", false);
  if (why !== undefined) set.why = why;
  const due = text(body, "due", false);
  if (due && !dueAt(due)) throw new HttpError(422, `due is a day or a day and time in local time, 2026-12-18 or 2026-12-18T20:00; "${due}" is neither`);
  const place = text(body, "place", false);
  if (place && !PLACES.includes(place)) throw new HttpError(422, `place is one of: ${PLACES.join(", ")}; "${place}" is none`);
  if (due && place) throw new HttpError(422, "A todo has a due or a place, not both: send one of them");
  if (due !== undefined) set.due = due;
  if (place !== undefined) set.place = place;
  if (due) Object.assign(set, { place: null, came: null });
  if (place) Object.assign(set, { due: null, came: null });
  if (place === null && !due) set.came = null;
  const done = body.done;
  if (done !== undefined && typeof done !== "boolean") throw new HttpError(422, "done must be true or false");
  return { set, done, from: text(body, "from", false) };
}

const idOf = (raw: string) => {
  if (!/^\d+$/.test(raw)) throw new HttpError(404, `No todo ${raw}. List them with GET /api/todos.`);
  return +raw;
};

async function load(id: number) {
  const t = (await sql().query<Todo>(`select ${COLUMNS} from todos where id = $1`, [id])).rows[0];
  if (!t) throw new HttpError(404, `No todo ${id}. List them with GET /api/todos.`);
  return t;
}

const byMoment = (a: Todo, b: Todo) => (moment(a) ?? Infinity) - (moment(b) ?? Infinity) || a.id - b.id;

export function routes(app: FastifyInstance) {
  app.get("/api/todos", async (req) => {
    const { state = "open" } = req.query as Record<string, string>;
    if (!["open", "done", "all"].includes(state)) throw new HttpError(422, "state is open, done or all");
    const all = (await sql().query<Todo>(`select ${COLUMNS} from todos`)).rows;
    const open = all.filter((t) => t.done === null).sort(byMoment), done = all.filter((t) => t.done !== null).sort((a, b) => b.done! - a.done!);
    return state === "open" ? open : state === "done" ? done : [...open, ...done];
  });

  app.post("/api/todos", async (req, reply) => {
    const { set, from } = fields(req.body, true);
    const made = await db.write(async (tx) => (await tx.query<Todo>(`insert into todos (title, why, due, place, made, by) values ($1, $2, $3, $4, $5, $6)
      returning ${COLUMNS}`, [set.title, set.why ?? null, set.due ?? null, set.place ?? null, Date.now() / 1000, from ?? null])).rows[0]);
    return reply.code(201).send(made);
  });

  app.patch("/api/todos/:id", async (req) => {
    const id = idOf((req.params as { id: string }).id);
    const had = await load(id), { set, done } = fields(req.body, false);
    const next = { ...had, ...set, done: done === undefined ? had.done : done ? had.done ?? Date.now() / 1000 : null };
    return db.write(async (tx) => (await tx.query<Todo>(`update todos set title = $2, why = $3, due = $4, place = $5, came = $6, done = $7 where id = $1
      returning ${COLUMNS}`, [id, next.title, next.why, next.due, next.place, next.came, next.done])).rows[0]);
  });

  app.delete("/api/todos/:id", async (req) => {
    const id = idOf((req.params as { id: string }).id);
    await load(id);
    await db.write((tx) => tx.query("delete from todos where id = $1", [id]));
    return { deleted: id };
  });

  app.post("/api/arrived", async (req) => {
    const { place } = (req.body ?? {}) as { place?: unknown };
    if (typeof place !== "string" || !PLACES.includes(place)) throw new HttpError(422, `place is required, one of: ${PLACES.join(", ")}`);
    const moved = await db.write((tx) => tx.query<{ id: number }>(`update todos set came = $1 where place = $2 and came is null and done is null
      returning id`, [Date.now() / 1000, place]));
    return { ids: moved.rows.map((r) => r.id).sort((a, b) => a - b) };
  });
}
