import { makeAutoObservable, observableRef, runInAction } from "mobx";
import { API } from "./store";

export type Line = "food" | "shopping" | "going_out";
export interface Payment { at: string; name: string; what: string; line: Line | null; amount: number }
export interface Cash {
  month: string; days: number; spent: number[]; budget: Record<Line, number>; rows: Payment[]; lines: Record<Line, number>; unnamed: number;
  week: { left: number | null; allowance: number; until: string | null; food: number; free: number | null };
  salary: { whole: number; parts: { name: "room" | "savings" | "everyday" | "subscriptions" | "tax"; amount: number }[] };
  accounts: { name: string; amount: number; at: string }[]; wage: number;
}

export const LINES: Line[] = ["food", "shopping", "going_out"];

class CashStore {
  data: Cash | null = null;
  constructor() { makeAutoObservable(this, { data: observableRef }); }

  async load() {
    const res = await fetch(`${API}/money${location.search}`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as Cash | null) : null;
    if (data) runInAction(() => { this.data = data; });
  }
}

export const cash = new CashStore();
