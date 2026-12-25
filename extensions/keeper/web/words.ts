import type { Span, Use } from "./page";

export const NAMES: Record<Use, string> = { labour: "Work", investment: "Investment", leisure: "Leisure", sleep: "Sleep", other: "Other" };
export const LINES: Record<string, string> = {
  room: "Room", savings: "Savings", everyday: "Everyday", subscriptions: "Subscriptions", tax: "Tax, insurance", food: "Food", shopping: "Shopping", going_out: "Going out",
};

export function hours(minutes: number): string {
  if (minutes >= 600) return `${Math.round(minutes / 60)}h`;
  const near = minutes < 60 ? Math.round(minutes / 5) * 5 : Math.round(minutes / 10) * 10, h = Math.floor(near / 60), m = near % 60;
  if (!near) return minutes > 0 ? `${Math.round(minutes)}m` : "0";
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(" ");
}

export const lasting = (minutes: number) => [minutes >= 60 && `${Math.floor(minutes / 60)}h`, minutes % 60 && `${minutes % 60}m`].filter(Boolean).join(" ");

export function money(amount: number): string {
  if (!amount) return "0";
  if (amount >= 995e3) return `${Number((amount / 1e6).toFixed(1))}M`;
  const step = amount >= 1e5 ? 10 : 1;
  return `${Math.round(amount / 1e3 / step) * step}k`;
}

export const exact = (amount: number) => (amount && Math.abs(amount) < 1e6 ? `${Math.round(amount / 1e3)}k` : money(amount));

export function months(count: number): string {
  const near = count >= 10 ? Math.round(count) : Number(count.toFixed(1));
  return `${near} month${near === 1 ? "" : "s"}`;
}

export const short = (day: string) => said(day, { weekday: "short", day: "numeric", month: "short", ...(day.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }) });
export const oclock = (hour: number) => `${hour}:00`;

export const dateOf = (day: string) => new Date(`${day}T00:00`);
const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const said = (day: string, how: Intl.DateTimeFormatOptions) => dateOf(day).toLocaleDateString("en-GB", how);
export const weekday = (day: string, long = false) => said(day, { weekday: long ? "long" : "short" });

export function plus(day: string, days: number) {
  const d = dateOf(day);
  d.setDate(d.getDate() + days);
  return dayOf(d);
}

export function monthOf(month: string, by: number) {
  const [year, number] = month.split("-").map(Number);
  return dayOf(new Date(year, number - 1 + by, 1)).slice(0, 7);
}

export function stamp(day: string, minute: number) {
  const d = dateOf(day);
  d.setMinutes(minute);
  return `${dayOf(d)}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function period(span: Span, from: string, to: string) {
  if (span === "day") return said(from, { weekday: "short", day: "numeric", month: "short" });
  if (span === "month") return said(from, { month: "long", year: "numeric" });
  const end = said(to, { day: "numeric", month: "short" });
  if (from === to) return end;
  return `${from.slice(0, 7) === to.slice(0, 7) ? dateOf(from).getDate() : said(from, { day: "numeric", month: "short" })} to ${end}`;
}
