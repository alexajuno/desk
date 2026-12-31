// What each of desk's pages shows, as data for the app (apps/web), from the same rules the Python's app.py kept: the
// Inbox, the sidebar, and every page's JSON.
// Dates come formatted as the old pages formatted them.
import * as settings from "./settings.ts";
import * as changes from "./changes.ts";
import * as chats from "./chats.ts";
import { sql } from "./db.ts";
import * as github from "./github.ts";
import * as idle from "./idle.ts";
import * as inbox from "./inbox.ts";
import * as jira from "./jira.ts";
import { urlOf } from "./links.ts";
import * as live_ from "./live.ts";
import * as pins from "./pins.ts";
import * as roster from "./roster.ts";
import { markRanges } from "./search.ts";
import * as sessions from "./sessions.ts";
import * as threads from "./threads.ts";
import * as turns from "./turns.ts";
import * as waits from "./waits.ts";
import { shortDate, shortDateTime } from "./when.ts";

import { HttpError } from "./httperror.ts";
import { ofSession } from "./owners.ts";
export { HttpError };

// The sessions asking you to allow a tool now. Only a running session can ask, and the host is the one that knows.
const asking = turns.asking;

// --- the sessions, for the Inbox and the sidebar's Chats ------------------------------------------------------------------

// Every chat desk keeps, each session once: desk's own, an agent's, a bare one, an automation's run, the one that moved
// last first. A chat the user deleted is left out (chats.ts, remove).
function held(): chats.Chat[] {
  const found: chats.Chat[] = [], had = new Set<string>();
  for (const chat of chats.agentChats()) {
    if (!chat.session || chat.lead || chat.deleted || had.has(chat.session)) continue;
    had.add(chat.session);
    found.push(chat);
  }
  return found;
}

// The read a reply's row starts with as the inbox table first fills, from when the user last read the session before
// it (seen.json; a chat with one of the user's agents, or a bare one, kept it in its own file until 19 Oct, and began
// unread): null when the reply came after that and after the user last wrote in it. A script's chat starts that way.
function readBefore(chat: chats.Chat, replied: number, marks: ReturnType<typeof inbox.before>): number | null {
  const to = marks.sessions[chat.session] ?? (chat.agent || chat.bare ? chat.seen ?? 0 : chat.state === "running" ? 0 : marks.since);
  const wrote = turns.prompted(chat.session) ?? 0; // none in a script's chat until the user answers
  return replied > to && wrote <= replied ? null : Math.max(to, wrote, replied);
}

// What a session's unread reply reads as, by where its chat stands: one closed while you were away tells you so. An
// agent's chat only says that it replied, or wrote first.
function replyWhy(chat: chats.Chat): string {
  if (!chat.agent && ["done", "dropped", "waiting"].includes(chat.state)) return chat.state;
  return turns.prompted(chat.session) ? "replied" : "wrote";
}

// What each reason for being in the Inbox reads as, in a row's second line, after "Chat" or the agent's name.
const NOTICES: Record<string, string> = {
  replied: "replied: your turn", wrote: "wrote to you", "waiting for you": "is waiting for you",
  done: "replied: it is done", dropped: "replied: it was dropped", waiting: "replied: it is waiting",
};

// A chat's title: the user's own, Claude Code's, or the user's first words, or who sent it the message it began with.
const chatTitle = (chat: chats.Chat) =>
  sessions.chatTitleOf(chat.session) || (chat.from ? `From ${chat.from}` : chat.agent ?? "New chat");

// The Inbox (inbox.ts): a row for each session that did something for you, whatever its status: "inbox is now
// somewhat when a session needs my attention rather than issue based anymore" (the user, 19 Oct). It waits on you while
// the session asks to allow a tool, and else says the session's last reply, by where its chat stands now. What each row
// says now goes to the table, and the rows the Inbox lists come back, newest first, with the one open now (keep).
export async function notifications(keep = ""): Promise<inbox.Row[]> {
  const asks = await asking();
  const marks = inbox.filling() ? inbox.before() : null, now = Date.now() / 1000;
  const wanted: inbox.Want[] = [];
  for (const chat of held()) {
    const { session } = chat, replied = turns.replied(session), waits = asks.has(session);
    if (!waits && !replied) continue;
    const why = waits ? "waiting for you" : replyWhy(chat);
    // A chat of an agent whose front matter says `desk-inbox: none` never makes a row, whoever started its turn, you
    // included: it stays in its chat ("i can't afford to take a look at all agents", the user, 12 Nov).
    if (chat.agent && roster.find(chat.agent)?.inbox === "none") continue;
    wanted.push({
      id: session, slug: chat.id, issue: false, session, title: chatTitle(chat), agent: chat.agent ?? null, why, says: NOTICES[why], kind: "needs",
      waits, at: waits ? null : replied, looked: live_.watching(session) ? now : turns.prompted(session) ?? 0,
      seed: marks && !waits ? readBefore(chat, replied!, marks) : null,
    });
  }
  await inbox.take(wanted);
  return inbox.listed(keep);
}

