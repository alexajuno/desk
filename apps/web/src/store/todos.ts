import { makeAutoObservable, observable } from "mobx";
import { reason } from "../api/http";
import { toast } from "../ui/toast";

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

export type TodoPatch = Partial<Pick<Todo, "title" | "why" | "due" | "place">> & { done?: boolean };
export type TodoInput = { title: string; why?: string | null; due?: string | null; place?: string | null; from?: string | null };

const nowSeconds = () => Date.now() / 1000;
const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function momentOf(t: Pick<Todo, "due" | "place" | "came">): number | null {
  if (t.due) return new Date(t.due.includes("T") ? t.due : `${t.due}T09:00`).getTime() / 1000;
  return t.place ? t.came : null;
}

export type Group = "now" | "overdue" | "today" | "upcoming" | "home" | "none";
export const GROUPS: { key: Group; label: string }[] = [
  { key: "now", label: "Now" },
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "home", label: "When I get home" },
  { key: "none", label: "No date" },
];

export function groupOf(t: Todo): Group {
  if (t.place) return t.came !== null ? "now" : "home";
  if (!t.due) return "none";
  const day = t.due.slice(0, 10), today = dayOf(new Date());
  if (day < today) return "overdue";
  if (day > today) return "upcoming";
  return momentOf(t)! <= nowSeconds() ? "now" : "today";
}

const byMoment = (a: Todo, b: Todo) => (momentOf(a) ?? Infinity) - (momentOf(b) ?? Infinity) || a.id - b.id;
const SETTLE = 450;

class Todos {
  rows = observable.map<number, Todo>();
  settling = observable.set<number>();
  renaming: number | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  replace(rows: Todo[]) {
    this.rows.replace(rows.map((t) => [t.id, t]));
  }

  change(key: string, row: Record<string, unknown> | null) {
    if (row) this.rows.set(Number(key), row as unknown as Todo);
    else this.rows.delete(Number(key));
  }

  byId(id: number) {
    return this.rows.get(id);
  }

  open() {
    return [...this.rows.values()].filter((t) => t.done === null).sort(byMoment);
  }

  doneList() {
    return [...this.rows.values()].filter((t) => t.done !== null).sort((a, b) => b.done! - a.done!);
  }

  groups() {
    const open = this.open();
    return GROUPS.map((g) => ({ ...g, todos: open.filter((t) => groupOf(t) === g.key) })).filter((g) => g.todos.length);
  }

  find(words: string[]) {
    return this.open().filter((t) => words.every((w) => t.title.toLowerCase().includes(w)));
  }

  startRename(id: number | null) {
    this.renaming = id;
  }

  async add(input: TodoInput): Promise<number | null> {
    const res = await fetch("/api/todos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    if (!res.ok) { toast(await reason(res)); return null; }
    const t = (await res.json()) as Todo;
    this.rows.set(t.id, t);
    return t.id;
  }

  async patch(id: number, fields: TodoPatch): Promise<boolean> {
    const t = this.rows.get(id);
    if (!t) return false;
    const was = { ...t };
    const { done, ...rest } = fields;
    Object.assign(t, rest);
    if (fields.due) Object.assign(t, { place: null, came: null });
    if (fields.place) Object.assign(t, { due: null, came: null });
    if (fields.place === null && !fields.due) t.came = null;
    if (done !== undefined) t.done = done ? nowSeconds() : null;
    const res = await fetch(`/api/todos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
    if (res.ok) return true;
    this.rows.set(id, was);
    toast(await reason(res));
    return false;
  }

  async remove(id: number): Promise<boolean> {
    const t = this.rows.get(id);
    if (!t) return false;
    this.rows.delete(id);
    const res = await fetch(`/api/todos/${id}`, { method: "DELETE" });
    if (res.ok) return true;
    this.rows.set(id, t);
    toast(await reason(res));
    return false;
  }

  async erase(t: Todo) {
    if (!(await this.remove(t.id))) return;
    toast("Todo deleted", {
      label: "Undo",
      run: () => void this.add({ title: t.title, why: t.why, due: t.due, place: t.place, from: t.by }).then((id) => { if (id !== null && t.done !== null) void this.patch(id, { done: true }); }),
    });
  }

  finish(t: Todo) {
    void this.patch(t.id, { done: true });
    toast("Todo done", { label: "Undo", run: () => void this.patch(t.id, { done: false }) });
  }

  tick(t: Todo) {
    if (t.done !== null) { void this.patch(t.id, { done: false }); return; }
    if (this.settling.has(t.id)) return;
    this.settling.add(t.id);
    setTimeout(() => {
      this.settling.delete(t.id);
      this.finish(t);
    }, SETTLE);
  }

  moveBack(t: Todo, said: string) {
    const now = new Date(), reached = `${dayOf(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const was = !t.place ? { due: t.due } : t.came === null ? { place: t.place } : { due: reached };
    toast(said, { label: "Undo", run: () => void this.patch(t.id, was) });
  }
}

export const todos = new Todos();
