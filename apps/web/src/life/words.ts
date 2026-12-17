export function money(v: number): string {
  const n = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x: number, d: number) => Number(x.toFixed(d)).toLocaleString("en-US");
  if (n >= 1e9) return `${sign}${trim(n / 1e9, n >= 1e10 ? 0 : 1)}B`;
  if (n >= 999_500) return `${sign}${trim(n / 1e6, n >= 1e8 ? 0 : 1)}M`;
  return `${sign}${trim(n / 1e3, 0)}k`;
}

export function time(minutes: number): string {
  const all = Math.round(minutes), h = Math.floor(all / 60), m = all % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ") || "0h";
}

export const kcal = (n: number) => `${Math.round(n).toLocaleString("en-US")} kcal`;
export const yearsSooner = (n: number) => `${n} ${n === 1 ? "year" : "years"} sooner`;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const named = (key: string) => capital(key.replaceAll("_", " "));

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;
const at = (day: string) => new Date(`${day.slice(0, 10)}T00:00`);
const days = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / DAY);

export function monthText(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

export function dateText(day: string, today: string): string {
  const d = at(day);
  return days(today, day) > 300 ? monthText(day) : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function soonText(day: string, today: string): string {
  return days(today, day) < 7 ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][at(day).getDay()] : dateText(day, today);
}

export function dayText(day: string, today: string): string {
  return day.slice(0, 10) === today ? "Today" : days(day, today) < 7 ? DAYS[at(day).getDay()] : dateText(day, today);
}