// The Inbox's rows, newest first, as /api/inbox lists them, each named by who: its agent, or "Chat".
export const inboxRows = async () => (await notifications()).map((r) => ({
  slug: r.slug, title: r.title, why: r.why, says: r.says, url: `/inbox?i=${encodeURIComponent(r.slug)}`, unread: r.read === null,
  who: r.agent ?? "Chat",
}));

const LOOKUP_MS = 4000;
const FRESH_MS = 5 * 60_000;
const FAILED_MS = 60_000;
type Summary = Record<string, unknown>;
interface Looked { at: number; ok: boolean; value: Summary }
const looked = new Map<string, Looked>();
const refreshing = new Map<string, Promise<Summary | null>>();
const summaryName = (id: string) => `thread summary ${id}`;

async function stored(id: string): Promise<Looked | undefined> {
  try {
    const r = await sql().query<{ value: string }>("select value from meta where name = $1", [summaryName(id)]);
    if (!r.rows[0]) return undefined;
    const { at, value } = JSON.parse(r.rows[0].value) as { at: number; value: Summary };
    return { at, ok: true, value };
  } catch {
    return undefined;
  }
}

async function summaryOf(id: string, source: string, name: string) {
  if (source === "jira") return jira.summaryOf(name);
  if (source === "github") return github.summaryOf(id);
  throw new Error(`desk cannot read ${source}'s threads`);
}

function refresh(id: string, source: string, name: string): Promise<Summary | null> {
  const going = refreshing.get(id);
  if (going) return going;
  const ask = summaryOf(id, source, name).then((answer) => {
    const value = answer as unknown as Summary;
    const at = Date.now();
    looked.set(id, { at, ok: true, value });
    void sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [summaryName(id), JSON.stringify({ at, value })]).catch(() => {});
    return value;
  }, () => {
    looked.set(id, { at: Date.now(), ok: false, value: looked.get(id)?.value ?? {} });
    return null;
  }).finally(() => refreshing.delete(id));
  refreshing.set(id, ask);
  return ask;
}

async function lookup(id: string, source: string, name: string): Promise<Summary> {
  let hit = looked.get(id);
  if (!hit) {
    hit = await stored(id);
    if (hit && !looked.has(id)) looked.set(id, hit);
    else hit = looked.get(id) ?? hit;
  }
  if (hit) {
    const age = Date.now() - hit.at;
    if (age >= (hit.ok ? FRESH_MS : FAILED_MS)) void refresh(id, source, name);
    if (Object.keys(hit.value).length || age < FAILED_MS) return hit.value;
  }
  const timer = new Promise<null>((done) => setTimeout(() => done(null), LOOKUP_MS).unref());
  const value = await Promise.race([refresh(id, source, name), timer]);
  if (value) return value;
  looked.set(id, { at: Date.now(), ok: false, value: hit?.value ?? {} });
  return hit?.value ?? {};
}

const GROUP_OF: Record<string, string> = { jira: "issue", github: "pr", slack: "slack" };

async function threadRow(id: string, chat: chats.Chat | null) {
  const source = id.slice(0, id.indexOf(":"));
  const name = source === "github" ? github.nameOf(id) : id.slice(source.length + 1);
  const info = await lookup(id, source, name);
  return { id, chat: chat?.id ?? null, source, name, group: GROUP_OF[source], ...info, url: urlOf(id) };
}

async function followRow({ link, name }: waits.Follow) {
  const id = await threads.idOf(link, false).catch(() => null);
  return id ? { ...(await threadRow(id, null)), url: link } : { id: link, chat: null, source: "slack", name, group: GROUP_OF.slack, url: link };
}

export async function waitsOf(session: string) {
  const { follows, wakes } = waits.of(session);
  return { follows: await Promise.all(follows.map(followRow)), wakes };
}

// The sidebar's Pinned and Chats, each session with its status and whether it works now; the app adds whether it
// said something you have not read, from the Inbox's rows. Pinned holds the sessions the user pinned, in the order pinned (pins.ts).
// Chats holds the rest still in hand, the newest made first, which neither a turn nor opening one changes (12 Nov, "chats
// are jumping"; 17 Nov, opening a chat pushed it on top: "just... don't do it", the user), with no cap: a chat in progress
// or waiting, and any other for a day after it last moved, or while it works or holds a reply you have not read. "it drops
// the issue instantly, but i still wanna read the report of chatting a bit longer" (the user, 21 Oct). A chat
// nobody wrote in has nothing to show.
const IN_HAND = new Set(["running", "waiting"]);
const DAY = 24 * 3600 * 1000;

