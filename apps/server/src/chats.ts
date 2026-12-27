// desk's chats (first ported from desk/chats.py): each a Claude Code session in desk's session panel, which desk gives
// no prompt of its own, so it runs on the user's CLAUDE.md, rules and skills. A chat on an issue works it: one files its
// issue with its id or its session's (POST /api/issues), which makes the chat's session the issue's session, and desk
// then moves the chat into the issue's folder, so that Claude Code loads that folder's CLAUDE.md, rules, skills, agents
// and settings.
//
// A chat may instead be one of the user's own agents' (roster.ts): it runs as that agent, from the home folder, and files
// no issue.
//
// A chat is a row of the chats table, which the app holds (db.ts): "you should find whatever represent state, should
// be in db" (the user, 19 Oct). Until then it was a JSON file in DESK_DATA/chats/.
import { existsSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import * as activity from "./activity.ts";
import * as agents from "./agents.ts";
import { DATA_DIR, expand, HOME, PORT, tilde } from "./config.ts";
import * as db from "./db.ts";
import type { Db } from "./db.ts";
import * as hosted from "./hosted.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as models from "./models.ts";
import { fill, HANDED } from "./prompts.ts";
import type { Agent } from "./roster.ts";
import * as transcripts from "./transcript.ts";
import * as turns from "./turns.ts";

export interface Chat {
  id: string;
  kind?: string;
  title: string;
  created: string;
  updated?: string;
  session: string;
  issue?: string;
  folder?: string;
  cwd?: string;
  agent?: string; // the agent the chat is with, by name; none for desk's own
  bare?: boolean;
  named?: string; // the title the user gave it, or its automation's, over Claude Code's
  autotitle?: string; // the first-line title desk filed its issue under before Claude Code named the chat (retitle)
  from?: string; // the script whose message started it (push)
  automation?: string; // the automation whose run it was, by slug, while desk ran automations (until 11 Nov)
  threads?: string[]; // the threads it follows (follow): the one it started on, and any attached since
  unsubscribed?: string[]; // those of its threads whose new messages wait rather than wake it (setSubscribed)
  seen?: number; // when the user last opened it, in seconds; the sidebar's Chats sat in this order until 17 Nov. Until 19 Oct the Inbox's read, which its table keeps since (inbox.ts)
  deleted?: string; // when the user deleted it (remove)
  lead?: string;
  teammate?: string;
}

export class NoChat extends Error {}

const CHAT_ID = /^[a-z0-9-]{1,80}$/;

// --- the chats, kept ---------------------------------------------------------------------------------------------
// desk alone writes a chat's row (save), and never removes one, so the rows are read once, at start, and kept: a new
// chat is appended, a saved one replaced. "chat should be append and it's just there. no need to read all files at once
// for that" (the user, 18 Oct): every sidebar rebuild used to read all of them five times. When each last moved is kept
// beside it: its transcript's last write at start, then each turn starting or ending.

let kept: Map<string, Chat> | null = null; // by id
const bySession = new Map<string, Chat>();
const lastMoved = new Map<string, number>(); // by id, in ms

const followListeners = new Set<() => void>();
let followsChanged: ReturnType<typeof setTimeout> | null = null;
const SETTLE = 200;

export function onFollows(listener: () => void) {
  followListeners.add(listener);
  return () => void followListeners.delete(listener);
}

const followsAs = (c: Chat | undefined) => JSON.stringify([c?.threads ?? [], c?.unsubscribed ?? [], Boolean(c?.deleted)]);

function keep(chats: Map<string, Chat>, chat: Chat) {
  byIssue = null;
  const was = chats.get(chat.id);
  if (chats === kept && followsAs(was) !== followsAs(chat)) followsChanged ??= setTimeout(() => {
    followsChanged = null;
    for (const listener of followListeners) listener();
  }, SETTLE);
  if (was && was.session !== chat.session) bySession.delete(was.session);
  chats.set(chat.id, chat);
  if (chat.session) bySession.set(chat.session, chat);
}

export function all(): Map<string, Chat> {
  if (!kept) throw new Error("The chats are not read in yet.");
  return kept;
}

const ofSession = (session: string) => (all(), bySession.get(session));

// Each issue's chat, by slug: the newest agent chat on it, out of sight or not, since a chat that takes an issue over
// from one sitting idle is newer. An issue holds no session of its own since 29 Oct: its chat does, and says which
// issue it works ("many chats to one issue. so... read chat's issue is correct?", the user). Made again after a change.
let byIssue: Map<string, Chat> | null = null;

function chatsByIssue(): Map<string, Chat> {
  if (byIssue) return byIssue;
  const made = new Map<string, Chat>();
  for (const chat of all().values()) {
    if (!chat.issue || chat.lead || !KINDS.has(chat.kind ?? "")) continue;
    const had = made.get(chat.issue);
    if (!had || had.created < chat.created) made.set(chat.issue, chat);
  }
  return (byIssue = made);
}

// The session of the issue's chat, or null when it has none.
export const sessionOfIssue = (slug: string): string | null => chatsByIssue().get(slug)?.session ?? null;

// Every desk chat that works the issue, the newest and the ones before it.
export const allOfIssue = (slug: string): Chat[] => [...all().values()].filter((c) => c.issue === slug && !c.lead && KINDS.has(c.kind ?? ""));

export const everyOfIssue = (slug: string): Chat[] => [...all().values()].filter((c) => c.issue === slug && KINDS.has(c.kind ?? ""));

// The issue the session's chat works, or null.
export const issueOfSession = (session: string | null | undefined): string | null => (session ? ofSession(session)?.issue ?? null : null);

// A copy to change and save(): the kept one changes only by save.
// A chat by its desk id or by its session's, which Claude Code gives every session's Bash as $CLAUDE_CODE_SESSION_ID: the
// desk skill files a plain chat's issue with it (16 Nov).
export function found(id: string): Chat | null {
  const chat = (CHAT_ID.test(id) ? all().get(id) : undefined) ?? ofSession(id);
  return chat ? structuredClone(chat) : null;
}

export function load(id: string): Chat {
  const chat = CHAT_ID.test(id) ? all().get(id) : undefined;
  if (!chat) throw new NoChat("No such chat");
  return structuredClone(chat);
}

// A turn of this session started or ended now, as the session host told desk (turns.ts).
export function moved(session: string) {
  const chat = ofSession(session);
  if (chat) lastMoved.set(chat.id, Date.now());
}

// The user opened the session's chat now. An agent working in a chat is not that.
export async function opened(session: string) {
  const chat = ofSession(session);
  if (!chat) return;
  const next = load(chat.id);
  next.seen = Date.now() / 1000;
  await save(next);
}

// When the chat last moved, in ms.
export const movedAt = (chat: Chat) => lastMoved.get(chat.id) ?? 0;

const now = () => store.now();

// --- the table -------------------------------------------------------------------------------------------------------

const COLUMNS = ["id", "kind", "title", "created", "updated", "session", "issue", "folder", "cwd", "agent", "bare", "named", "from", "automation", "threads", "unsubscribed", "seen", "deleted", "lead", "teammate"] as const;

const UPSERT = `insert into chats (${COLUMNS.map((c) => `"${c}"`).join(", ")})
  values (${COLUMNS.map((_, n) => `$${n + 1}`).join(", ")})
  on conflict (id) do update set ${COLUMNS.slice(1).map((c) => `"${c}" = excluded."${c}"`).join(", ")}`;

async function put(tx: Db, chat: Chat) {
  const value = (c: (typeof COLUMNS)[number]) => (c === "bare" ? Boolean(chat[c]) : c === "threads" || c === "unsubscribed" ? (chat[c]?.length ? chat[c] : null) : (chat[c] ?? null));
  await tx.query(UPSERT, COLUMNS.map(value));
}

// The chat a row holds, with the fields it leaves empty left out.
function chatOf(row: Record<string, unknown>): Chat {
  const { bare, auto: _, noted: __, labels: ___, ...columns } = row; // auto: Auto in the composer, which left on 15 Nov; noted: an agent's word on its turn, and labels: the pool's, which nothing asks for
  const chat = Object.fromEntries(Object.entries(columns).filter(([, v]) => v !== null)) as unknown as Chat;
  return { ...chat, ...(bare ? { bare: true } : {}) };
}

// Write the chat, and what more writes with it, as one write. The chat is kept before it commits, so the frame the apps
// are sent once it does holds it.
// An issue's new slug, which a new title gave it (issues.ts, follow): its chat follows, in the same write.
store.onRename(async (tx, from, to) => {
  const chats = all();
  for (const chat of [...chats.values()].filter((c) => c.issue === from)) {
    const copy = { ...structuredClone(chat), issue: to };
    await put(tx, copy);
    keep(chats, copy);
  }
});

export async function save(chat: Chat, more?: (tx: Db) => Promise<unknown>) {
  const chats = all(), fresh = !chats.has(chat.id);
  chat.updated = now();
  const copy = structuredClone(chat);
  await db.write(async (tx) => {
    await more?.(tx);
    await put(tx, copy);
    keep(chats, copy);
  });
  if (fresh) lastMoved.set(chat.id, Date.now());
}

// At start: every row is read, then kept. Until 8 Nov desk also read in the chats' files from before the table (19
// Oct), which nothing writes any more.
export async function readIn() {
  const read = new Map<string, Chat>();
  for (const row of (await db.sql().query<Record<string, unknown>>("select * from chats")).rows) {
    const chat = chatOf(row);
    keep(read, chat);
    const file = transcripts.pathAsListed(chat.session);
    lastMoved.set(chat.id, file ? statSync(file).mtimeMs : Date.parse(chat.created));
  }
  kept = read;
}

export const exists = (id: string) => CHAT_ID.test(id) && all().has(id);

// The chat becomes the issue's session: the issue, as the caller set it, and the chat are saved as one write, and the
// chat runs in the issue's folder from then on (move). An issue the chat files in the backlog has no folder yet, so the
// chat stays where it runs.
// The chat working the issue holds its threads, so it takes those of the issue's chats before it.
export async function bind(chat: Chat, i: Issue) {
  const was = runsIn(chat);
  chat.issue = i.slug;
  delete chat.deleted; // a chat at work is in sight
  chat.folder = chat.cwd = i.folder ? resolve(agents.workdir(i)) : was;
  const earlier = [...all().values()].filter((c) => c.id !== chat.id && !c.lead && c.issue === i.slug);
  const before = earlier.flatMap((c) => c.threads ?? []), off = earlier.flatMap((c) => c.unsubscribed ?? []);
  if (before.length) chat.threads = [...new Set([...(chat.threads ?? []), ...before])];
  if (off.length) chat.unsubscribed = [...new Set([...(chat.unsubscribed ?? []), ...off])];
  takeLinks(chat, i);
  await save(chat, async (tx) => {
    await store.saveIn(tx, i);
    await takeFrom(tx, chat);
  });
  if (!same(chat.cwd, was)) await move(chat.session, chat.cwd);
}

function takeLinks(chat: Chat, i: Issue): boolean {
  const free = (i.links ?? []).filter((link) => {
    const other = follower(link);
    return !other || other.id === chat.id || other.issue === i.slug;
  });
  if (!free.length) return false;
  chat.threads = [...new Set([...(chat.threads ?? []), ...free])];
  const rest = i.links!.filter((link) => !free.includes(link));
  i.links = rest.length ? rest : null;
  return true;
}

// --- the chats ---------------------------------------------------------------------------------------------------
// A chat is a session in the host (host.ts). Chats from before the panel (kind "window") ran in Claude Code's daemon,
// shown in a floating kitty window; the host resumes one as any other.

const KINDS = new Set(["panel", "window"]);

// How the host starts the chat's session again: where it runs, and on the model and effort picked for it, if any
// (models.ts). One desk starts for an issue, a thread or an agent has the pick it started on; a chat the user opens has
// none, and runs on what Claude Code itself gives it, as their `claude` does.
export function hostOptions(chat: Chat, cwd = runsIn(chat)): hosted.StartOptions {
  const picked = models.pickOf(chat.session);
  if (chat.agent) return { id: chat.session, resume: true, cwd, agent: chat.agent, settings: AGENT_SETTINGS, ...picked };
  const list = taskListOf(chat);
  return { id: chat.session, resume: true, cwd, ...picked, ...(chat.issue && { additionalDirectories: adds(cwd) }), ...(list && { env: { CLAUDE_CODE_TASK_LIST_ID: list } }) };
}

const taskListOf = (chat: Chat): string | undefined => (chat.lead ? kept?.get(chat.lead)?.session : undefined);

// A new chat, with no session running: its first message starts one, as what the message makes it (live.ts, send),
// under the id it has from now. Each New session makes its own: one nobody writes in shows in no list and stays, since
// reusing one can hand back another chat's folder and model, and removing one can take one being written.
export async function newChat(): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", title: "New chat", created: now(), session: randomUUID() };
  await save(chat);
  return chat;
}

