import { makeAutoObservable, observableRef, runInAction } from "mobx";

export type Kind = "sleep" | "work" | "own" | "phone";
export interface Block { kind: Kind; from: number; to: number }
export interface Day { day: string; blocks: Block[]; bed: number | null; slept: number | null }
export interface Decision { id: string; at: string; title: string; why: string; accept: string; refuse: string; done: string; after: string }
export interface Now { decision: Decision | null; next: string; line: number; week: Day[]; total: Record<Kind, number>; goal: Partial<Record<Kind, number>>; wage: number }

class NowStore {
  data: Now | null = null;
  said: "accept" | "refuse" | null = null;

  constructor() { makeAutoObservable(this, { data: observableRef }); }

  get waiting() { return this.said ? null : this.data?.decision ?? null; }

  async load() {
    const res = await fetch(`/api/pages/life/now${location.search.includes("quiet") ? "?quiet" : ""}`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as Now | null) : null;
    if (data) runInAction(() => { this.data = data; });
  }

  answer(said: "accept" | "refuse" | null) { this.said = said; }
}

export const now = new NowStore();
