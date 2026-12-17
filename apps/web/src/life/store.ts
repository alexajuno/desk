import { makeAutoObservable, observable, observableRef, runInAction } from "mobx";
import { postJson, reason } from "../api/http";
import { extensions } from "../store/extensions";
import { toast } from "../ui/toast";
import { capital, dateText, kcal, money, named, soonText, time } from "./words";

export type NumberName = "salary" | "room" | "subscriptions" | "payday" | "week" | "portion";
export interface Week { started: boolean; starts: string; until: string | null; a_week: number; allowance: number; spent: number; held: number; food: number; left: number | null; free: number | null; payments: { at: string; what: string; spent: number }[] }
export interface Food { day: number; eaten: number; meals: { what: string; when: string; kcal: number }[]; portion: number; fed: string | null; most: number; sizes: { portions: number; voucher: string | null; each: number; best: boolean }[] }
export interface Subject { name: string; kind: "invest" | "sell" | "live"; done: number; goal: number; hand: boolean }
export interface Year { salary: number; held: number; room: number; subscriptions: number; everyday: number; payday: number; slack: number; bonuses: number }
export interface Move { name: string; from: string; hours: number; month: number }
export interface Ahead { first: number; last: number; walks: Record<string, { savings: number[]; free: (number | null)[] }>; moves: Move[]; lives: { name: string; month: number | null; target: number }[] }
export interface Wish { id: number; name: string; price: number; lasts: number; worth: number | null; why: string; cost: number; ratio: number | null; say: "ask" | "no" | "wait" | "buy"; until: string | null; reason: string }
export interface Page { today: string; week: Week; food: Food; hours: { price: number | null; subjects: Subject[] } | null; day: { laptop: number; phone: number }; year: Year; ahead: Ahead; wishes: Wish[] }

export type Say = "yes" | "wait" | "no";
export interface Verdict { say: Say; source: "week" | "slack" | null; until: string | null; why: string; over: number }

const API = "/api/pages/life";
const OLD = 60_000;
const READING = 5_000;
export const PERCENT = (done: number, goal: number) => (goal > 0 ? Math.max(0, Math.min(100, Math.round((done / goal) * 100))) : 0);

class LifeStore {
  data: Page | null = null;
  trouble: string | null = null;
  taken = observable.set<string>();
  life = 0;
  private verdicts = observable.map<number, Verdict>();
  private asked = new Set<number>();
  private loading = false;
  private read = 0;
  private turn = 0;

  constructor() {
    makeAutoObservable<this, "asked" | "loading" | "read" | "turn">(this, { data: observableRef, asked: false, loading: false, read: false, turn: false });
  }

  get known() { return extensions.pages !== null; }
  get on() { return extensions.pages?.some((p) => p.id === "life") ?? false; }

  async load() {
    if (this.loading) return;
    this.loading = true;
    const turn = this.turn;
    const res = await fetch(API).catch(() => null);
    const page = res?.ok ? ((await res.json().catch(() => null)) as Page | null) : null;
    this.loading = false;
    if (turn !== this.turn) return;
    if (page) this.take(page);
    else {
      const why = res ? await reason(res) : "desk is not answering.";
      runInAction(() => { this.trouble = why; });
    }
  }
  fresh() { if (this.on && Date.now() - this.read > OLD) void this.load(); }

  private take(page: Page) {
    this.turn++;
    this.data = page;
    this.trouble = null;
    this.read = Date.now();
    this.asked.clear();
    this.verdicts.clear();
    if (!page.hours) setTimeout(() => void this.load(), READING);
  }

  private async change<T extends object>(what: string, body: object): Promise<T | null> {
    const res = await postJson(`${API}/${what}`, body).catch(() => null);
    if (!res?.ok) { toast(res ? await reason(res) : "desk is not answering."); return null; }
    const said = (await res.json()) as T & { page: Page };
    this.take(said.page);
    return said;
  }

  get key() { return (this.data?.ahead.moves ?? []).map((m) => (this.taken.has(m.name) ? "1" : "0")).join(""); }
  get trying() { return this.key.includes("1"); }
  get plan() { return this.data?.ahead.walks[this.key.replaceAll("1", "0")] ?? null; }
  get path() { return this.data?.ahead.walks[this.key] ?? null; }
  get planYear() { return this.plan?.free[this.life] ?? null; }
  get freeYear() { return this.path?.free[this.life] ?? null; }
  get yearEnd() { return this.path?.savings[0] ?? 0; }
  get moves() { return [...(this.data?.ahead.moves ?? [])].sort((a, b) => a.from.localeCompare(b.from)); }

