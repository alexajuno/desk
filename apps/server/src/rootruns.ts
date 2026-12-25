import * as db from "./db.ts";

export interface RootRun { id: string; at: number; user: string; command: string; exit: number | null }

const listeners = new Set<(session: string) => void>();
export const onChange = (fn: (session: string) => void) => { listeners.add(fn); };
const tell = (rows: { session: string }[]) => { for (const { session } of rows) for (const fn of listeners) fn(session); };

export async function add(session: string, { id, at, user, command, folder, exit }: RootRun & { folder: string | null }) {
  tell((await db.sql().query<{ session: string }>(
    `insert into root_runs (id, session, at, "user", command, folder, exit) values ($1, $2, $3, $4, $5, $6, $7)
      on conflict (id) do update set command = excluded.command returning session`,
    [id, session, at, user, command, folder, exit],
  )).rows);
}

export async function ended(id: string, exit: number) {
  tell((await db.sql().query<{ session: string }>("update root_runs set exit = $2 where id = $1 returning session", [id, exit])).rows);
}

export const of = async (session: string): Promise<RootRun[]> =>
  (await db.sql().query<RootRun>(`select id, at, "user", command, exit from root_runs where session = $1 order by at, id`, [session])).rows;
