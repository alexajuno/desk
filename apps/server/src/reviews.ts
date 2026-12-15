import * as db from "./db.ts";
import { sql } from "./db.ts";
import { editsOf, sinceOf, type FileDiff } from "./diff.ts";

// A deleted file has no blob; its tick holds while it stays deleted.
const GONE = "gone";

export type Tick = { path: string; old: string | null; blob: string | null };

export const ticksOf = async (change: string): Promise<Tick[]> =>
  (await sql().query<Tick>("select path, old, blob from reviewed where change = $1", [change])).rows;

export async function tick(change: string, { path, old, blob }: Tick, on: boolean) {
  await db.write(async (tx) => {
    await tx.query("delete from reviewed where change = $1 and path = $2", [change, path]);
    if (on) await tx.query("insert into reviewed (change, path, old, blob, at) values ($1, $2, $3, $4, $5)", [change, path, old, blob, Date.now() / 1000]);
  });
}

export async function weigh(cwd: string, ticks: Tick[], files: FileDiff[]): Promise<{ files: FileDiff[]; reviewed: Record<string, string> }> {
  const reviewed: Record<string, string> = {}, by = new Map(ticks.map((t) => [t.path, t]));
  const out = await Promise.all(files.map(async (f) => {
    const t = by.get(f.path) ?? (f.was ? by.get(f.was) : undefined);
    if (!t) return f;
    if (t.blob === (f.blob ?? null) || (await sameEdits(cwd, t, f))) reviewed[f.path] = f.blob ?? GONE;
    else if (t.blob && f.blob) {
      const since = await sinceOf(cwd, t.blob, f);
      if (since) {
        reviewed[f.path] = t.blob;
        return { ...f, since };
      }
    }
    return f;
  }));
  return { files: out, reviewed };
}

async function sameEdits(cwd: string, t: Tick, f: FileDiff): Promise<boolean> {
  if (!t.old || !t.blob || !f.old || !f.blob || t.old === f.old) return false;
  const then = await editsOf(cwd, t.old, t.blob);
  return then !== null && then === (await editsOf(cwd, f.old, f.blob));
}
