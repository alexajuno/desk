import { createStore } from "luic";
import { display } from "./display";
import { asked as narrowed, filters } from "./filter";
import { go as goTo } from "@desk/app/nav";
import { dateOf, dayOf, monthOf, plus } from "./words";

export const HOME = "/keeper";
const here = () => (location.pathname === HOME || location.pathname.startsWith(`${HOME}/`) ? location.pathname : HOME);

export const SPANS = ["day", "week", "month"] as const;
export type Span = (typeof SPANS)[number];
export const USES = ["labour", "investment", "leisure", "other", "sleep"] as const;
export type Use = (typeof USES)[number];

export type Held = { name: string; use: Use; minutes: number };
export type Seen = { kind: Use; from: number; to: number; held: Held[]; rest: number };
export type Told = Seen & { id: number; name: string; cost?: number };
export type Event = { id: string; name: string; from: number; to: number; where: string; start: string; end: string; added: boolean };
export type Day = {
  day: string; laptop: Seen[]; phone: Seen[]; both: Seen[]; sleep: { from: number; to: number; id: number | null }[]; told: Told[];
  events: Event[]; allDay: string[]; total: Record<Use, number>;
};
export type Page = {
  span: Span; from: string; to: string; today: string; minute: number; days: Day[];
  hours: Record<Use, number>;
};
export type Part = { name: string; minutes: number; of: number | null };
export type Report = {
  span: Span; from: string; to: string; today: string; phone: string | null; since: string | null; days: { day: string; total: Record<Use, number> }[];
  uses: { use: Use; minutes: number; of: number | null; was: number | null; parts: Part[] }[];
  apps: { name: string; use: Use; device: "laptop" | "phone"; minutes: number }[];
  focus: {
    minutes: number; was: number | null; count: number; usual: number; longest: { minutes: number; at: string } | null; breaks: { count: number; usual: number };
    clock: { hour: number; minutes: number }[]; best: { from: number; to: number; share: number } | null; days: { day: string; minutes: number }[];
    pulls: { name: string; use: Use; times: number; minutes: number }[];
  } | null;
};
export type Line = "food" | "shopping" | "going_out";
export type Cash = {
  month: string; days: number; today: string; present: boolean; spent: number[]; wage: number; whole: number; budget: Record<Line, number>; lines: Record<Line, number>; unnamed: number;
  months: { month: string; lines: Record<Line | "unnamed", number> }[]; since: string | null; places: { name: string; line: Line | null; times: number; total: number }[]; latest: Paid[]; count: number;
  week: { left: number | null; allowance: number; until: string | null; food: number; free: number | null } | null;
  salary: { whole: number; parts: { name: string; amount: number }[] }; accounts: { name: string; amount: number; at: string }[];
  runway: { savings: number; spend: number; months: number; ahead: { month: string; plan: number; moves: number }[]; lives: { name: string; plan: number | null; moves: number | null }[] };
};
export type Decision = { id: number; kind: string; title: string; why: string; said: "accept" | "refuse" | null; accept: string; refuse: string; done: string; after: string; ends: number | null };
export type Wish = { id: number; name: string; price: number; month: number; worth: number | null; say: "ask" | "no" | "wait" | "buy"; why: string };
export const VIEWS = ["time", "analytics", "money", "runway", "wishes"] as const;
export type View = (typeof VIEWS)[number] | "payments";
export const railed = (view: View) => (view === "payments" ? "money" : view);
export type Place = { view: View; span: Span; on: string | null; month: string | null };
export type Draft = { column: string; from: number; to: number; name: string; use: Use; where?: string };

export const PHONE = "(max-width: 640px)";
const EVERY = 60_000, FIRST = 360, LAST = 1500, HOUR = 60, NINE = 540;

const usual = (): Span => (matchMedia(PHONE).matches ? "day" : "week");