function chatsNow() {
  const table = sessions.refresh();
  const moved = (c: chats.Chat) => idle.restedAt(c.session) ?? Math.max(chats.movedAt(c), (table.get(c.session)?.moved ?? 0) * 1000);
  const created = (c: chats.Chat) => Date.parse(c.created) || 0;
  const row = (c: chats.Chat) => ({
    session: c.session, title: chatTitle(c), state: c.state,
    working: turns.running(c.session),
    // when it last moved, in ms, for Chats' Ordering by Last active
    active: Math.max(moved(c), created(c)),
    // when it began, the order Chats lists them in, at the row's right end as an issue's date is
    created_short: shortDateTime(c.created),
    ...(c.agent ? { agent: c.agent } : {}),
  });
  const bySession = new Map(held().filter((c) => table.has(c.session)).map((c) => [c.session, c]));
  const pinned = pins.all().filter((s) => bySession.has(s)), unread = inbox.unreadSessions();
  const inHand = (c: chats.Chat) => IN_HAND.has(c.state) || Date.now() - moved(c) < DAY || turns.running(c.session) || unread.has(c.session);
  return {
    pinned: pinned.map((s) => row(bySession.get(s)!)),
    chats: [...bySession.values()].filter((c) => !pinned.includes(c.session) && inHand(c)).sort((a, b) => created(b) - created(a)).map(row),
  };
}

// The sessions working now, for the bar's Sessions item, each by the title the sidebar gives it, with when the user last
// wrote to it, in seconds. The host closes an idle one within a couple of minutes (host.ts, IDLE_CLOSE), so idle ones
// are not listed: "i find maybe this idle listing is redundant" (the user, 29 Nov).
function workingNow() {
  const bySession = new Map(held().map((c) => [c.session, c]));
  const leadOf = (session: string) => { const lead = chats.agentChatOf(session)?.lead; return lead ? chats.found(lead)?.session ?? null : session; };
  const shown = new Set(turns.open().map((r) => leadOf(r.id)).filter((s): s is string => s !== null && turns.running(s)));
  return [...shown].map((session) => {
    const chat = bySession.get(session);
    const turn = turns.working(session) || Boolean(chat && chats.teammatesOf(chat.id).some((m) => turns.working(m.session)));
    return { session, title: chat ? chatTitle(chat) : sessions.titleOf(session), since: turns.prompted(session), turn };
  });
}

// --- the pages ---------------------------------------------------------------------------------------------------------

// The sidebar's parts that no table the app holds says: sync.ts sends it to the app whenever it changed. The app works
// out the rest from the rows it holds, the Inbox's count and its dots from the Inbox's rows (inbox.ts).
export async function framePage() {
  await notifications(); // writes what the Inbox's rows say now
  return {
    ...chatsNow(),
    sessions: workingNow(),
    dictates: Boolean(settings.value("voice.command")),
  };
}

export async function changesPage(session: string, pick: { change?: string; from?: string; to?: string }) {
  const owner = await ofSession(session);
  if (pick.change) return changes.range(owner, pick.change, pick.from ?? "", pick.to ?? "");
  return { changes: await changes.read(owner) };
}

export const anyChangePage = async (session: string) => ({ any: await changes.any(await ofSession(session)) });

export const changedFilePage = async (session: string, change: string, blob: string) => changes.file(await ofSession(session), change, blob);

// An agent's page (/agent/<name>): who it is, its chats, the one at work first and then the one that moved
// last: "i also need to be able to jump to any session/agent chat to check and learn how is it doing" (the user, 12 Nov).
export async function agentPage(name: string) {
  const agent = roster.find(name);
  if (!agent) throw new HttpError(404, `No agent ${name} in ~/.claude/agents.`);
  const table = sessions.refresh(), unread = inbox.unreadSessions();
  const moved = (c: chats.Chat) => idle.restedAt(c.session) ?? Math.max(chats.movedAt(c), (table.get(c.session)?.moved ?? 0) * 1000);
  const mine = held().filter((c) => c.agent === name)
    .sort((a, b) => Number(turns.running(b.session)) - Number(turns.running(a.session)) || moved(b) - moved(a));
  return {
    name, description: agent.description, inbox: agent.inbox ?? "all",
    chats: mine.map((c) => ({ session: c.session, title: chatTitle(c), working: turns.running(c.session),
      unread: unread.has(c.session), moved_short: moved(c) ? shortDate(new Date(moved(c)).toISOString()) : "" })),
  };
}

// What the Inbox's ⋯ menu, U and Backspace do (/api/inbox/read and /api/inbox/delete): rows read or unread, or deleted,
// by their ids. With none given, every row the Inbox may list: read marks the unread ones, and delete with onlyRead
// only those already read, as Linear's Delete all read.
export function markRows(act: "read" | "unread" | "delete", ids: string[] | null, onlyRead = false) {
  const every = inbox.shown().filter((r) => (act === "read" ? r.read === null : !onlyRead || r.read !== null));
  return inbox.mark(act, ids ?? every.map((r) => r.id));
}

// Search's hits, as its box lists them, and how many it found: the best 5 beside what the box can do, or with kind the
// first 100.
export async function searchPage(q: string, kind = "") {
  const chats = await sessions.search(q, /\S/.test(q) ? (kind ? 100 : 5) : 0);
  return { kinds: [{ kind: "chats", count: chats.count, hits: chats.hits.map((c) => ({ kind: "chat", key: `chat/${c.id}`, session: c.id,
    title: markRanges(c.title, c.marks), snippet: c.sub ? markRanges(c.sub, c.subMarks) : "", folder: c.folder, age: c.age, state: c.state })) }] };
}
