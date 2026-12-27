import { makeObservable, observableRef, runInAction } from "mobx";
import { fold } from "./chats";

const DAY = 86400;
const HALF_LIFE_DAYS = 30;
const HISTORY_WEIGHT = 10;

interface Pick { query: string; kind: string; picked: string; at: number }

export const needleOf = (query: string) => fold(query.replace(/^>/, "")).trim().replace(/\s+/g, " ");

const keyOf = (p: Pick) => (p.kind === "action" ? `action:${p.picked}` : p.picked);

function frecencies(all: Pick[]) {
  const now = Date.now() / 1000, by = new Map<string, number>();
  for (const p of all) by.set(keyOf(p), (by.get(keyOf(p)) ?? 0) + Math.exp((-Math.LN2 * (now - p.at)) / (DAY * HALF_LIFE_DAYS)));
  return by;
}

class Picks {
  all: Pick[] = [];
  private weighed = { all: this.all, by: new Map<string, number>() };
  constructor() {
    makeObservable(this, { all: observableRef });
  }
  load() {
    return fetch("/api/page/search/picks").then((res) => res.json())
      .then(({ picks = [] }: { picks?: Pick[] }) => runInAction(() => { this.all = picks; }))
      .catch(() => {});
  }

  add(query: string, kind: string, picked: string) {
    runInAction(() => { this.all = [...this.all, { query, kind, picked, at: Date.now() / 1000 }]; });
    void fetch("/api/page/search/log", { method: "POST", keepalive: true, headers: { "content-type": "application/json" },
      body: JSON.stringify({ tab: "mention", query, picked_kind: kind, picked }) }).catch(() => {});
  }

  last(query: string, commands: boolean): string[] {
    const needle = needleOf(query);
    if (!needle) return [];
    return this.all.filter((p) => needleOf(p.query) === needle && (!commands || p.kind === "action" || p.kind === "setting"))
      .reverse().map(keyOf);
  }

  bonus(key: string): number {
    if (this.weighed.all !== this.all) this.weighed = { all: this.all, by: frecencies(this.all) };
    return HISTORY_WEIGHT * Math.log2(1 + (this.weighed.by.get(key) ?? 0));
  }
}
export const picks = new Picks();