const dayIn = (text: string) => { const day = /^\d{4}-\d\d$/.test(text) ? `${text}-01` : text; return /^\d{4}-\d\d-\d\d$/.test(day) ? day : null; };
export const wide = (span: Span): Span => (span === "day" ? "week" : span);

function read(was?: Place): Place {
  const [, name, on = "", at = ""] = here().slice(HOME.length).split("/");
  if (name === "analytics") return { view: name, span: on === "month" ? on : "week", on: dayIn(at), month: was?.month ?? null };
  const other = ([...VIEWS, "payments"] as const).find((v) => v === name && v !== "time");
  if (other) return { view: other, span: was?.span ?? usual(), on: was?.on ?? null, month: other === "money" && /^\d{4}-\d\d$/.test(on) ? on : null };
  return { view: "time", span: SPANS.find((s) => s === name) ?? usual(), on: dayIn(on), month: was?.month ?? null };
}

type Left = { path: string; today: string; page: Page | null; report: Report | null; cash: Cash | null; decision: Decision | null };
const LEFT = "keeper left 2", left = JSON.parse(sessionStorage.getItem(LEFT) ?? "null") as Left | null;
const same = left?.path === location.pathname && left.today === clock().today ? left : null;

export const place = createStore<Place>(read());
export const page = createStore<Page | null>(same?.page ?? null);
export const report = createStore<Report | null>(same?.report ?? null);
export const cash = createStore<Cash | null>(same?.cash ?? null);
export const decision = createStore<Decision | null>(same?.decision ?? null);
export const next = createStore<string | null>(null);
export const draft = createStore<Draft | null>(null);
export const wishes = createStore<Wish[] | null>(null);
export const turn = createStore(0);
export const fault = createStore<string | null>(null);

function periodOf(span: Span, on: string) {
  if (span === "day") return on;
  return span === "month" ? on.slice(0, 7) : plus(on, -((dateOf(on).getDay() + 6) % 7));
}

function visit(next: Place) {
  const { view, on, month } = next, span = view === "analytics" ? wide(next.span) : next.span, was = place.get();
  const at = view === "time" || view === "analytics" ? on && (span === "month" ? on.slice(0, 7) : on) : view === "money" ? month : null;
  const path = `${HOME}/${view === "time" ? span : view === "analytics" ? `analytics/${span}` : view}${at ? `/${at}` : ""}`;
  if (view === was.view && view === "time" && draft.get() && (span !== was.span || on !== was.on)) draft.set(null);
  place.set(next);
  stood = path;
  if (path !== location.pathname) goTo(path);
  void load();
}

let stood = "";

export function arrive(path: string) {
  if (path === stood) return;
  stood = path;
  draft.set(null);
  place.set(read(place.get()));
  void load();
}

export async function warm() {
  if (!page.get()) await load();
}

export const present = (p: Page | Report) => p.from <= p.today && p.today <= p.to;

const placed = (span: Span, on: string | null) => (on && periodOf(span, on) === periodOf(span, clock().today) ? null : on);

export function go(span: Span, on: string | null, view: "time" | "analytics" = "time") {
  const was = place.get(), at = periodOf(span, was.on ?? clock().today), next = periodOf(span, on ?? clock().today);
  turn.set(span === was.span ? Math.sign(next.localeCompare(at)) : 0);
  visit({ ...was, view, span, on: placed(span, on) });
}

export function look(view: View) {
  turn.set(0);
  visit({ ...place.get(), view });
}

export const visitMonth = (month: string) => visit({ ...place.get(), view: "money", month: month === clock().today.slice(0, 7) ? null : month });

export function now() {
  const { view, span } = place.get();
  if (view === "money") visit({ ...place.get(), month: null });
  else if (view === "payments") askFor({ month: null });
  else if (view === "analytics") go(wide(span), null, view);
  else go(span, null);
}

