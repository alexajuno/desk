import { basename, dirname } from "node:path";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { HOME } from "./config.ts";
import * as db from "./db.ts";
import { sql, type Db } from "./db.ts";
import type { Pull } from "./github.ts";
import { HttpError } from "./httperror.ts";
import * as store from "./issues.ts";

export interface Row {
  id: string;
  owner: string;
  repo: string;
  name: string;
  branch: string | null;
  base: string;
  fork: string | null;
  trunk: string | null;
  tip: string | null;
  commits: string[] | null;
  pr: Pull | null;
  landed: number | null;
  by: string;
  removed: number | null;
}

export type Owner = { id: string; chats: chats.Chat[]; sessions: string[]; folders: string[]; lead: string };

export const asRow = (r: Record<string, unknown>): Row => {
  const n = (v: unknown) => (v == null ? null : Number(v));
  return { ...(r as unknown as Row), landed: n(r.landed), removed: n(r.removed) };
};

export const cwdOf = (repo: string) => (basename(repo) === ".git" ? dirname(repo) : repo);

async function ownerIs(id: string, working: chats.Chat[], lead: string): Promise<Owner> {
  const ids = new Set(working.map((c) => c.id));
  const all = [...working, ...[...chats.all().values()].filter((c) => c.lead && ids.has(c.lead) && !ids.has(c.id))];
  const issue = (await store.exists(id)) ? await store.load(id) : null;
  const folders = [...(issue?.folder ? [agents.workdir(issue)] : []), ...all.flatMap((c) => [c.cwd, c.folder]).filter((f): f is string => Boolean(f))];
  return { id, chats: all, sessions: [...new Set(all.map((c) => c.session))], folders: [...new Set(folders)].filter((f) => f !== HOME), lead };
}

export async function ofIssue(slug: string): Promise<Owner> {
  const all = chats.everyOfIssue(slug);
  return ownerIs(slug, all, chats.sessionOfIssue(slug) ?? all[0]?.session ?? "");
}

export async function ofSession(session: string): Promise<Owner> {
  const own = chats.found(session), chat = own?.lead ? chats.found(own.lead) ?? own : own;
  if (!chat) return { id: session, chats: [], sessions: [session], folders: [], lead: session };
  return chat.issue ? ofIssue(chat.issue) : ownerIs(chat.id, [chat], chat.session);
}

export async function ofOwner(id: string): Promise<Owner> {
  return (await store.exists(id)) ? ofIssue(id) : ofSession(id);
}

store.onRename(async (tx, from, to) => void (await tx.query("update changes set owner = $2 where owner = $1", [from, to])));

export const rowsOf = async (owner: string, q: Db = sql()): Promise<Row[]> =>
  (await q.query<Record<string, unknown>>("select * from changes where owner = $1 order by rowid", [owner])).rows.map(asRow);

export async function adopt(o: Owner) {
  const ids = o.chats.map((c) => c.id).filter((id) => id !== o.id);
  if (!ids.length || !(await sql().query("select 1 from changes where owner = any($1) limit 1", [ids])).rows.length) return;
  await db.write(async (tx) => {
    for (const from of ids) for (const r of await rowsOf(from, tx)) {
      const had = (await rowsOf(o.id, tx)).find((h) => h.repo === r.repo && h.branch === r.branch);
      if (!had) {
        await tx.query("update changes set owner = $2 where id = $1", [r.id, o.id]);
        continue;
      }
      await tx.query("update diff_threads set change = $2 where change = $1", [r.id, had.id]);
      await tx.query("update or replace reviewed set change = $2 where change = $1", [r.id, had.id]);
      await tx.query("delete from changes where id = $1", [r.id]);
    }
  });
}

export const listed = (rows: Row[]) => rows.filter((r) => !r.removed && !(r.by === "rein" && r.branch && !r.pr && rows.some((o) => o.repo === r.repo && o.pr?.base === r.branch)));

export async function rowIn(o: Owner, id: string): Promise<{ row: Row; rows: Row[] }> {
  const rows = listed(await rowsOf(o.id)), row = rows.find((r) => r.id === id);
  if (!row) throw new HttpError(404, `No change ${id} here.`);
  return { row, rows };
}
