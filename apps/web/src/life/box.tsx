import type { ReactNode } from "react";
import { go } from "../app/nav";
import { newSession } from "../sessions/Dock";
import { postJson, reason } from "../api/http";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { toast } from "../ui/toast";
import { asksToBuy, readBuy, readHours } from "./read";
import { life, type Say, type Subject } from "./store";
import { capital, money, named, soonText, time } from "./words";

export type Asking = "buy" | "hours";
export interface Choice { key: string; icon: ReactNode; label: string; hint?: string; run: () => void }
export interface Reading { say: Say | null; short: string; why: string; choices: Choice[] }

export const SAY_ICON: Record<Say, ReactNode> = { yes: GLYPH.check, wait: GLYPH.clock, no: GLYPH.none };
export const ASKING = {
  buy: { chip: "Buy", icon: GLYPH.tag, empty: "450k headphones" },
  hours: { chip: "Hours", icon: GLYPH.clock, empty: "1h30 interview prep" },
};

const NOTHING: Reading = { say: null, short: "", why: "", choices: [] };
const subjects = () => life.byHand.map((s) => named(s.name));
const subjectOf = (label: string) => life.byHand.find((s) => named(s.name) === label)!;

async function remindOn(title: string, day: string) {
  const res = await postJson("/api/issues", { title, due: `${day}T09:00`, labels: { kind: "todo" } });
  if (!res.ok) return toast(await reason(res));
  const made = (await res.json()) as { url: string };
  toast("Issue created", { label: "View issue", run: () => go(made.url) });
}

function buying(text: string): Reading {
  const { what, price } = readBuy(text);
  if (!what && price === null) return NOTHING;
  if (price === null) return { ...NOTHING, why: "Add its price, such as 450k or 2.4m." };
  if (!what) return { ...NOTHING, why: "Add what it is." };
  const v = life.verdict(price), d = life.data, name = capital(what);
  if (!v || !d) return NOTHING;
  const wish: Choice = { key: "wish", icon: GLYPH.plus, label: "Put it on the wish list", run: () => void life.wish(name, price).then((id) => {
    if (id === null) return;
    go(`/life/wish-${id}`);
    ui.focus(`wish-${id}`);
    toast(`${name} is on the wish list`, { label: "Undo", run: () => void life.drop({ id, name }) });
  }) };
  const remind: Choice | null = v.say === "wait" && v.source === "week" ? { key: "remind", icon: GLYPH.calendar, label: `Remind me on ${soonText(v.until!, d.today)}`, run: () => void remindOn(`Buy ${what}, ${money(price)}`, v.until!) } : null;
  const buy: Choice = { key: "buy", icon: GLYPH.check, label: v.say === "yes" ? "Buy it" : "Buy it anyway", hint: v.say !== "yes" && v.over ? `the weeks after pay ${money(v.over)}` : "", run: () => void life.buy(name, price, v.say !== "yes") };
  const keeper: Choice = { key: "keeper", icon: GLYPH.chat, label: "Ask the keeper", run: () => void newSession(`@keeper can I buy ${what} for ${money(price)}?`) };
  return { say: v.say, short: life.short(v), why: v.why, choices: [...(v.say === "yes" ? [buy, wish] : remind ? [remind, wish, buy] : [wish, buy]), keeper] };
}

const logs = (s: Subject, minutes: number) => `Log ${time(minutes)} of ${named(s.name).toLowerCase()}`;
const comesTo = (s: Subject, minutes: number) => `${time(s.done + minutes)} of ${time(s.goal)}`;

function logging(text: string): Reading {
  const read = readHours(text, subjects());
  if (!read) return { ...NOTHING, why: !text.trim() ? "" : !subjects().length ? "Still reading your week." : `Add the time and one of ${subjects().join(" or ").toLowerCase()}.` };
  const s = subjectOf(read.what);
  return { say: null, short: time(read.minutes), why: "", choices: [{ key: "log", icon: GLYPH.clock, label: logs(s, read.minutes), hint: comesTo(s, read.minutes), run: () => void life.log(s, read.minutes) }] };
}

export const reading = (asking: Asking, text: string) => (asking === "buy" ? buying(text) : logging(text));

export interface Guess { key: string; icon: ReactNode; title: string; says: string; asking?: Asking; run?: () => void }

export function guess(text: string): Guess | null {
  if (!life.on || !life.data) return null;
  const hours = readHours(text, subjects());
  if (hours) {
    const s = subjectOf(hours.what);
    return { key: "life:hours", icon: GLYPH.clock, title: logs(s, hours.minutes), says: comesTo(s, hours.minutes), run: () => void life.log(s, hours.minutes) };
  }
  const buy = asksToBuy(text);
  if (!buy || buy.price === null) return null;
  const v = life.verdict(buy.price);
  return { key: "life:buy", icon: v ? SAY_ICON[v.say] : GLYPH.tag, title: `Can I buy ${buy.what} for ${money(buy.price)}?`, says: v ? life.short(v) : "", asking: "buy" };
}