export function step(by: 1 | -1) {
  const { view } = place.get();
  if (view === "runway" || view === "wishes" || view === "payments") return;
  if (view === "money") {
    const found = cash.get();
    if (!found || (by > 0 && found.present)) return;
    const next = monthOf(found.month, by);
    return visit({ ...place.get(), month: next === found.today.slice(0, 7) ? null : next });
  }
  const p = view === "analytics" ? report.get() : page.get();
  if (!p || (view === "analytics" && by > 0 && present(p))) return;
  go(p.span, by > 0 ? plus(p.to, 1) : plus(p.from, -1), view);
}

export function show(span: Span) {
  const { view } = place.get(), p = view === "analytics" ? report.get() : page.get();
  go(span, p && !present(p) ? p.from : null, view === "analytics" && span !== "day" ? view : "time");
}

function clock() {
  const now = new Date(), day = dayOf(new Date(now.getTime() - FIRST * 60_000));
  return { today: day, minute: Math.round((now.getTime() - dateOf(day).getTime()) / 60_000) };
}

export function draw() {
  const { view, span: was, on } = place.get(), { today, minute } = clock(), first = view === "time" && on ? periodOf(was, on) : "";
  const span = was === "month" ? usual() : was, next = (Math.floor(minute / 30) + 1) * 30, tonight = next + HOUR <= LAST;
  const [column, from] = first > today ? [first.length < 10 ? `${first}-01` : first, NINE] : tonight ? [today, Math.max(FIRST, next)] : [plus(today, 1), NINE];
  if (view === "time" && (span !== was || periodOf(span, column) !== periodOf(span, on ?? today))) go(span, column);
  draft.set({ column, from, to: from + HOUR, name: "", use: "leisure" });
}