  get byHand() { return (this.data?.hours?.subjects ?? []).filter((s) => s.hand); }
  get forJob() { return this.byHand.filter((s) => s.kind === "invest"); }
  get jobLeft() { return this.forJob.reduce((n, s) => n + Math.max(0, s.goal - s.done), 0); }
  get jobPercent() { return PERCENT(this.forJob.reduce((n, s) => n + Math.min(s.done, s.goal), 0), this.forJob.reduce((n, s) => n + s.goal, 0)); }

  says(part: "week" | "food" | "hours" | "year" | "freedom"): string {
    const d = this.data;
    if (!d) return "";
    if (part === "week") return d.week.free === null ? `from ${dateText(d.week.starts, d.today)}` : d.week.left! < 0 ? `${money(-d.week.left!)} over` : `${money(d.week.free)} free`;
    if (part === "food") return d.food.eaten > d.food.day ? `${kcal(d.food.eaten - d.food.day)} over` : `${kcal(d.food.day - d.food.eaten)} left`;
    if (part === "hours") return !d.hours ? "" : this.jobLeft > 0 ? `${time(this.jobLeft)} left` : "Done";
    if (part === "year") return money(this.yearEnd);
    return String(this.freeYear ?? `after ${d.ahead.last}`);
  }

  toggle(m: Move) { if (!this.taken.delete(m.name)) this.taken.add(m.name); }

  async set(name: NumberName, value: number, was: number, label: string) {
    if (value === was || !(await this.change("number", { name, value }))) return;
    toast(`${label} is ${money(value)}`, { label: "Undo", run: () => void this.change("number", { name, value: was }) });
  }

  async log(s: Subject, minutes: number) {
    const body = { subject: s.name, minutes };
    if (await this.change("hours", body)) toast(`Logged ${time(minutes)} of ${named(s.name).toLowerCase()}`, { label: "Undo", run: () => void this.change("hours", { ...body, undo: true }) });
  }

  verdict(price: number): Verdict | null {
    const known = this.verdicts.get(price);
    if (known) return known;
    if (!this.asked.has(price)) {
      this.asked.add(price);
      void fetch(`${API}/judge?price=${price}`).then(async (res) => {
        if (res.ok) { const v = (await res.json()) as Verdict; runInAction(() => this.verdicts.set(price, v)); }
      }).catch(() => this.asked.delete(price));
    }
    return null;
  }
  short(v: Verdict) { return v.say === "yes" ? "Yes" : v.say === "no" ? "Not now" : `Wait until ${soonText(v.until!, this.data!.today)}`; }

  async buy(what: string, price: number, anyway: boolean) {
    const said = await this.change<{ id: number; move: number }>("buy", { what, price, anyway });
    if (!said) return;
    const first = said.move ? ` Move ${money(said.move)} into the spending account first.` : "";
    toast(`Counted ${what}, ${money(price)}.${first}`, { label: "Undo", run: () => void this.change("buy", { undo: said.id }) });
  }

  async wish(name: string, price: number): Promise<number | null> {
    return (await this.change<{ id: number }>("wish", { name, price }))?.id ?? null;
  }
  async revalue(w: Wish, fields: Partial<Pick<Wish, "price" | "lasts" | "worth">>) { await this.change("wish", { id: w.id, ...fields }); }
  async drop(w: Pick<Wish, "id" | "name">) {
    if (await this.change("wish", { id: w.id, act: "dropped" })) toast(`Dropped ${capital(w.name)}`, { label: "Undo", run: () => void this.change("wish", { id: w.id, act: "reopen" }) });
  }
  async bought(w: Wish) {
    const said = await this.change<{ answer: number }>("wish", { id: w.id, act: "bought" });
    if (said) toast(`Bought ${capital(w.name)}`, { label: "Undo", run: () => void this.change("wish", { id: w.id, act: "reopen", answer: said.answer }) });
  }

  wishSays(w: Wish) { return w.say === "ask" ? "Worth it?" : w.say === "no" ? "Not worth it" : w.say === "buy" ? "Buy now" : dateText(w.until!, this.data!.today); }
}

export const life = new LifeStore();
