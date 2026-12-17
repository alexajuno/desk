const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase());
const dayText = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

const HOME = /\b(?:(?:when|once)\s+(?:i(?:['’]m|\s+(?:am|get|arrive|come))?\s+)?(?:back\s+)?home|at home)\b/i;
const ASK = /^\s*remind me (?:to|about)\s+/i;
const SOON = /\bin\s+(\d+)\s?(min|mins|minutes?|h|hrs?|hours?)\b/i;
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const TIME = /\b(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s?(am|pm)|([01]?\d|2[0-3]):([0-5]\d))\b/i;
const WORD = /\b(today|tonight|tomorrow|tmrw)\b/i;
const WEEKDAY = /\b(?:next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(?:on|by|next|this)\s+(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/i;
const IN = /\bin\s+(\d+)\s?(d|days?|w|weeks?)\b/i;
const SLASH = /\b(?!24\/7\b)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;
const MONTH_FIRST = new RegExp(`\\b(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i");
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\b`, "i");

export interface Read {
  title: string;
  due: string | null;
  place: "home" | null;
}

type Span = [number, number];

function widen(text: string, [start, end]: Span): Span {
  const lead = /\b(?:on|by|at|before)\s+$/i.exec(text.slice(0, start));
  return [lead ? start - lead[0].length : start, end];
}

function span(m: RegExpExecArray): Span {
  return [m.index, m.index + m[0].length];
}

function clock(m: RegExpExecArray): string {
  if (m[4] !== undefined) return `${two(Number(m[4]))}:${m[5]}`;
  let h = Number(m[1]) % 12;
  if (m[3].toLowerCase() === "pm") h += 12;
  return `${two(h)}:${m[2] ?? "00"}`;
}

function dayOf(text: string, now: Date): { date: Date; at: Span; time?: string } | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
  let m = WORD.exec(text);
  if (m) {
    const w = m[1].toLowerCase();
    return { date: plus(w === "today" || w === "tonight" ? 0 : 1), at: span(m), time: w === "tonight" ? "20:00" : undefined };
  }
  if ((m = IN.exec(text))) return { date: plus(Number(m[1]) * (m[2][0].toLowerCase() === "w" ? 7 : 1)), at: span(m) };
  if ((m = WEEKDAY.exec(text))) {
    const name = (m[1] ?? m[2]).toLowerCase(), want = WEEKDAYS.findIndex((d) => d.startsWith(name.slice(0, 3)));
    return { date: plus(((want - today.getDay() + 6) % 7) + 1), at: span(m) };
  }
  const fixed = (month: number, day: number, year?: number) => {
    let d = new Date(year ?? today.getFullYear(), month, day);
    if (year === undefined && d < today) d = new Date(today.getFullYear() + 1, month, day);
    return d.getMonth() === month ? d : null;
  };
  if ((m = SLASH.exec(text))) {
    const year = m[3] ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0) : undefined, date = fixed(Number(m[2]) - 1, Number(m[1]), year);
    return date && { date, at: span(m) };
  }
  if ((m = MONTH_FIRST.exec(text))) {
    const date = fixed(monthOf(m[1]), Number(m[2]));
    return date && { date, at: span(m) };
  }
  if ((m = DAY_FIRST.exec(text))) {
    const date = fixed(monthOf(m[2]), Number(m[1]));
    return date && { date, at: span(m) };
  }
  return null;
}

export function readTodo(typed: string, now = new Date()): Read {
  const text = typed.replace(ASK, "");
  const cut: Span[] = [];
  const home = HOME.exec(text), soon = home ? null : SOON.exec(text);
  let due: string | null = null;
  if (home) cut.push(span(home));
  else if (soon) {
    const at = new Date(now.getTime() + Number(soon[1]) * (soon[2][0].toLowerCase() === "h" ? 3_600_000 : 60_000));
    cut.push(span(soon));
    due = `${dayText(at)}T${two(at.getHours())}:${two(at.getMinutes())}`;
  } else {
    const day = dayOf(text, now);
    const rest = day ? text.slice(0, day.at[0]) + " ".repeat(day.at[1] - day.at[0]) + text.slice(day.at[1]) : text;
    const t = TIME.exec(rest);
    const time = t ? clock(t) : day?.time;
    if (day) cut.push(widen(text, day.at));
    if (t) cut.push(widen(text, span(t)));
    if (day) due = time ? `${dayText(day.date)}T${time}` : dayText(day.date);
    else if (t) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (new Date(`${dayText(date)}T${time}`) <= now) date.setDate(date.getDate() + 1);
      due = `${dayText(date)}T${time}`;
    }
  }
  let title = text;
  for (const [a, b] of cut.sort((x, y) => y[0] - x[0])) title = title.slice(0, a) + " " + title.slice(b);
  return { title: title.replace(/\s+/g, " ").trim(), due, place: home ? "home" : null };
}

export function momentText(due: string | null, place: string | null, long = false, now = new Date(), timeOnly = false): string {
  if (place) return long ? "When I get home" : "Home";
  if (!due) return "";
  const [day, time] = due.split("T");
  if (timeOnly && time) return time;
  const d = new Date(`${day}T00:00`), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000);
  const name = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff > 1 && diff < 7 ? WEEKDAYS[d.getDay()].slice(0, 1).toUpperCase() + WEEKDAYS[d.getDay()].slice(1, 3)
    : `${SHORT[d.getMonth()]} ${d.getDate()}${d.getFullYear() === now.getFullYear() ? "" : `, ${d.getFullYear()}`}`;
  return time ? `${name} ${time}` : name;
}

export function whenDone(at: number, now = new Date()): string {
  const d = new Date(at * 1000), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  return diff === 0 ? "Today" : diff === 1 ? "Yesterday" : `${SHORT[d.getMonth()]} ${d.getDate()}`;
}