export async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/keeper/${path}`, init).catch(() => { throw new Error("Keeper does not answer."); });
  const body = await res.json().catch(() => { throw new Error("Keeper does not answer."); }) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ? `${body.error[0].toUpperCase()}${body.error.slice(1).replace(/\.$/, "")}.` : `Keeper answered ${res.status}.`);
  return body;
}

let asked = 0;

const KEEP = 24, kept = new Map<string, Page>(), reports = new Map<string, Report>();
const keyOf = (span: Span, on: string | null) => `${span} ${on ? periodOf(span, on) : ""}`;

async function fetched(span: Span, on: string | null) {
  const found = await ask<Page>(`page?span=${span}${on ? `&on=${on}` : ""}`), key = keyOf(span, on);
  kept.delete(key);
  kept.set(key, found);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return found;
}

async function ahead(from: Page, mine: number) {
  const near = [plus(from.from, -1), plus(from.to, 1)].map((on) => [from.span, placed(from.span, on)] as const), other = SPANS.filter((s) => s !== from.span).map((s) => [s, place.get().on && placed(s, place.get().on)] as const);
  for (const [span, on] of [...near, ...other]) {
    if (mine !== asked) return;
    if (!kept.has(keyOf(span, on))) await fetched(span, on).catch(() => null);
  }
}

async function decide() {
  const found = await ask<{ decision: Decision | null; next?: string }>("decision").catch(() => null);
  if (!found) return;
  decision.set(found.decision);
  next.set(found.next ?? "");
}

export async function load() {
  const mine = ++asked, { view, span, on, month } = place.get();
  void decide();
  try {
    if (view === "analytics") {
      const by = wide(span), key = keyOf(by, on), held = reports.get(key);
      if (held && held !== report.get()) report.set(held);
      const found = await ask<Report>(`analytics?span=${by}${on ? `&on=${on}` : ""}`);
      reports.set(key, found);
      if (mine === asked) report.set(found);
    }
    if (view === "money" || view === "runway") {
      const found = await ask<Cash>(`money?on=${month ? `${month}-01` : ""}${view === "money" ? narrowed(filters.money.get()) : ""}`);
      if (mine === asked) cash.set(found);
    }
    if (view === "payments") await list();
    if (view === "wishes") {
      const found = await ask<{ wishes: Wish[] }>("wishes");
      if (mine === asked) wishes.set(found.wishes);
    }
    if (view === "time" || !page.get()) {
      const held = kept.get(keyOf(span, on));
      if (held && held !== page.get()) page.set(held);
      const found = await fetched(span, on);
      if (mine === asked) page.set(found);
      if (mine === asked && !held) void ahead(found, mine);
    }
    if (mine === asked) fault.set(null);
  } catch (error) {
    if (mine === asked) fault.set((error as Error).message);
  }
}

export type Paid = { id: string; at: string; name: string; what: string; line: Line | null; amount: number };
export type Payments = { count: number; total: number; more: boolean; months: string[]; groups: { key: string; count: number; total: number; rows: Paid[] }[] };
export type Asking = { words: string; month: string | null; show: number };
export const SHOWN = 60;
export const asking = createStore<Asking>({ words: "", month: null, show: SHOWN });
export const payments = createStore<(Payments & { by: string; order: string; month: string | null }) | null>(null);
let listed = 0;

export async function list() {
  const mine = ++listed, { words, month, show } = asking.get(), { by, order } = display.store.get(), said = words.trim();
  const found = await ask<Payments>(`payments?group=${by}&order=${order}&show=${show}${month ? `&month=${month}` : ""}${said ? `&q=${encodeURIComponent(said)}` : ""}${narrowed(filters.money.get())}`)
    .catch((error: Error) => { if (mine === listed) fault.set(error.message); return null; });
  if (found && mine === listed) payments.set({ ...found, by, order, month });
}

export function askFor(what: Partial<Asking>) {
  asking.set({ ...asking.get(), show: SHOWN, ...what });
  if (place.get().view === "payments") void list();
}

export function findIn(what: Partial<Asking>) {
  asking.set({ words: "", month: null, show: SHOWN, ...what });
  look("payments");
}

function leave() {
  const now: Left = { path: location.pathname, today: clock().today, page: page.get(), report: report.get(), cash: narrowed(filters.money.get()) ? null : cash.get(), decision: decision.get() };
  sessionStorage.setItem(LEFT, JSON.stringify(now));
}

export function watch() {
  const again = () => { if (document.visibilityState === "visible") void load(); };
  addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", again);
  const timer = setInterval(again, EVERY), narrow = filters.money.subscribe(() => { asking.set({ ...asking.get(), show: SHOWN }); void load(); });
  return () => { narrow(); removeEventListener("pagehide", leave); document.removeEventListener("visibilitychange", again); clearInterval(timer); };
}

export const send = <T>(path: string, body: unknown) => ask<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export type Hours = { start: string; end: string; use: Use; name: string; subject?: string; event?: string };
export type Plan = { start: string; end: string; name: string; where?: string };
export const tell = (hours: Hours) => send<{ id: number }>("time", hours);
export const takeBack = (id: number) => send<Hours>("time/undo", { id });
export const plan = (event: Plan) => send<{ id: string }>("event", event);
export const answer = (id: number, said: Decision["said"]) => send<{ id: number }>("answer", { id, said }).then(decide);
export type Spend = { name: string; price: string; line: Line; at: string };
export const spend = (what: Spend) => send<{ id: number }>("spend", what);
export const unspend = (id: number) => send<Spend>("spend/undo", { id });
export const wish = (what: { name: string; price: string; lasts: number }) => send<{ id: number }>("wish", what);
export const unwish = (id: number) => send<{ id: number }>("wish/drop", { id });
export const weigh = (id: number, worth: string | null) => send<{ worth: string | null }>("wish/worth", { id, worth });
export const drop = (id: string) => send<{ id: string }>("event/drop", { id });

export function ended(day: string, minute: number) {
  const { today, minute: now } = clock();
  return day < today || (day === today && minute <= now);
}
