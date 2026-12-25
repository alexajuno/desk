import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import * as store from "./issues.ts";
import * as lasting from "./lasting.ts";
import * as settings from "./settings.ts";
import * as turns from "./turns.ts";

const EVERY = 60_000;
export const WARM = 55 * 60;
export const COOLING = 58 * 60;
export const KEPT_OVER = 60_000;

const rested = new Map<string, number>();

const inWindow = (ended: number | null, now: number): ended is number => ended !== null && now - ended >= WARM && now - ended < COOLING;

export const due = ({ working, ended, tokens }: agents.Quiet, now = Date.now() / 1000, over = agents.OVER) => !working && inWindow(ended, now) && tokens > over;

export function comesBack({ issue, lead, agent, deleted }: Pick<chats.Chat, "issue" | "lead" | "agent" | "deleted">, state: string | null): boolean {
  if (deleted || lead) return false;
  return issue && state ? !store.CLOSED.has(state) : !agent || lasting.kept(agent);
}

export function restedAt(session: string): number | null {
  const at = rested.get(session);
  return at !== undefined && at === turns.ended(session) ? at * 1000 : null;
}

export async function round() {
  const on = settings.load().harness_compact_quiet;
  for (const chat of chats.agentChats()) {
    const { session, issue } = chat;
    if (!on && !lasting.kept(chat.agent)) continue;
    if (!session || restedAt(session) !== null || !inWindow(turns.ended(session), Date.now() / 1000)) continue;
    if (!comesBack(chat, issue ? (await store.load(issue).catch(() => null))?.state ?? null : null)) continue;
    const quiet = await agents.quiet(session);
    if (!due(quiet, Date.now() / 1000, lasting.kept(chat.agent) ? KEPT_OVER : agents.OVER)) continue;
    try {
      if (await agents.compact(session)) rested.set(session, quiet.ended!);
    } catch (error) {
      console.error(`idle: compacting ${session}, ${(error as Error).message}`);
    }
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

export function start() {
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void round().catch((error) => console.error(`idle: ${(error as Error).message}`)).finally(() => { busy = false; });
  }, EVERY);
}

export function stop() {
  if (timer) clearInterval(timer);
}