const newId = () => `chat-${randomBytes(4).toString("hex")}`;

// A new chat on the issue, in its folder and bound to it from the start, which works on the message at once: Plan's,
// Start's, or another chat's handing work on. A chat works its one issue ("each guy handles one thing and communicate
// and tell the others to handle the rest", the user, 29 Oct).
//
// The chat is kept only once its session runs, seconds after the call, for the host. Until then the
// issue shows no chat, so a second call in that time joins the first rather than start another: on 5 Nov a second press
// of Start, 5.6 s after the first, gave an issue two chats, which wrote over each other's steps.
const starting = new Map<string, Promise<Chat>>();

export function onIssue(i: Issue, message: string, more: Partial<Chat> = {}, pick: models.Pick = {}): Promise<Chat> {
  const going = starting.get(i.slug);
  if (going) return going;
  const start = startOnIssue(i, message, more, pick).finally(() => starting.delete(i.slug));
  starting.set(i.slug, start);
  return start;
}

export const startingOn = (slug: string): Promise<unknown> | undefined => starting.get(slug)?.catch(() => null);

async function startOnIssue(i: Issue, message: string, more: Partial<Chat>, pick: models.Pick): Promise<Chat> {
  const folder = resolve(agents.workdir(i));
  const chat: Chat = { id: newId(), kind: "panel", title: i.title, created: now(), session: randomUUID(), issue: i.slug, folder, cwd: folder, ...more };
  if (pick.model || pick.effort) await models.keep(chat.session, pick);
  await hosted.start({ ...(hostOptions(chat)), message });
  const fresh = (await store.exists(i.slug)) ? await store.load(i.slug) : null;
  const took = fresh ? takeLinks(chat, fresh) : false;
  if (took) i.links = fresh!.links;
  await save(chat, took ? async (tx) => {
    await store.saveIn(tx, fresh!);
    await takeFrom(tx, chat);
  } : undefined);
  return chat;
}

