// desk's vocabulary, as the server's issues.ts defines it.
export type Status = State | "review" | "todo";
export type State = "backlog" | "running" | "waiting" | "landing" | "done" | "dropped";
export type Priority = "urgent" | "high" | "medium" | "low" | "none";

export const STATES: State[] = ["backlog", "running", "waiting", "landing", "done", "dropped"];
export const PRIORITIES: Priority[] = ["urgent", "high", "medium", "low", "none"];
export const CLOSED: State[] = ["done", "dropped"];

export const STATE_NAMES: Record<State, string> = {
  backlog: "Backlog", running: "In progress", waiting: "Waiting",
  landing: "Landing", done: "Done", dropped: "Dropped",
};
export const STATUS_NAMES: Record<Status, string> = { ...STATE_NAMES, review: "In review", todo: "Todo" };
export const PRIORITY_NAMES: Record<Priority, string> = {
  urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "No priority",
};

export type Field = "state" | "priority";
export const nameOf = (field: Field, value: string): string =>
  (field === "priority" ? PRIORITY_NAMES : STATE_NAMES)[value as never] ?? value;

// Vietnamese titles match without their marks: "viec" finds "việc".
export const KEY = "DESK";
export const ID = new RegExp(`^${KEY}-(\\d+)$`, "i");
export const MENTION = new RegExp(`\\b${KEY}-\\d+\\b`, "g");

export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();

// "Oct 16" for "2026-10-16T19:26:20", read as local time, as desk writes a short date (the server's when.ts, shortDate).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso.replace(" ", "T"));
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// An issue as the page JSON carries it (pages.ts, issueJson).
export interface IssueRow {
  slug: string;
  title: string;
  state: State;
  priority: Priority;
  parent: string | null;
  due: string | null; // a day, 2026-11-08, or with a time, 2026-11-08T20:00
  labels: Record<string, string>; // key: value, as project: desk (the server's labels.ts)
  folder: string | null;
  link: string | null;
  session: string | null;
  waiting_on: string | null;
  waiting_since: string | null;
  waiting_since_short: string;
  waited: string;
  created: string;
  created_short: string;
}

export interface TreeRow extends IssueRow {
  open: number;
  kids: TreeRow[];
}
