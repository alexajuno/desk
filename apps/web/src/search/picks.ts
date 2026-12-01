import { makeObservable, observableRef, runInAction } from "mobx";
import { fold } from "./chats";

const DAY = 86400;
const HALF_LIFE_DAYS = 30;
const HISTORY_WEIGHT = 10;

interface Pick { query: string; kind: string; picked: string; at: number }

export const needleOf = (query: string) => fold(query.replace(/^>/, "")).trim().replace(/\s+/g, " ");

const keyOf = (p: Pick) => (p.kind === "action" ? `action:${p.picked}` : p.picked);

class Picks {
  all: Pick[] = [];
  constructor() {
    makeObservable(this, { all: observableRef });
  }
  load() {
    return fetch("/api/page/search/picks").then((res) => res.json())
      .then(({ picks = [] }: { picks?: Pick[] }) => runInAction(() => { this.all = picks; }))
      .catch(() => {});
  }

  last(query: string, commands: boolean): string[] {
    const needle = needleOf(query);
    if (!needle) return [];
    return this.all.filter((p) => needleOf(p.query) === needle && (!commands || p.kind === "action" || p.kind === "setting"))
      .reverse().map(keyOf);
  }

  bonus(key: string): number {
    const now = Date.now() / 1000;
    const times = this.all.filter((p) => keyOf(p) === key).map((p) => p.at);
    const frecency = times.reduce((sum, at) => sum + Math.exp((-Math.LN2 * (now - at)) / (DAY * HALF_LIFE_DAYS)), 0);
    return HISTORY_WEIGHT * Math.log2(1 + frecency);
  }
}
export const picks = new Picks();
