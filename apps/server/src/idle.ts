import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import * as store from "./issues.ts";
import * as turns from "./turns.ts";

const EVERY = 60_000;
export const WARM = 55 * 60;
export const COOLING = 58 * 60;

const rested = new Map<string, number>();

const inWindow = (ended: number | null, now: number): ended is number => ended !== null && now - ended >= WARM && now - ended < COOLING;

export const due = ({ working, ended, tokens }: agents.Quiet, now = Date.now() / 1000) => !working && inWindow(ended, now) && tokens > agents.OVER;

export const comesBack = ({ lead, agent, deleted, state }: Pick<chats.Chat, "lead" | "agent" | "deleted" | "state">): boolean =>
  !deleted && !lead && !agent && !store.CLOSED.has(state);

export function restedAt(session: string): number | null {
  const at = rested.get(session);
  return at !== undefined && at === turns.ended(session) ? at * 1000 : null;
}

export async function round() {
  for (const chat of chats.agentChats()) {
    const { session } = chat;
    if (!session || restedAt(session) !== null || !inWindow(turns.ended(session), Date.now() / 1000)) continue;
    if (!comesBack(chat)) continue;
    const quiet = await agents.quiet(session);
    if (!due(quiet)) continue;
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
