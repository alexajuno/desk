// A date as Linear's project dates are: a day, or a month, quarter, half-year or year, kept as a text whose form says
// which: 2026-11-08, 2026-11, 2026-Q4, 2026-H2 or 2026. A day may hold a local time, 2026-11-08T20:00. A copy of the
// server's periods.ts, which checks what the app sends: the app shows dates with it, and reads what is typed into the
// date picker before it sends it.

export type Period = { kind: "day" | "month" | "quarter" | "half" | "year"; start: Date; end: Date; at?: Date };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");
const day = (y: number, m: number, d: number) => new Date(y, m, d);

// The period a stored text names, or null when it names none.
export function period(text: string | null | undefined): Period | null {
  const m = /^(\d{4})(?:-(?:(\d{2})(?:-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d))?)?|Q([1-4])|H([12])))?$/.exec(text ?? "");
  if (!m) return null;
  const y = +m[1];
  if (m[3]) {
    const d = day(y, +m[2] - 1, +m[3]);
    if (d.getMonth() !== +m[2] - 1) return null;
    return { kind: "day", start: d, end: d, ...(m[4] && { at: new Date(y, +m[2] - 1, +m[3], +m[4], +m[5]) }) };
  }
  if (m[2]) return +m[2] >= 1 && +m[2] <= 12 ? { kind: "month", start: day(y, +m[2] - 1, 1), end: day(y, +m[2], 0) } : null;
  if (m[6]) return { kind: "quarter", start: day(y, (+m[6] - 1) * 3, 1), end: day(y, +m[6] * 3, 0) };
  if (m[7]) return { kind: "half", start: day(y, (+m[7] - 1) * 6, 1), end: day(y, +m[7] * 6, 0) };
  return { kind: "year", start: day(y, 0, 1), end: day(y, 12, 0) };
}

const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// How a chip writes it, as Linear's do: Apr 21st (with its year when not this one, and its time when it has one), May
// 2027, Q4 2026, H2 2026, 2027.
export function label(text: string | null | undefined, now = new Date()): string {
  const p = period(text);
  if (!p) return "";
  const y = p.start.getFullYear();
  if (p.kind === "day") return `${NAMES[p.start.getMonth()]} ${ord(p.start.getDate())}${y === now.getFullYear() ? "" : `, ${y}`}${p.at ? `, ${clock(p.at)}` : ""}`;
  if (p.kind === "month") return `${NAMES[p.start.getMonth()]} ${y}`;
  if (p.kind === "quarter") return `Q${p.start.getMonth() / 3 + 1} ${y}`;
  if (p.kind === "half") return `H${p.start.getMonth() / 6 + 1} ${y}`;
  return String(y);
}

// Whether the period has ended before today, or a day with a time before now: a target date passed.
export const passed = (text: string | null | undefined, now = new Date()) => {
  const p = period(text);
  if (p?.at) return p.at < now;
  return p !== null && p.end < day(now.getFullYear(), now.getMonth(), now.getDate());
};

const TIMED = /^(.*?\S),?\s+(?:at\s+)?(\d{1,2}:\d{2}(?:\s?[ap]m)?|\d{1,2}\s?[ap]m)$/i;

export function clockOf(typed: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s?([ap]m)?$/i.exec(typed.trim());
  if (!m || (!m[2] && !m[3])) return null;
  const half = m[3]?.toLowerCase(), h = +m[1], mi = +(m[2] ?? 0);
  if (mi > 59 || (half ? h < 1 || h > 12 : h > 23)) return null;
  return `${pad(half ? (h % 12) + (half === "pm" ? 12 : 0) : h)}:${pad(mi)}`;
}

// What a person typed, as Linear's date box takes it ("Try: May 2027, Q4, 20/05/2027"), in desk's form; null when it
// reads as no date. A day may end in a time, as Nov 8 20:00 or Nov 8 at 8pm. A quarter, half or month with no year is
// the next one not yet over.
export function parse(typed: string, now = new Date()): string | null {
  const timed = TIMED.exec(typed.trim());
  if (timed) {
    const on = parse(timed[1], now), time = clockOf(timed[2]);
    return on && time && /^\d{4}-\d{2}-\d{2}$/.test(on) ? `${on}T${time}` : null;
  }
  const t = typed.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!t) return null;
  if (period(typed.trim())) return typed.trim();
  const year = now.getFullYear();
  const next = (make: (y: number) => string) => (passed(make(year), now) ? make(year + 1) : make(year));
  let m: RegExpExecArray | null;
  if ((m = /^q([1-4])(?: (\d{4}))?$/.exec(t))) return m[2] ? `${m[2]}-Q${m[1]}` : next((y) => `${y}-Q${m![1]}`);
  if ((m = /^(\d{4}) q([1-4])$/.exec(t))) return `${m[1]}-Q${m[2]}`;
  if ((m = /^h([12])(?: (\d{4}))?$/.exec(t))) return m[2] ? `${m[2]}-H${m[1]}` : next((y) => `${y}-H${m![1]}`);
  if ((m = /^(\d{4}) h([12])$/.exec(t))) return `${m[1]}-H${m[2]}`;
  if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(t))) return valid(`${m[3]}-${pad(+m[2])}-${pad(+m[1])}`);
  const month = (word: string) => MONTHS.findIndex((name) => word.startsWith(name));
  if ((m = /^([a-z]{3,})(?: (\d{4}))?$/.exec(t)) && month(m[1]) >= 0)
    return m[2] ? `${m[2]}-${pad(month(m[1]) + 1)}` : next((y) => `${y}-${pad(month(m![1]) + 1)}`);
  if ((m = /^([a-z]{3,}) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(t)) && month(m[1]) >= 0)
    return valid(`${m[3] ?? year}-${pad(month(m[1]) + 1)}-${pad(+m[2])}`);
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,})(?: (\d{4}))?$/.exec(t)) && month(m[2]) >= 0)
    return valid(`${m[3] ?? year}-${pad(month(m[2]) + 1)}-${pad(+m[1])}`);
  return null;
}

const valid = (text: string) => (period(text) ? text : null);

// A pick in the date picker, in the stored form.
export const dayText = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthText = (y: number, m: number) => `${y}-${pad(m + 1)}`;
export const MONTH_NAMES = NAMES;