// The issue's chat, as a copy to change.
export function ofIssue(slug: string): Chat | null {
  const chat = chatsByIssue().get(slug);
  return chat ? structuredClone(chat) : null;
}

// Work handed on to the issue's chat, by the chat that found it (sender) or by whoever calls: the issue's chat takes the
// note at once, or after its turn, and an issue with no chat gets one in its folder, on the note and then the issue. The
// pick (a worker on Sonnet, say) is the model and effort a chat started here runs on; a chat that exists keeps its own.
export async function handOn(i: Issue, note: string, sender: Chat | null, pick: models.Pick = {}): Promise<{ chat: Chat; started: boolean }> {
  const of = sender?.issue && (await store.exists(sender.issue)) ? (await store.load(sender.issue)).title : sender?.named || sender?.title;
  const who = (sender ? `the chat on “${of}”` : "another session").replace(/["<>\n]/g, " ");
  const handed = fill(HANDED, { who, note: note.trim() });
  await starting.get(i.slug)?.catch(() => {}); // the note is for the chat being started, and would be lost in joining it
  const chat = ofIssue(i.slug);
  if (chat) {
    await agents.tell(chat.session, handed);
    return { chat, started: false };
  }
  return { chat: await onIssue(i, `${handed}\n\n${agents.issueText(i)}`, sender ? { from: sender.id } : {}, pick), started: true };
}

export class NameTaken extends Error {}

const naming = new Set<string>();

export const teammatesOf = (lead: string): Chat[] => [...all().values()]
  .filter((c) => c.lead === lead && !c.deleted && KINDS.has(c.kind ?? ""))
  .sort((a, b) => a.created.localeCompare(b.created))
  .map((c) => structuredClone(c));

export async function addTeammate(lead: Chat, name: string, note: string, pick: models.Pick, folder: string): Promise<Chat> {
  const key = `${lead.id}:${name}`;
  if (naming.has(key) || teammatesOf(lead.id).some((c) => c.teammate === name)) throw new NameTaken(`There is a teammate called ${name} already.`);
  naming.add(key);
  try {
    const chat: Chat = { id: newId(), kind: "panel", title: name, created: now(), session: randomUUID(), issue: lead.issue, folder, cwd: folder, lead: lead.id, teammate: name };
    await models.keep(chat.session, pick);
    await hosted.start({ ...hostOptions(chat), message: fill(HANDED, { who: "the lead", note: note.trim() }) });
    await save(chat);
    return chat;
  } finally {
    naming.delete(key);
  }
}

export async function stopTeammate(chat: Chat) {
  await remove(chat.session, true);
  if (await hosted.holds(chat.session)) await hosted.close(chat.session).catch((error) => console.error(`desk: stopping ${chat.session}: ${error.message}`));
}

// --- chats with the user's agents ------------------------------------------------------------------------------------
// The user's words: "i would like a way to start psy from here, to talk about situation. psy = any agent" (18 Oct). A
// chat with an agent runs as `psy` runs it in a terminal: `claude --agent <name>` from the home folder, the output style
// at the default, the effort the agent names. Either side starts it: the user with @name, or a script (push).

const AGENT_SETTINGS = { outputStyle: "default" }; // as `psy` and bin/coach start theirs

// The agent's own model and effort, as its file names them; what it leaves out is Claude Code's to give, from the user's
// settings.json (models.ts).
const agentRuns = (agent: Agent): models.Pick => ({ ...(agent.model && { model: agent.model }), ...(agent.effort && { effort: agent.effort }) });

// A new chat with the agent, or a bare one with none, its session started in the host, with a first message when given
// one.
export async function agentChat(agent: Agent | null, message?: hosted.Content, more: Partial<Chat> = {}): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", ...(agent ? { agent: agent.name, title: agent.name } : { bare: true, title: "Chat" }), created: now(),
    session: randomUUID(), cwd: HOME, ...more };
  if (agent) await models.keep(chat.session, agentRuns(agent));
  await hosted.start({ ...(hostOptions(chat)), ...(message ? { message } : {}) });
  await save(chat);
  return chat;
}

