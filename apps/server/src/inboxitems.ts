import { sql } from "./db.ts";

export interface InboxAction {
  title: string;
  path: string;
  body: unknown;
  done?: { title: string; body: string };
}

export interface InboxItem {
  id: string;
  title: string;
  says: string;
  at: number;
  ends?: number | null;
  settled: boolean;
  actions: InboxAction[];
}

interface Shown extends InboxItem {
  owner: string;
  page: string;
  agent: string;
}

const KEPT = "inbox items";
const shown = new Map<string, Shown>();

export async function load() {
  const kept = (await sql().query<{ value: string }>("select value from meta where name = $1", [KEPT])).rows[0]?.value;
  for (const item of kept ? (JSON.parse(kept) as Shown[]) : []) shown.set(item.page, item);
}

const keep = () => sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [KEPT, JSON.stringify(all())]);

export const all = () => [...shown.values()];
export const rowOf = (item: Shown) => `${item.page}:${item.id}`;
export const ofRow = (row: string) => all().find((i) => rowOf(i) === row);

export async function put(item: Shown): Promise<boolean> {
  if (JSON.stringify(shown.get(item.page)) === JSON.stringify(item)) return false;
  shown.set(item.page, item);
  await keep();
  return true;
}

export async function take(page: string): Promise<boolean> {
  if (!shown.delete(page)) return false;
  await keep();
  return true;
}

export async function drop(owner: string) {
  for (const i of all()) if (i.owner === owner) await take(i.page);
}
