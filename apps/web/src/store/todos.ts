import { makeAutoObservable, observable } from "mobx";
import { dayText } from "../lib/periods";
import type { InboxRow } from "./issues";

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

const nowSeconds = () => Date.now() / 1000;

function seed(): Todo[] {
  const now = nowSeconds(), today = dayText(new Date());
  const base = { why: null, due: null, place: null, came: null, done: null, by: null };
  return [
    { ...base, id: 1, title: "Open the TPBank account", why: "It needs your CCCD", place: "home", came: now - 1500, made: now - 172800, by: "keeper" },
    { ...base, id: 2, title: "Turn on notifications for desk on the phone", why: "Reminders cannot reach your phone until you do", due: `${today}T20:00`, made: now - 7200 },
    { ...base, id: 3, title: "Hand the adidas return to the courier", due: "2026-12-21", made: now - 86400 },
    { ...base, id: 4, title: "Read both bank balances for the monthly check-in", due: "2026-12-31T18:00", made: now - 259200, by: "keeper" },
    { ...base, id: 5, title: "Move 3M to savings", why: "Payday", due: "2027-01-01T11:00", made: now - 259200, by: "keeper" },
    { ...base, id: 6, title: "Find a quieter keyboard for the office", made: now - 432000 },
    { ...base, id: 7, title: "Cancel the Supersports order", made: now - 345600, done: now - 86400 },
  ];
}

export function momentOf(t: Pick<Todo, "due" | "place" | "came">): number | null {
  if (t.place) return t.came;
  if (!t.due) return null;
  return new Date(t.due.includes("T") ? t.due : `${t.due}T09:00`).getTime() / 1000;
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
  const day = t.due.slice(0, 10), today = dayText(new Date());
  if (day < today) return "overdue";
  if (day > today) return "upcoming";
  return momentOf(t)! <= nowSeconds() ? "now" : "today";
}

const byMoment = (a: Todo, b: Todo) => (momentOf(a) ?? Infinity) - (momentOf(b) ?? Infinity) || a.id - b.id;

class Todos {
  items: Todo[] = seed();
  seen = observable.set<number>();
  next = 8;

  constructor() {
    makeAutoObservable(this);
  }

  byId(id: number) {
    return this.items.find((t) => t.id === id);
  }

  open() {
    return this.items.filter((t) => t.done === null).sort(byMoment);
  }

  doneList() {
    return this.items.filter((t) => t.done !== null).sort((a, b) => b.done! - a.done!);
  }

  groups() {
    const open = this.open();
    return GROUPS.map((g) => ({ ...g, todos: open.filter((t) => groupOf(t) === g.key) })).filter((g) => g.todos.length);
  }

  inbox(): InboxRow[] {
    const now = nowSeconds();
    return this.open().flatMap((t) => {
      const at = momentOf(t);
      if (at === null || at > now) return [];
      const says = t.why ?? (t.due && !t.due.includes("T") ? "Due today" : "Due now");
      return [{
        id: `todo:${t.id}`, slug: `todo:${t.id}`, issue: false, session: null, title: t.title, agent: null, why: "todo", says,
        kind: "needs" as const, waits: true, at, read: this.seen.has(t.id) ? now : null,
      }];
    });
  }

  unread() {
    return this.inbox().filter((r) => r.read === null).length;
  }

  read(id: number) {
    this.seen.add(id);
  }

  add(input: { title: string; why?: string | null; due?: string | null; place?: string | null; by?: string | null }) {
    const t: Todo = { id: this.next++, title: input.title, why: input.why ?? null, due: input.place ? null : input.due ?? null,
      place: input.place ?? null, came: null, made: nowSeconds(), done: null, by: input.by ?? null };
    this.items.push(t);
    return t.id;
  }

  patch(id: number, fields: TodoPatch) {
    const t = this.byId(id);
    if (!t) return;
    const { done, ...rest } = fields;
    Object.assign(t, rest);
    if ("due" in fields && fields.due) { t.place = null; t.came = null; }
    if ("place" in fields && fields.place) { t.due = null; t.came = null; }
    if (done !== undefined) t.done = done ? nowSeconds() : null;
  }

  setDone(id: number, done: boolean) {
    this.patch(id, { done });
  }

  remove(id: number) {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const todos = new Todos();