// @name as the first words of a new chat: the chat, which nobody has written in yet, becomes the agent's. It runs from
// the home folder, or from the one picked in its composer (startIn).
export const becomeAgent = (chat: Chat, agent: Agent, message: hosted.Content, cwd = chat.cwd ?? HOME) =>
  startAs(chat, { agent: agent.name, title: agent.name, cwd }, { ...agentRuns(agent), ...models.pickOf(chat.session) }, message);

// Any other first message of a new chat: the chat becomes bare, in the folder picked for it, or the home folder.
export async function becomeBare(chat: Chat, message: hosted.Content) {
  await startAs(chat, { bare: true, cwd: chat.cwd ?? HOME }, null, message);
  await filed(chat, wordsOf(message));
}

async function filed(chat: Chat, words: string): Promise<boolean> {
  try {
    await fileFor(chat, words);
    return true;
  } catch (error) {
    console.error(`desk: filing ${chat.id}'s issue: ${(error as Error).message}`);
    delete chat.issue;
    return false;
  }
}

const wordsOf = (message: hosted.Content) =>
  typeof message === "string" ? message : message.flatMap((b) => (b.type === "text" ? [String(b.text)] : [])).join("\n");

// The composer's folder chip, before the first message: the chat runs there whatever its first message makes it, and
// nothing starts until then. The home folder, where it runs anyway, is no pick. "allowing me to select the dir in the
// beginning" (the user, 19 Oct).
export async function startIn(chat: Chat, folder: string) {
  if (same(folder, HOME)) delete chat.cwd;
  else chat.cwd = folder;
  await save(chat);
}

