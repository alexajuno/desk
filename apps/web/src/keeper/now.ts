import { makeAutoObservable, observableRef, runInAction } from "mobx";
import { API } from "./store";

export type Use = "sleep" | "labour" | "investment" | "leisure" | "other";
export type Device = "laptop" | "phone";
export interface Block { kind: Use; from: number; to: number; name: string; more: string; cost?: number }
export interface App { name: string; kind: Use; device: Device; minutes: number }
export interface Night { from: number; to: number }
export interface Day { day: string; laptop: Block[]; phone: Block[]; sleep: Night[]; told?: Block[]; total: Record<Use, number>; apps: App[] }
export interface Now { now: number; days: Day[]; budget: Partial<Record<Use, number>>; wage: number }
export interface Shown { total: Record<Use, number>; apps: App[]; days: number }

export const USES: Use[] = ["labour", "investment", "leisure", "sleep", "other"];
export const NAMES: Record<Use, string> = { labour: "Labour", investment: "Investment", leisure: "Leisure", sleep: "Sleep", other: "Other" };
const WEEKDAYS = 5;

class NowStore {
  data: Now | null = null;
  span: "day" | "week" = "day";
  picked: number | null = null;

  constructor() { makeAutoObservable(this, { data: observableRef }); }

  get last() { return (this.data?.days.length ?? 1) - 1; }
  get index() { return this.picked ?? this.last; }
  get day() { return this.data?.days[this.index] ?? null; }
  get isToday() { return this.index === this.last; }

  get shown(): Shown | null {
    if (!this.data || !this.day) return null;
    if (this.span === "day") return { total: this.day.total, apps: this.day.apps, days: 1 };
    const total = { sleep: 0, labour: 0, investment: 0, leisure: 0, other: 0 }, apps = new Map<string, App>();
    for (const d of this.data.days) {
      for (const use of USES) total[use] += d.total[use];
      for (const a of d.apps) {
        const key = `${a.name} ${a.kind} ${a.device}`;
        apps.set(key, { ...a, minutes: a.minutes + (apps.get(key)?.minutes ?? 0) });
      }
    }
    return { total, apps: [...apps.values()].sort((a, b) => b.minutes - a.minutes), days: this.data.days.length };
  }

  budget(use: Use): number | null {
    const hours = this.data?.budget[use];
    if (!hours || !this.day) return null;
    if (this.span === "week") return hours * 60;
    if (use !== "labour") return (hours * 60) / 7;
    const weekend = [0, 6].includes(new Date(`${this.day.day}T00:00`).getDay());
    return weekend ? null : (hours * 60) / WEEKDAYS;
  }

  async load() {
    const res = await fetch(`${API}/now${location.search}`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as Now | null) : null;
    if (data) runInAction(() => { this.data = data; });
  }

  look(span: "day" | "week") { this.span = span; }
  pick(index: number) { this.picked = Math.max(0, Math.min(this.last, index)); this.span = "day"; }
}

export const now = new NowStore();
