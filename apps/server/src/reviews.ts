// What the user read of a session's Changes, as Linear's Diff view keeps it: each file ticked Reviewed, and the newest
// commit Changes showed, from which Since you last looked starts (step 1, 11 Nov). A file is ticked by its blob, git's
// id for it as the diff leaves it, so a later change to it unticks it with no write: its new blob has no tick.
import * as db from "./db.ts";
import { sql } from "./db.ts";

// A deleted file has no blob; its tick holds while it stays deleted.
const GONE = "gone";

// The files ticked on the session, each as path and blob, joined by a NUL.
export async function ticked(session: string): Promise<string[]> {
  const rows = (await sql().query<{ path: string; blob: string }>("select path, blob from reviewed where session = $1", [session])).rows;
  return rows.map((r) => `${r.path}\0${r.blob}`);
}

export async function tick(session: string, path: string, blob: string | null, on: boolean) {
  await db.write(async (tx) => {
    if (on) await tx.query("insert into reviewed (session, path, blob) values ($1, $2, $3) on conflict do nothing", [session, path, blob || GONE]);
    else await tx.query("delete from reviewed where session = $1 and path = $2 and blob = $3", [session, path, blob || GONE]);
  });
}

export async function seen(session: string): Promise<string | null> {
  return (await sql().query<{ seen: string }>("select seen from changes_seen where session = $1", [session])).rows[0]?.seen ?? null;
}

export async function see(session: string, commit: string) {
  await db.write(async (tx) => {
    await tx.query("insert into changes_seen (session, seen) values ($1, $2) on conflict (session) do update set seen = excluded.seen", [session, commit]);
  });
}