// A new chat's first message starts its session as what the message made it, with the message as typed, so the panel
// finds it in the transcript. When that session will not start, the chat stays as it was. A new chat from before 15 Nov
// holds desk's agent idle, which closes first.
async function startAs(chat: Chat, became: Partial<Chat>, runs: models.Pick | null, message: hosted.Content) {
  if (await hosted.holds(chat.session)) {
    await hosted.close(chat.session).catch(() => {});
  }
  const was = { ...chat };
  Object.assign(chat, became);
  try {
    await hosted.start({ ...(hostOptions(chat)), ...runs, message });
  } catch (error) {
    Object.assign(chat, was);
    throw error;
  }
  if (runs) await models.keep(chat.session, runs);
  await save(chat);
}

export const senderOf = (from: string) => from.replace(/["<>\n]/g, " ").trim().slice(0, 60) || "a script";

// A script's message for the user (POST /api/agents/<name>/say): a new chat with the agent, on the message. The panel
// shows it only as who sent it (transcript.ts, PUSH); the agent's reply is what the user reads.
export async function push(agent: Agent, text: string, from: string): Promise<Chat> {
  const who = senderOf(from);
  return agentChat(agent, fill(HANDED, { who, note: text.trim() }), { from: who });
}

export async function start(message: string, title: string, folder = HOME, threads: string[] = []): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", bare: true, title: "Chat", named: title, created: now(), session: randomUUID(),
    cwd: resolve(expand(folder)), ...(threads.length && { threads }) };
  await hosted.start({ ...(hostOptions(chat)), message });
  if (!(await filed(chat, title))) await save(chat, (tx) => takeFrom(tx, chat));
  return chat;
}

