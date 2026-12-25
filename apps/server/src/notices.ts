// What comes in from the threads chats follow, each message a notice with a verdict: now (it pops up), later (it waits in
// the Inbox, unread) or dropped. desk is the user's notification center: "a layer in desk handles noti filtering, that
// only when sth worth notified about that it pops up and carry it on with me" (the user, 2 Nov; the desk issue "desk as
// my notification center"). The connectors write a notice as it comes. Only a thread a chat follows has any: its notice
// goes to that chat, which judges it knowing the issue, as now, later or noted (nothing for the user), once desk wakes it
// with the thread's new messages (wakes.ts). The Inbox shows the newest notice judged now or later on the chat's row
// (pages.ts, withNews).
//
// What a rule drops at the door (an edit, a join, a reaction) is never written. A notice is kept KEEP_DAYS. The app
// holds the Inbox's rows, not these: it asks for a thread's notices when one is opened.
import { sql } from "./db.ts";

export type Verdict = "now" | "later" | "dropped" | "noted"; // noted: a chat's, for a message with nothing for the user

export interface Notice {
  id: string;
  source: "jira" | "github" | "slack";
  thread: string;
  place: string;
  who: string;
  text: string;
  link: string;
  at: number; // seconds
  verdict: Verdict | null;
  why: string;
  chat?: string | null; // the chat following its thread, which judges it (wakes.ts)
  wake?: string | null; // the wake that gave it to that chat
  mine?: boolean;
}

const KEEP_DAYS = 14;

const asNotice = (r: Record<string, unknown>): Notice => ({ ...(r as unknown as Notice), at: Number(r.at), mine: Boolean(r.mine) });

// What the Inbox hears when a notice gets its verdict, now or later: main.ts tells the apps, whose frame writes the
// Inbox's rows again (pages.ts).
let judged = () => {};
export const onJudged = (fn: () => void) => { judged = fn; };

// The chat following a thread, by id, or null: wakes.ts says, once it starts.
let followerOf: (thread: string) => Promise<string | null> = async () => null;
export const routeWith = (fn: typeof followerOf) => { followerOf = fn; };

let waiting = () => {};
export const onWaiting = (fn: () => void) => { waiting = fn; };

// A notice as it comes; one already written, as a socket's reconnect may send again, is left as it was. One in a thread
// a chat follows goes to the chat unjudged, whatever verdict a rule at the door gave it. True when new.
export async function add(n: Omit<Notice, "verdict" | "why"> & Partial<Pick<Notice, "verdict" | "why">>): Promise<boolean> {
  const chat = await followerOf(n.thread);
  const [verdict, why] = chat ? [null, ""] : [n.verdict ?? null, n.why ?? ""];
  const r = await sql().query(
    `insert into notices (id, source, thread, place, who, text, link, at, verdict, why, chat, mine) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (id) do nothing`,
    [n.id, n.source, n.thread, n.place, n.who, n.text, n.link, n.at, verdict, why, chat, Boolean(n.mine)]);
  const added = (r.affectedRows ?? 0) > 0;
  if (added && verdict) judged();
  if (added && chat) waiting();
  return added;
}

// The notices the Inbox shows: now or later, and a dropped one never. Only now pops up (store/inbox.ts).
const SHOWN = "verdict in ('now', 'later')";

// Each thread holding a notice the Inbox shows, by its newest such notice: one Inbox row each.
export async function threads(): Promise<Notice[]> {
  return (await sql().query<Record<string, unknown>>(`select * from (select *, row_number() over (partition by thread order by mine, at desc, id desc) as n
    from notices where ${SHOWN}) t where n = 1 order by thread`)).rows.map(asNotice);
}

// The notices waiting to wake the chat following their thread, oldest first.
export async function forChats(): Promise<Notice[]> {
  return (await sql().query<Record<string, unknown>>("select * from notices where chat is not null and wake is null and verdict is null order by at")).rows.map(asNotice);
}

// The notices given to a chat in a wake.
export async function carried(ids: string[], wake: string) {
  await sql().query("update notices set wake = $2 where id = any($1)", [ids, wake]);
}

// The notices a chat no longer follows: they have no Inbox row to go to (desk takes only what a chat follows), so they
// are dropped.
export async function drop(ids: string[]) {
  await sql().query("update notices set chat = null, verdict = 'dropped' where id = any($1) and wake is null", [ids]);
  judged();
}

export async function reroute(ids: string[], chat: string) {
  await sql().query("update notices set chat = $2 where id = any($1) and wake is null", [ids, chat]);
}

export async function readUpTo(thread: string, at: number) {
  await sql().query("update notices set chat = null, verdict = 'dropped' where thread = $1 and at <= $2 and chat is not null and wake is null and verdict is null", [thread, at]);
}

// The chat's verdict on the notices a wake carried, again each time it changes its mind.
export async function judgeWake(wake: string, verdict: Verdict, why: string) {
  await sql().query("update notices set verdict = $2, why = $3 where wake = $1", [wake, verdict, why]);
  judged();
}

// A thread's notices, oldest first, as its Inbox row opens them: all but the dropped ones, the ones still unjudged too.
export async function ofThread(thread: string): Promise<Notice[]> {
  return (await sql().query<Record<string, unknown>>(`select * from notices where thread = $1 and verdict is distinct from 'dropped'
    order by at`, [thread])).rows.map(asNotice);
}

// The thread a notice is in, by the notice's id, or null when desk never wrote it down or pruned it.
export async function threadOf(id: string): Promise<string | null> {
  return (await sql().query<{ thread: string }>("select thread from notices where id = $1", [id])).rows[0]?.thread ?? null;
}

export async function prune() {
  await sql().query("delete from notices where at < $1", [Date.now() / 1000 - KEEP_DAYS * 86400]);
}
