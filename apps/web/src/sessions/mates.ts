import { action, computed, makeObservable, observable, observableRef, reaction, runInAction } from "mobx";
import { useEffect } from "react";
import { reason } from "../api/http";
import type { PlanStep } from "../issues/Progress";
import { issues } from "../store/issues";
import { toast } from "../ui/toast";
import type { LiveSession } from "./live";

export interface Mate {
  name: string;
  chat: string;
  session: string;
  working: boolean;
  step: string | null;
  steps: number;
  since: number;
}

export interface MateTask {
  id: string | number;
  subject: string;
  activeForm?: string;
  status: string;
  owner: string | null;
  blockedBy: (string | number)[];
}

export type MateRow = { kind: "mate"; mate: Mate } | { kind: "fold"; count: number };

const IDLE_HIDE = 30_000;
const IDLE_SHOWN = 3;
const POLL = 3000;
const FOLD = "fold";

export const rowKey = (r: MateRow) => (r.kind === "mate" ? r.mate.name : FOLD);

async function read<T>(url: string): Promise<T[]> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T[]) : [];
  } catch {
    return [];
  }
}

export async function stopMate(lead: string, name: string): Promise<boolean> {
  const res = await fetch(`/api/sessions/${lead}/teammates/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (!res.ok) {
    toast(await reason(res));
    return false;
  }
  toast(`Stopped ${name}`);
  return true;
}

export class Teammates {
  list: Mate[] = [];
  tasks: MateTask[] = [];
  selected: string | null = null;
  idleOpen = false;
  folded = false;
  tasksShown: boolean | null = null;
  now = Date.now();
  private users = 0;
  private asked = 0;
  private poll: number | null = null;
  private hider: number | null = null;
  private watch: (() => void) | null = null;

  constructor(readonly lead: string) {
    makeObservable<Teammates, "set">(this, {
      list: observableRef, tasks: observableRef, selected: observable, idleOpen: observable, folded: observable, tasksShown: observable, now: observable,
      rows: computed, hidden: computed, steps: computed, tasksOn: computed, working: computed, set: action, choose: action, toggleTasks: action, toggleFold: action, expand: action, key: action,
    });
  }

  get working(): number {
    return this.list.filter((m) => m.working).length;
  }

  get hidden(): boolean {
    return this.list.length > 0 && this.working === 0 && this.now >= Math.max(...this.list.map((m) => m.since)) + IDLE_HIDE;
  }

  get rows(): MateRow[] {
    if (!this.list.length) return [];
    const idle = this.list.filter((m) => !m.working);
    if (this.hidden && !this.idleOpen && (this.selected === null || this.selected === FOLD)) return [{ kind: "fold", count: idle.length }];
    const kept = new Set((this.idleOpen ? idle : idle.slice(0, IDLE_SHOWN)).map((m) => m.name));
    const rows: MateRow[] = this.list.filter((m) => m.working || kept.has(m.name)).map((mate) => ({ kind: "mate", mate }));
    const folded = idle.length - kept.size;
    if (folded > 0) rows.push({ kind: "fold", count: folded });
    return rows;
  }

  get tasksOn(): boolean {
    return this.tasksShown ?? this.steps.some((s) => s.state !== "done");
  }

  get steps(): PlanStep[] {
    const owners = new Map(this.tasks.map((t) => [String(t.id), t.owner]));
    return this.tasks.map((t) => ({
      title: t.subject,
      state: t.status === "completed" ? "done" : t.status === "in_progress" ? "running" : "todo",
      owner: t.owner,
      blockedBy: [...new Set(t.blockedBy.map((id) => owners.get(String(id)) || `#${id}`))],
    }));
  }

  owns(name: string): "done" | "open" | null {
    const own = this.tasks.filter((t) => t.owner === name);
    if (!own.length) return null;
    return own.every((t) => t.status === "completed") ? "done" : "open";
  }

  async refresh() {
    const n = ++this.asked;
    const [list, tasks] = await Promise.all([
      read<Mate>(`/api/live/${this.lead}/teammates`),
      read<MateTask>(`/api/live/${this.lead}/tasks`),
    ]);
    if (n === this.asked) this.set(list, tasks);
  }

  private set(list: Mate[], tasks: MateTask[]) {
    this.list = list;
    this.tasks = tasks;
    this.now = Date.now();
    if (this.selected && !this.rows.some((r) => rowKey(r) === this.selected)) this.selected = null;
    if (this.hider) clearTimeout(this.hider);
    this.hider = null;
    if (list.length && !list.some((m) => m.working)) {
      const wait = Math.max(...list.map((m) => m.since)) + IDLE_HIDE - Date.now();
      if (wait > 0) this.hider = window.setTimeout(() => runInAction(() => (this.now = Date.now())), wait + 50);
    }
  }

  use(slug: string): () => void {
    this.users++;
    void this.refresh();
    if (this.users === 1) {
      this.watch = reaction(
        () => [...issues.chats.values()].filter((c) => c.issue === slug && c.lead).map((c) => `${c.id}:${c.updated}:${c.deleted}`).join(),
        () => void this.refresh(),
      );
      this.poll = window.setInterval(() => { if (this.working) void this.refresh(); }, POLL);
    }
    return () => {
      if (--this.users > 0) return;
      this.watch?.();
      this.watch = null;
      if (this.poll) clearInterval(this.poll);
      this.poll = null;
      if (this.hider) clearTimeout(this.hider);
      this.hider = null;
    };
  }

  choose(key: string | null) {
    this.selected = key;
  }

  expand() {
    this.idleOpen = true;
  }

  toggleFold() {
    this.folded = !this.folded;
    this.selected = null;
  }

  toggleTasks() {
    this.tasksShown = !this.tasksOn;
  }

  async stop(name: string) {
    if (!(await stopMate(this.lead, name))) return;
    this.choose(null);
    void this.refresh();
  }

  key(e: KeyboardEvent, empty: boolean, open: (m: Mate) => void): boolean {
    if (!this.list.length || this.folded) return false;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const rows = this.rows, keys = rows.map(rowKey), at = this.selected ? keys.indexOf(this.selected) : -1;
    if (this.selected === null) {
      if (!(plain && empty && e.key === "ArrowDown" && rows.length)) return false;
      this.choose(keys[0]);
      return true;
    }
    if (e.key === "ArrowDown") this.choose(keys[Math.min(keys.length - 1, at + 1)]);
    else if (e.key === "ArrowUp") this.choose(at <= 0 ? null : keys[at - 1]);
    else if (e.key === "Escape") {
      this.choose(null);
      this.idleOpen = false;
    } else if (e.key === "Enter") {
      const row = rows[at];
      if (row?.kind === "mate") open(row.mate);
      else if (row) {
        const idle = this.list.filter((m) => !m.working);
        const first = this.hidden ? 0 : IDLE_SHOWN;
        this.expand();
        this.choose(idle[first]?.name ?? null);
      }
    } else if (plain && e.key === "x") {
      const row = rows[at];
      if (row?.kind === "mate") void this.stop(row.mate.name);
    } else {
      if (plain && e.key.length === 1) this.choose(null);
      return false;
    }
    return true;
  }
}

const held = new Map<string, Teammates>();

export function matesOf(lead: string): Teammates {
  let t = held.get(lead);
  if (!t) held.set(lead, (t = new Teammates(lead)));
  return t;
}

export function useTeammates(s: LiveSession): Teammates | null {
  const slug = s.meta?.issue?.slug ?? null;
  const mates = slug && !s.meta?.lead ? matesOf(s.id) : null;
  useEffect(() => (mates && slug ? mates.use(slug) : undefined), [mates, slug]);
  return mates;
}
