import { createStore } from "luic";

function kept<T extends object>(name: string, usual: T) {
  const store = createStore<T>({ ...usual, ...JSON.parse(localStorage.getItem(name) ?? "{}") as Partial<T> });
  return { store, usual, set: (to: Partial<T>) => { const next = { ...store.get(), ...to }; store.set(next); localStorage.setItem(name, JSON.stringify(next)); } };
}

export const GROUPS = ["day", "week", "line", "none"] as const, ORDERS = ["newest", "largest"] as const;
export const display = kept("keeper display", { sleep: true, events: true, weekends: true, by: "day" as (typeof GROUPS)[number], order: "newest" as (typeof ORDERS)[number] });
if (!GROUPS.includes(display.store.get().by)) display.set({ by: "day" });
