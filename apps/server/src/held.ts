import * as hosted from "./hosted.ts";
import { ACCOUNT_SWITCHED, fill, HANDED, SUBAGENTS_HELD } from "./prompts.ts";
import type { Task } from "./streamed.ts";
import { isAgy, waitsOnClaude } from "./transcript.ts";
import * as turns from "./turns.ts";

const SECOND_LOOK = 3_000;

let round = 0;

function note(session: string, tasks: Task[]): string {
  const subagents = tasks.filter((t) => t.kind === "local_agent" && waitsOnClaude(session, t.id)).map((t) => `${t.id} (${t.description})`).join(", ");
  return fill(HANDED, { who: "account switch", note: ACCOUNT_SWITCHED + (subagents && `\n${fill(SUBAGENTS_HELD, { subagents })}`) });
}

async function wakeOne(row: hosted.HostRow, woken: Set<string>): Promise<string | null> {
  try {
    const { status, tasks } = await hosted.live(row.id);
    if (status?.kind !== "limit") return null;
    if (row.working && !turns.working(row.id) && !tasks.length) await hosted.interrupt(row.id);
    else await hosted.send(row.id, note(row.id, tasks), undefined, true);
    woken.add(row.id);
    return row.id;
  } catch (error) {
    console.error(`rein: waking ${row.id}, held by a usage limit`, error);
    return null;
  }
}

async function look(woken: Set<string>): Promise<string[]> {
  const rows = (await hosted.sessions(true)).filter((r) => (r.working || r.tasks) && !woken.has(r.id) && !isAgy(r.id));
  return (await Promise.all(rows.map((r) => wakeOne(r, woken)))).filter((id) => id !== null);
}

export async function wake(again = SECOND_LOOK): Promise<string[]> {
  const mine = ++round, woken = new Set<string>();
  const first = await look(woken);
  setTimeout(() => { if (mine === round) void look(woken).catch((error) => console.error("rein: looking again for chats held by a usage limit", error)); }, again).unref();
  return first;
}