// --- the threads a chat follows --------------------------------------------------------------------------------------
// A chat follows the threads attached to it, with no end: "attach slack threads to a chat, and it'll follow that thread
// forever" (the user, 3 Nov), the attachment living on the chat, not on desk's copy of the messages, which goes after 14
// days (notices.ts). A thread is
// one chat's, since its messages go somewhere: attaching it moves it. A deleted chat follows none.

// The threads the chat follows now, of those attached to it.
export const follows = (chat: Chat): string[] => (chat.deleted ? [] : chat.threads ?? []);

// The chat following the thread, or null: the newest the thread is attached to, as one from before 3 Nov may share it.
export function follower(thread: string): Chat | null {
  const found = [...all().values()].filter((c) => c.threads?.includes(thread)).sort((a, b) => b.created.localeCompare(a.created))
    .find((c) => follows(c).includes(thread));
  return found ? structuredClone(found) : null;
}

// Every thread attached to a chat not deleted.
export const attached = (): Set<string> => new Set([...all().values()].filter((c) => !c.deleted).flatMap((c) => c.threads ?? []));

// One thread, one chat: the chat's threads leave every other chat they were attached to, in the chat's write. Gives
// those chats.
async function takeFrom(tx: Db, chat: Chat): Promise<Chat[]> {
  const mine = new Set(chat.threads ?? []);
  const others = [...all().values()].filter((c) => c.id !== chat.id && c.threads?.some((t) => mine.has(t))).map((c) => structuredClone(c));
  for (const other of others) {
    other.threads = other.threads!.filter((t) => !mine.has(t));
    other.unsubscribed = other.unsubscribed?.filter((t) => !mine.has(t));
    other.updated = now();
    await put(tx, other);
    keep(all(), other);
  }
  return others;
}

export class NotFollowed extends Error {}

// The thread attached to the chat, by its model's call (POST /api/chats/<id>/threads), from any chat it was attached to:
// gives the one that followed it, if any, for the model to tell the user.
export async function follow(id: string, thread: string): Promise<{ chat: Chat; from: Chat | null; filed: Issue | null }> {
  const chat = load(id), had = await follower(thread);
  if (!chat.threads?.includes(thread)) chat.threads = [...(chat.threads ?? []), thread];
  const filed = chat.bare && !chat.agent && !chat.issue && !chat.lead && !chat.deleted ? await fileFor(chat) : null;
  if (!filed) await save(chat, (tx) => takeFrom(tx, chat));
  return { chat, from: had && had.id !== chat.id ? had : null, filed };
}

export async function fileFor(chat: Chat, words = chat.title): Promise<Issue> {
  const { chatTitleOf } = await import("./sessions.ts");
  const named = chat.named || chatTitleOf(chat.session);
  const title = (named || words).trim().split("\n")[0].trim().slice(0, 120) || "New chat";
  if (!named) chat.autotitle = title;
  const folder = runsIn(chat), i = store.blank(await store.newSlug(title), title);
  const project = await projectIn(folder);
  Object.assign(i, { state: "running", folder: tilde(folder), labels: project ? { project } : null });
  await activity.as("desk", () => bind(chat, i));
  return i;
}

export async function retitle(session: string) {
  const chat = chatOfSession(session);
  if (!chat?.autotitle || !chat.issue) return;
  const { aiTitleOf } = await import("./sessions.ts");
  const title = aiTitleOf(session).trim().split("\n")[0].trim().slice(0, 120);
  if (!title) return;
  const i = await store.load(chat.issue);
  const { autotitle } = chat;
  delete chat.autotitle;
  await save(chat);
  if (i.title !== autotitle || title === i.title) return;
  i.title = title;
  await activity.as("desk", () => store.save(i));
}

export function watchTitles() {
  const run = (session: string) => retitle(session).catch((error) => console.error(`desk: retitling ${session}: ${error.message}`));
  turns.onChange((_sessions, ended) => {
    for (const session of ended) {
      void run(session);
      setTimeout(() => void run(session), 5000).unref();
    }
  });
}

