import * as chats from "./chats.ts";
import * as github from "./github.ts";
import * as inbox from "./inbox.ts";
import * as jira from "./jira.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";

const EVERY = 10 * 60_000;
const FIRST = 60_000;
export const SILENT = 24 * 3600;

export interface Standing {
  state: string;
  working: boolean;
  unread: boolean;
  asked: boolean;
  last: number | null;
}

export const settled = (s: Standing, now = Date.now() / 1000): boolean =>
  s.state === "running" && !s.working && !s.unread && !s.asked && s.last !== null && now - s.last >= SILENT;

export const asks = (text: string | null | undefined): boolean => /\?/.test((text ?? "").trim().split(/\n\s*\n/).at(-1) ?? "");

export async function threadOpen(thread: string): Promise<boolean> {
  if (thread.startsWith("slack:")) return false;
  try {
    if (thread.startsWith("jira:")) return (await jira.summaryOf(thread.slice("jira:".length))).category !== "done";
    return ["open", "draft"].includes((await github.summaryOf(thread)).state);
  } catch {
    return true;
  }
}

function standingOf(chat: chats.Chat, unread: Set<string>, busy: Set<string>): { standing: Standing; threads: string[] } {
  const on = [chat, ...chats.teammatesOf(chat.id)];
  const times = on.flatMap((c) => [turns.ended(c.session), turns.prompted(c.session), inbox.readAt(c.session)]).filter((t): t is number => t !== null);
  return {
    standing: {
      state: chat.state,
      working: on.some((c) => turns.working(c.session) || busy.has(c.session)),
      unread: unread.has(chat.session),
      asked: false,
      last: times.length ? Math.max(...times, Date.parse(chat.updated ?? chat.created) / 1000) : null,
    },
    threads: [...new Set(on.flatMap((c) => c.threads ?? []))],
  };
}

export async function round(open = threadOpen): Promise<string[]> {
  if (!turns.reports()) return [];
  const closed: string[] = [], busy = new Set(turns.open().filter((r) => r.tasks).map((r) => r.id));
  const quiet = (chat: chats.Chat) => !chat.deleted && settled(standingOf(chat, inbox.unreadSessions(), busy).standing);
  for (const chat of chats.agentChats()) {
    if (chat.state !== "running" || chat.lead || !quiet(chat) || asks(transcript.turnOf(chat.session)?.text)) continue;
    let held = false;
    for (const thread of standingOf(chat, new Set(), busy).threads) if ((held = await open(thread))) break;
    if (held || !quiet(chats.load(chat.id))) continue;
    await chats.setState(chat.id, "done");
    closed.push(chat.id);
  }
  return closed;
}

// The user wrote in the chat.
export async function reopen(session: string): Promise<boolean> {
  const chat = chats.agentChatOf(session);
  if (!chat || chat.lead || !["done", "waiting"].includes(chat.state)) return false;
  await chats.setState(chat.id, "running");
  return true;
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

function look() {
  if (busy) return;
  busy = true;
  void round().then((closed) => { if (closed.length) console.log(`rein closed ${closed.length} chats quiet for a day: ${closed.join(", ")}`); })
    .catch((error) => console.error(`silence: ${(error as Error).message}`)).finally(() => { busy = false; });
}

export function start() {
  timer = setInterval(look, EVERY);
  setTimeout(look, FIRST).unref();
}

export function stop() {
  if (timer) clearInterval(timer);
}
