import type { Labels } from "./labels.ts";
import * as periods from "./periods.ts";

const HOUR = 9;

export interface Alarm {
  at: number;
  why: "due soon" | "due now" | "overdue";
  says: (now: Date) => string;
}

export function alarms(due: string | null, labels: Labels | null = null): Alarm[] {
  const p = periods.period(due);
  if (!p) return [];
  const morning = (days: number) => new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + days, HOUR).getTime() / 1000;
  const time = p.at ? ` at ${periods.clock(p.at)}` : "";
  const found: Alarm[] = [];
  if (!p.at || labels?.kind !== "todo")
    found.push({ at: morning(-1), why: "due soon", says: (now) => `Due ${now.toDateString() === p.start.toDateString() ? "today" : "tomorrow"}${time}` });
  if (p.at) found.push({ at: p.at.getTime() / 1000, why: "due now", says: () => `Due${time}` });
  found.push({ at: morning(1), why: "overdue", says: () => `Overdue since ${periods.label(due)}` });
  return found;
}
