// What the user read of an issue's Changes, as Linear's Diff view keeps it: each file ticked Reviewed, and the newest
// commit Changes showed, from which Since you last looked starts (step 1, 11 Nov). A file is ticked by its blob, git's
// id for it as the diff leaves it, so a later step that changes it unticks it with no write: its new blob has no tick.
import * as db from "./db.ts";
import { sql } from "./db.ts";
import * as store from "./issues.ts";

// A deleted file has no blob; its tick holds while it stays deleted.
const GONE = "gone";

// An issue's new slug, which a new title gave it (issues.ts, follow): what was read of it follows, in the same write.
store.onRename(async (tx, from, to) => {
  await tx.query("update reviewed set issue = $2 where issue = $1", [from, to]);
  await tx.query("update changes_seen set issue = $2 where issue = $1", [from, to]);
});

// The files ticked on the issue, each as path and blob, joined by a NUL.
export async function ticked(issue: string): Promise<string[]> {
  const rows = (await sql().query<{ path: string; blob: string }>("select path, blob from reviewed where issue = $1", [issue])).rows;
  return rows.map((r) => `${r.path}\0${r.blob}`);
}

export async function tick(issue: string, path: string, blob: string | null, on: boolean) {
  await db.write(async (tx) => {
    if (on) await tx.query("insert into reviewed (issue, path, blob) values ($1, $2, $3) on conflict do nothing", [issue, path, blob || GONE]);
    else await tx.query("delete from reviewed where issue = $1 and path = $2 and blob = $3", [issue, path, blob || GONE]);
  });
}

export async function seen(issue: string): Promise<string | null> {
  return (await sql().query<{ seen: string }>("select seen from changes_seen where issue = $1", [issue])).rows[0]?.seen ?? null;
}

export async function see(issue: string, commit: string) {
  await db.write(async (tx) => {
    await tx.query("insert into changes_seen (issue, seen) values ($1, $2) on conflict (issue) do update set seen = excluded.seen", [issue, commit]);
  });
}