async function projectIn(folder: string): Promise<string | null> {
  const counts = new Map<string, number>();
  if (same(folder, HOME)) return null;
  for (const i of (await store.loadAll()).values()) {
    const project = i.labels?.project;
    if (project && i.folder && same(i.folder, folder)) counts.set(project, (counts.get(project) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export const filedNote = (i: Issue, thread: string) =>
  `desk filed ${store.idOf(i)}, “${i.title}”, as this chat’s issue when it followed ${thread}: http://127.0.0.1:${PORT}/issue/${store.idOf(i)}`;

// The thread let go of, by its model's call (DELETE /api/chats/<id>/threads), on the user's word: its next message goes
// through the firewall to a row of its own again.
export async function letGo(id: string, thread: string): Promise<Chat> {
  const chat = load(id);
  if (!chat.threads?.includes(thread)) throw new NotFollowed(`This chat does not follow ${thread}. It follows ${chat.threads?.join(", ") || "none"}.`);
  chat.threads = chat.threads.filter((t) => t !== thread);
  chat.unsubscribed = chat.unsubscribed?.filter((t) => t !== thread);
  await save(chat);
  return chat;
}

// The switch on a thread in its issue's details, the user's alone (issues/Threads.tsx): an unsubscribed thread stays attached, as it is
// still that chat's thread, and its new messages wait, waking nothing (wakes.ts, round), until the user subscribes again,
// when they wake the chat at once as one ("it's more like, toggle to unsubscribe", "if there are new messages that need
// to be see later on, i can toggle back", the user, 5 Nov).
export async function setSubscribed(id: string, thread: string, on: boolean): Promise<Chat> {
  const chat = load(id);
  if (!chat.threads?.includes(thread)) throw new NotFollowed(`This chat does not follow ${thread}. It follows ${chat.threads?.join(", ") || "none"}.`);
  const rest = (chat.unsubscribed ?? []).filter((t) => t !== thread);
  chat.unsubscribed = on ? rest : [...rest, thread];
  await save(chat);
  return chat;
}

// An issue coming to Done or Dropped switches off every thread its chats follow, since one still expecting messages
// belongs in Waiting ("at done status, the issue also toggle all chat", "if we intended to take more msg, it should have
// been in wait status", the user, 5 Nov); reopening it switches them on, which gives its chat what waited. Switching one
// back on while the issue stays closed holds, since only the issue's move changes them.
function subscribeAll(tx: Db, slugs: string[], closed: boolean) {
  const mine = [...all().values()].filter((c) => c.issue && slugs.includes(c.issue) && c.threads?.length).map((c) => structuredClone(c));
  return Promise.all(mine.map(async (chat) => {
    chat.unsubscribed = closed ? [...chat.threads!] : [];
    chat.updated = now();
    await put(tx, chat);
    keep(all(), chat);
  }));
}
store.onTurn(async (tx, slugs, closed) => { await subscribeAll(tx, slugs, closed); });

// Once: the issues closed before 5 Nov, so that their threads stop waking their chats too.
export async function unsubscribeClosed(): Promise<void> {
  await db.write(async (tx) => {
    if ((await tx.query("select 1 from meta where name = 'closed issues unsubscribed'")).rows.length) return;
    const closed = (await tx.query<{ slug: string }>("select slug from issues where state in ('done', 'dropped')")).rows.map((r) => r.slug);
    await subscribeAll(tx, closed, true);
    await tx.query("insert into meta values ('closed issues unsubscribed', $1)", [new Date().toISOString()]);
  });
}

// The user's own title for the chat, or none to give it back Claude Code's. "Rename by hand" (the user, 18 Oct).
export async function rename(session: string, title: string) {
  const chat = agentChatOf(session);
  if (!chat) throw new NoChat("No such chat");
  if (title) chat.named = title;
  else delete chat.named;
  await save(chat);
}

// The title the user gave the session's chat, if any.
export const namedOf = (session: string) => ofSession(session)?.named ?? "";

// The states of an issue being worked: its chat shows though deleted, and Delete is refused, since the issue's questions
// and its review reach you through it. Drop the issue instead.
export const AT_WORK = new Set(["running", "waiting", "landing"]);

export class AtWork extends Error {}

// Delete in a chat's menu, or its Undo: the chat goes out of sight, from the sidebar, the Inbox and the corner's history
// (pages.ts, sessions.ts), and comes back. Its row and its transcript stay. "some chats were started for testing and not
// meant to be displayed... maybe we don't need to clean up locally but just removing out of sight is better" (the user,
// 25 Oct). A chat's issue still in the backlog is the chat's own, so it is dropped with it, and named in the answer: Undo
// sends it back as dropped, and puts it back in the backlog if it is still dropped. Nothing is kept for it ("we just need a button of
// reverse, no new column pls", the user, 8 Nov).
export async function remove(session: string, deleted: boolean, dropped?: string): Promise<{ dropped?: string }> {
  const chat = agentChatOf(session);
  if (!chat) throw new NoChat("No such chat");
  if (chat.lead) {
    if (deleted) chat.deleted = now();
    else delete chat.deleted;
    await save(chat);
    return {};
  }
  const i = chat.issue && (await store.exists(chat.issue)) ? await store.load(chat.issue) : null;
  // An older chat on an issue at work, which its newest replaced, lets the issue go, as bind's does, so that it can leave
  // the sidebar; the issue's own chat can't be deleted from under it.
  if (deleted && i && AT_WORK.has(i.state) && sessionOfIssue(i.slug) !== session) delete chat.issue;
  else if (deleted && i && AT_WORK.has(i.state)) throw new AtWork(`Its issue is ${{ running: "in progress" }[i.state] ?? i.state}: drop the issue instead.`);
  let moves = false;
  if (deleted) {
    chat.deleted = now();
    if (i?.state === "backlog") {
      i.state = "dropped";
      moves = true;
    }
  } else {
    delete chat.deleted;
    if (i && dropped === i.slug && i.state === "dropped") {
      i.state = "backlog";
      moves = true;
    }
  }
  await save(chat, moves ? (tx) => store.saveIn(tx, i!) : undefined);
  return deleted && moves ? { dropped: i!.slug } : {};
}

// A chat nobody has written in yet: no issue, no turn, and no transcript, which its session writes from its first message.
// A missing transcript alone says nothing, since Claude Code deletes old ones (cleanupPeriodDays). One desk started on a thread or a run has its message, though its transcript may not be written yet.
export const empty = (chat: Chat) => !chat.issue && !chat.agent && !chat.bare && !chat.threads?.length && !chat.automation && !turns.talked(chat.session) && !transcripts.pathOf(chat.session);

// Every chat as kept, to read, not to change: load() gives one to change.
const chats = (): Chat[] => [...all().values()];

// The agent chat whose session this is, if any, as a copy to change.
// Any chat whose session this is.
export const chatOfSession = (session: string): Chat | null => structuredClone(ofSession(session) ?? null);

export function agentChatOf(session: string | null | undefined): Chat | null {
  const chat = session ? ofSession(session) : undefined;
  return chat && KINDS.has(chat.kind ?? "") ? structuredClone(chat) : null;
}

// The folder the chat's session runs in: the home folder, as a terminal's, until it moves.
export const runsIn = (chat: Chat) => chat.cwd || HOME;

// The folder a chat's session runs in, when the session is a chat's.
export async function sessionRunsIn(session: string | null | undefined): Promise<string | null> {
  const chat = session ? ofSession(session) : undefined;
  return chat ? runsIn(chat) : null;
}

// The agent chats, the one that moved last first, as kept: to read, not to change.
export function agentChats(): Chat[] {
  return chats().filter((c) => KINDS.has(c.kind ?? "")).sort((a, b) => (lastMoved.get(b.id) ?? 0) - (lastMoved.get(a.id) ?? 0));
}

export const latest = (): Chat | undefined => agentChats().find((c) => !c.deleted && !c.lead && transcripts.pathAsListed(c.session));

// --- moving a chat -------------------------------------------------------------------------------------------------
// A chat's session loads the folder it runs in, and only that one, so once it binds to an issue in another folder, or
// asks to move (moveTo), it runs there from its next start, and the host ends a process running now once its turn ends.

export function same(a: string, b: string): boolean {
  const real = (p: string) => { const full = resolve(p.startsWith("~") ? join(HOME, p.slice(1)) : p); try { return realpathSync(full); } catch { return full; } };
  return real(a) === real(b);
}

// Desk's data folder, which holds the issues' files, for a chat that runs elsewhere.
const adds = (cwd: string) => (same(DATA_DIR, cwd) || !existsSync(DATA_DIR) ? [] : [DATA_DIR]);

// The chat's session asked to move (api.ts). An issue's folder is where its chat works, so the issue goes with its chat.
export async function moveTo(chat: Chat, folder: string) {
  if (chat.issue) {
    const i = await store.load(chat.issue);
    i.folder = folder;
    return bind(chat, i);
  }
  const was = runsIn(chat);
  chat.folder = chat.cwd = resolve(expand(folder));
  await save(chat);
  if (!same(chat.cwd, was)) await move(chat.session, chat.cwd);
}

// The host refuses while a task runs in the background, which would end with the process: the move then waits for the
// process to end idle, once the task has.
async function move(session: string, cwd: string) {
  if (await hosted.holds(session)) await hosted.move(session, cwd).catch((error) => console.error(`desk: moving ${session}: ${error.message}`));
}
