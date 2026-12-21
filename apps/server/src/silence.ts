import * as activity from "./activity.ts";
import * as chats from "./chats.ts";
import * as github from "./github.ts";
import * as inbox from "./inbox.ts";
import * as store from "./issues.ts";
import { isThread } from "./links.ts";
import type { Issue } from "./issues.ts";
import * as jira from "./jira.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";

const EVERY = 10 * 60_000;
const FIRST = 60_000;
export const SILENT = 24 * 3600;

export interface Standing {
  state: string;
  due: string | null;
  lands: boolean;
  subIssuesOpen: boolean;
  working: boolean;
  unread: boolean;
  asked: boolean;
  last: number | null;
}

export const settled = (s: Standing, now = Date.now() / 1000): boolean =>
  s.state === "running" && !s.due && !s.lands && !s.subIssuesOpen && !s.working && !s.unread && !s.asked && s.last !== null && now - s.last >= SILENT;

export const asks = (text: string | null | undefined): boolean => /\?/.test((text ?? "").trim().split(/\n\s*\n/).at(-1) ?? "");

export async function threadOpen(thread: string): Promise<boolean> {
  try {
    if (thread.startsWith("jira:")) return (await jira.summaryOf(thread.slice("jira:".length))).category !== "done";
    return ["open", "draft"].includes((await github.summaryOf(thread)).state);
  } catch {
    return true;
  }
}

function standingOf(i: Issue, all: Map<string, Issue>, unread: Set<string>, busy: Set<string>): { standing: Standing; threads: string[] } {
  const on = chats.everyOfIssue(i.slug).filter((c) => !c.deleted), mine = on.filter((c) => !c.lead);
  const times = on.flatMap((c) => [turns.ended(c.session), turns.prompted(c.session), inbox.readAt(c.session)]).filter((t): t is number => t !== null);
  return {
    standing: {
      state: i.state, due: i.due, lands: Boolean(i.lands),
      subIssuesOpen: store.descendants(all, i.slug).some((slug) => !store.CLOSED.has(all.get(slug)!.state)),
      working: on.some((c) => turns.working(c.session) || busy.has(c.session)),
      unread: mine.some((c) => unread.has(c.session)),
      asked: false,
      last: times.length ? Math.max(...times, Number(i.updated ?? 0)) : null,
    },
    threads: [...new Set([...on.flatMap((c) => c.threads ?? []), ...(i.links ?? []).filter(isThread)])],
  };
}

export async function round(open = threadOpen): Promise<string[]> {
  if (!turns.reports()) return [];
  const all = await store.loadAll(), closed: string[] = [];
  const unread = inbox.unreadSessions(), busy = new Set(turns.open().filter((r) => r.tasks).map((r) => r.id));
  for (const i of all.values()) {
    if (i.state !== "running") continue;
    const { standing, threads } = standingOf(i, all, unread, busy);
    if (!settled(standing)) continue;
    if (chats.everyOfIssue(i.slug).some((c) => !c.deleted && !c.lead && asks(transcript.turnOf(c.session)?.text))) continue;
    let held = false;
    for (const thread of threads) if ((held = await open(thread))) break;
    if (held) continue;
    const now = await store.load(i.slug), again = standingOf(now, await store.loadAll(), inbox.unreadSessions(), busy);
    if (settled(again.standing) && (await activity.as("desk", () => store.move(now, { state: "done" })))) closed.push(i.slug);
  }
  return closed;
}

export async function reopen(session: string): Promise<boolean> {
  const chat = chats.agentChatOf(session);
  if (!chat?.issue || chat.lead || !(await store.exists(chat.issue))) return false;
  const i = await store.load(chat.issue);
  return i.state === "done" && activity.as("desk", () => store.move(i, { state: "running" }));
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

function look() {
  if (busy) return;
  busy = true;
  void round().then((closed) => { if (closed.length) console.log(`desk closed ${closed.length} issues quiet for a day: ${closed.join(", ")}`); })
    .catch((error) => console.error(`silence: ${(error as Error).message}`)).finally(() => { busy = false; });
}

export function start() {
  timer = setInterval(look, EVERY);
  setTimeout(look, FIRST).unref();
}

export function stop() {
  if (timer) clearInterval(timer);
}
