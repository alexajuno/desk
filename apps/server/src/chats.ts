// desk's agent (ported from desk/chats.py): a Claude Code session with desk's own skills, which files issues and works them itself,
// in desk's session panel. It starts in DESK_DATA and reaches desk through curl to its API. Work on an issue
// is done in the chat: the chat files its issue with its id or its session's (POST /api/issues), which makes the chat's session
// the issue's session, and desk then moves the chat into the issue's folder, so that Claude Code loads that folder's
// CLAUDE.md, rules, skills, agents and settings.
//
// A chat may instead be one of the user's own agents' (roster.ts): it runs as that agent, from the home folder, with no
// desk prompt, and files no issue. Or it may be bare, a Chat in the composer's chip: Claude Code as `claude` runs from
// the home folder, with no agent and no desk prompt, and it files no issue either.
//
// A chat is a row of the chats table, which the app holds (db.ts): "you should find whatever represent state, should
// be in db" (the user, 19 Oct). Until then it was a JSON file in DESK_DATA/chats/.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import * as agents from "./agents.ts";
import { DATA_DIR, expand, HOME, PORT, REPO } from "./config.ts";
import * as db from "./db.ts";
import type { Db } from "./db.ts";
import * as hosted from "./hosted.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as models from "./models.ts";
import * as pick from "./pick.ts";
import { run, sleep } from "./proc.ts";
import { fill, HANDED, HANDED_ON, HANDED_TODO, HANDED_TOLD, HANDED_WHERE, MOVED, MOVED_ISSUE, NOT_MOVED, ON_ISSUE, PROMPT, WINDOW_RULES, working } from "./prompts.ts";
import type { Agent } from "./roster.ts";
import * as settings from "./settings.ts";
import type { Effort } from "./settings.ts";
import * as transcripts from "./transcript.ts";
import * as turns from "./turns.ts";

const SKILL = join(REPO, "skills", "desk", "SKILL.md");
const SKILL_BASE = "http://127.0.0.1:8790"; // the address SKILL.md is written for; each chat swaps in its own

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
  bare?: boolean; // a Chat: no agent and no desk prompt
  named?: string; // the title the user gave it, or its automation's, over Claude Code's
  from?: string; // the script whose message started it (push)
  automation?: string; // the automation whose run it was, by slug, while desk ran automations (until 11 Nov)
  threads?: string[]; // the Slack threads, DMs and mail threads it follows (follow): the one it started on, and any attached since
  unsubscribed?: string[]; // those of its threads whose new messages wait rather than wake it (setSubscribed)
  seen?: number; // when the user last opened it, in seconds; the sidebar's Chats sat in this order until 17 Nov. Until 19 Oct the Inbox's read, which its table keeps since (inbox.ts)
  deleted?: string; // when the user deleted it (remove)
  noted?: number; // when its agent said, in seconds, that the turn a script's message started needs nothing of the user (noted)
  labels?: Record<string, string>; // labels the user or an agent put on it, which the pool's rules can match (setLabels)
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

function keep(chats: Map<string, Chat>, chat: Chat) {
  byIssue = null;
  const was = chats.get(chat.id);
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
    if (!chat.issue || !KINDS.has(chat.kind ?? "")) continue;
    const had = made.get(chat.issue);
    if (!had || had.created < chat.created) made.set(chat.issue, chat);
  }
  return (byIssue = made);
}

// The session of the issue's chat, or null when it has none.
export const sessionOfIssue = (slug: string): string | null => chatsByIssue().get(slug)?.session ?? null;

// Every desk chat that works the issue, the newest and the ones before it.
export const allOfIssue = (slug: string): Chat[] => [...all().values()].filter((c) => c.issue === slug && KINDS.has(c.kind ?? ""));

// The issue the session's chat works, or null.
export const issueOfSession = (session: string | null | undefined): string | null => (session ? ofSession(session)?.issue ?? null : null);

// A copy to change and save(): the kept one changes only by save.
// A chat by its desk id or by its session's, $DESK_SESSION, which every chat's session has and a plain chat knows
// of itself: the desk skill files a plain chat's issue with it (16 Nov).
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

const COLUMNS = ["id", "kind", "title", "created", "updated", "session", "issue", "folder", "cwd", "agent", "bare", "named", "from", "automation", "threads", "unsubscribed", "seen", "deleted", "noted", "labels"] as const;

const UPSERT = `insert into chats (${COLUMNS.map((c) => `"${c}"`).join(", ")})
  values (${COLUMNS.map((_, n) => `$${n + 1}`).join(", ")})
  on conflict (id) do update set ${COLUMNS.slice(1).map((c) => `"${c}" = excluded."${c}"`).join(", ")}`;

async function put(tx: Db, chat: Chat) {
  const value = (c: (typeof COLUMNS)[number]) => (c === "bare" ? Boolean(chat[c]) : c === "threads" || c === "unsubscribed" ? (chat[c]?.length ? chat[c] : null) : (chat[c] ?? null));
  await tx.query(UPSERT, COLUMNS.map(value));
}

// The chat a row holds, with the fields it leaves empty left out.
function chatOf(row: Record<string, unknown>): Chat {
  const { bare, auto: _, ...columns } = row; // auto: Auto in the composer, which left on 15 Nov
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
    const file = transcripts.pathOf(chat.session);
    lastMoved.set(chat.id, file ? statSync(file).mtimeMs : Date.parse(chat.created));
  }
  kept = read;
}

export const exists = (id: string) => CHAT_ID.test(id) && all().has(id);

// The chat as plain text, the user's words and the agent's replies in order, for a session's first prompt.
export function transcript(id: string): string {
  const names: Record<string, string> = { user: "The user", assistant: "desk's agent" };
  return [...said(load(id))].map(([who, text]) => `${names[who]}: ${text}`).join("\n\n");
}

// The chat becomes the issue's session: the issue, as the caller set it, and the chat are saved as one write. desk
// moves the chat into the issue's folder once its turn ends. An issue the chat files in the backlog has no folder yet, so the
// chat stays where it runs.
// The issue's earlier session, which the chat takes over, lets the issue go too when it is a chat of its own. The chat
// working the issue holds its threads, so it takes those of the issue's chats before it.
export async function bind(chat: Chat, i: Issue, base: string, previous: string | null = null) {
  chat.issue = i.slug;
  delete chat.deleted; // a chat at work is in sight
  chat.folder = i.folder ? resolve(agents.workdir(i)) : runsIn(chat);
  const found = previous ? agentChatOf(previous) : null, old = found?.issue === i.slug ? found : null;
  if (old) {
    delete old.issue;
    old.updated = now();
  }
  const earlier = [...all().values()].filter((c) => c.id !== chat.id && c.issue === i.slug);
  const before = earlier.flatMap((c) => c.threads ?? []), off = earlier.flatMap((c) => c.unsubscribed ?? []);
  if (before.length) chat.threads = [...new Set([...(chat.threads ?? []), ...before])];
  if (off.length) chat.unsubscribed = [...new Set([...(chat.unsubscribed ?? []), ...off])];
  await save(chat, async (tx) => {
    await store.saveIn(tx, i);
    if (old) {
      await put(tx, old);
      keep(all(), old);
    }
    await takeFrom(tx, chat);
  });
  setOff(chat, base);
}

// The agent's system prompt, given when the chat's session starts and when desk moves it, since Claude Code keeps the
// one it was started with.
export async function agentPrompt(chat: Chat, base: string): Promise<string> {
  const slug = chat.issue;
  // Only the calls nearly every chat makes, since every chat writes its prompt to the cache before it does anything: the
  // threads' and the stack's files only where they apply, and the rest (more.md) when a chat needs it. Work an issue is
  // for /desk, and this prompt says it already.
  const file = (name: string) => readFileSync(join(SKILL, "..", name), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  const parts = [file("SKILL.md").split(/^## Work an issue$/m)[0].trimEnd()];
  if (chat.threads?.length) parts.push(file("threads.md").replace(/^# desk: /m, "## "));
  if (chat.folder && existsSync(join(chat.folder.replace(/^~/, HOME), ".claude", "desk-stack.json"))) parts.push(file("stack.md").replace(/^# desk: /m, "## "));
  const reference = parts.join("\n\n").replace(/\]\((\w+\.md)\)/g, (_, f) => `](${join(SKILL, "..", f)})`).replaceAll(SKILL_BASE, base);
  const folder = slug && (await store.exists(slug)) ? store.folder(slug) : "~/.local/share/desk/issues/<slug>"; // a new chat has no issue when its prompt is written
  const rules = Object.fromEntries(Object.entries(WINDOW_RULES).map(([k, v]) => [k, fill(v, { base })]));
  const rules_of_work = slug ? working({ base, slug, drafts: store.drafts(slug), dir: folder }) : working({ base }); // skills/desk/working.md
  // A chat may run for days, and Claude Code gives it the date.
  let prompt = fill(PROMPT, { today: "the date your environment gives", day: "15 Oct", reference, chat: chat.id, working: rules_of_work, ...rules });
  if (slug) prompt += `\n\nThis chat works the issue /issue/${slug}, in ${chat.folder}.`;
  // The chat it took the issue on from, by a handoff or when that chat went on to other work: its conversation is there.
  const before = chat.from && exists(chat.from) ? all().get(chat.from)! : null, path = before && transcripts.pathOf(before.session);
  if (before && path) {
    const on = before.issue && (await store.exists(before.issue)) ? `the chat on “${(await store.load(before.issue)).title}”` : `the chat “${before.named || before.title}”`;
    prompt += ` It took the issue on from ${on}, whose whole conversation is in ${path}, for what the issue's document and your first message leave out.`;
  }
  else if (chat.cwd && !same(chat.cwd, DATA_DIR))
    prompt += `\n\nThe user started this chat in ${chat.cwd}, picked in its composer: when you accept its issue, that is its folder, unless the talk names another.`;
  return prompt;
}

// --- the chats ---------------------------------------------------------------------------------------------------
// A chat is a session in the host (host.ts), started in DESK_DATA with the agent's prompt. Chats from before the panel
// (kind "window") ran in Claude Code's daemon, shown in a floating kitty window; the host takes one in with its next
// message.

const KINDS = new Set(["panel", "window"]);
const BASE = `http://127.0.0.1:${PORT}`; // the address a chat reaches desk at, as SKILL.md's examples do

// The agent's settings: no permission prompts and no command barred, sudo included, as the user's own Claude Code runs
// (22 Oct: "remove all bans"). Its model and effort are the chat's pick (models.ts), and a new chat's those of
// Settings > Preferences.
const OPTIONS = { permissionMode: "bypassPermissions" } as const;

const runsOn = (chat: Chat) => {
  const { model, effort } = models.shown(chat.session, true);
  return { model, effort: effort as Effort };
};

// How the host starts the chat's session again: where it runs, with its prompt and settings.
export async function hostOptions(chat: Chat, cwd = runsIn(chat)): Promise<hosted.StartOptions> {
  if (chat.agent) return { id: chat.session, resume: true, cwd, agent: chat.agent, settings: AGENT_SETTINGS, ...OPTIONS, ...runsOn(chat) };
  if (chat.bare) return { id: chat.session, resume: true, cwd, ...OPTIONS, ...runsOn(chat) };
  return { id: chat.session, resume: true, cwd, ...OPTIONS, ...runsOn(chat), additionalDirectories: adds(cwd),
    append: await agentPrompt(chat, BASE) };
}

// A new chat, with no session running: its first message starts one, as what the message makes it (live.ts, send),
// under the id it has from now. Until 15 Nov it started desk's agent at once, idle, which a plain first message then
// closed to start a bare one, so each new chat took two of the pool's leases.
export async function newChat(): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", title: "New chat", created: now(), session: randomUUID() };
  // The chat keeps Preferences' model and effort when they change later. One waiting for its first message keeps
  // nothing yet while Haiku picks: no pick is what the chip shows as Auto model, and one the user makes stands
  // (pickFirst).
  const s = settings.load();
  if (!s.chat_pick) await models.keep(chat.session, { model: s.chat_model, effort: s.chat_effort });
  await save(chat);
  return chat;
}

// An empty chat reused for a new one (sessions.ts, newSession) starts again on Settings > Preferences, as a new chat
// would: it kept what it started on, so one made before Preferences changed still showed the old pick (2 Nov: Opus at
// extra high, with Preferences on medium).
export async function renew(chat: Chat): Promise<Chat> {
  const s = settings.load(), pick = models.pickOf(chat.session);
  if (pick.model !== s.chat_model || pick.effort !== s.chat_effort)
    await models.change(chat.session, { model: s.chat_model, effort: s.chat_effort }).catch((error) => console.error("desk: renewing a chat's model", error));
  if (s.chat_pick) await models.forget(chat.session);
  return chat;
}

const newId = () => `chat-${randomBytes(4).toString("hex")}`;

// What a chat starting on this message runs on: Haiku's pick (pick.ts), or Preferences with it turned off.
async function startsOn(session: string, text: string): Promise<models.Pick> {
  const s = settings.load(), base = { model: s.chat_model, effort: s.chat_effort };
  return s.chat_pick ? pick.judge(session, text, base) : base;
}

// A new chat's first message, typed in its panel, picks what it runs on before its first request, when nothing can be
// lost in the cache. A chip the user moved first stands: a chat with a pick of its own is theirs. A message sent while
// the pick runs waits on the same one, so that it can't reach the chat first. An agent's chat keeps the agent's own.
// What Haiku has nothing to read in, such as a /command, starts on Preferences, and keeps them from then on.
const picking = new Map<string, Promise<void>>();

// Whether the chip says Auto model: an empty chat that the first message will pick for, the user having moved nothing.
export const picksFirst = (chat: Chat) => {
  const own = models.pickOf(chat.session);
  return canPick(chat) && !own.model && !own.effort;
};

// Whether the first message can still pick: the switch is on, and the chat empty, so its menu offers Auto model.
export const canPick = (chat: Chat) => settings.load().chat_pick && empty(chat);

// Auto model, in the chip's menu of a chat with nothing sent yet: the user's pick goes, and Haiku picks after all.
export async function backToPick(session: string): Promise<boolean> {
  const chat = agentChatOf(session);
  if (!chat || !canPick(chat)) return false;
  await models.forget(session);
  return true;
}

export function pickFirst(chat: Chat, text: string): Promise<void> {
  const s = settings.load(), own = models.pickOf(chat.session);
  const running = picking.get(chat.session);
  if (running) return running;
  if (own.model || own.effort) return Promise.resolve();
  const reads = text.trim() && !text.trim().startsWith("/");
  const done = (reads ? startsOn(chat.session, text) : Promise.resolve({ model: s.chat_model, effort: s.chat_effort })).then((runs) => models.change(chat.session, runs))
    .catch((error) => console.error("desk: picking a chat's model", error));
  picking.set(chat.session, done);
  return done;
}

// A new chat on the issue, in its folder and bound to it from the start, which works on the message at once: Plan's,
// Start's, or another chat's handing work on. A chat works its one issue ("each guy handles one thing and communicate
// and tell the others to handle the rest", the user, 29 Oct).
//
// The chat is kept only once its session runs, seconds after the call, for Haiku's pick and the host. Until then the
// issue shows no chat, so a second call in that time joins the first rather than start another: on 5 Nov a second press
// of Start, 5.6 s after the first, gave an issue two chats, which wrote over each other's steps.
const starting = new Map<string, Promise<Chat>>();

export function onIssue(i: Issue, message: string, more: Partial<Chat> = {}): Promise<Chat> {
  const going = starting.get(i.slug);
  if (going) return going;
  const start = startOnIssue(i, message, more).finally(() => starting.delete(i.slug));
  starting.set(i.slug, start);
  return start;
}

async function startOnIssue(i: Issue, message: string, more: Partial<Chat>): Promise<Chat> {
  const folder = resolve(agents.workdir(i));
  const chat: Chat = { id: newId(), kind: "panel", title: i.title, created: now(), session: randomUUID(), issue: i.slug, folder, cwd: folder, ...more };
  await models.keep(chat.session, await startsOn(chat.session, [store.section(i, "Context"), message].filter(Boolean).join("\n\n")));
  await hosted.start({ ...(await hostOptions(chat)), title: `desk chat ${stamp()}`, message });
  await save(chat);
  return chat;
}

// The issue's chat, as a copy to change.
export function ofIssue(slug: string): Chat | null {
  const chat = chatsByIssue().get(slug);
  return chat ? structuredClone(chat) : null;
}

// Work handed on to the issue's chat, by the chat that found it (sender) or by whoever calls: the issue's chat takes it
// at once, or after its turn, and an issue with no chat gets one in its folder. The message says who sent it, and where
// that chat's whole conversation is, for what the note leaves out ("start a new chat with additional context if needed",
// the user, 29 Oct).
export async function handOn(i: Issue, note: string, sender: Chat | null): Promise<{ chat: Chat; started: boolean }> {
  const of = sender?.issue && (await store.exists(sender.issue)) ? (await store.load(sender.issue)).title : sender?.named || sender?.title;
  const who = (sender ? `the chat on “${of}”` : "another session").replace(/["<>\n]/g, " ");
  const path = sender ? transcripts.pathOf(sender.session) : null;
  const where = path ? fill(HANDED_WHERE, { path }) : "", Who = who[0].toUpperCase() + who.slice(1);
  await starting.get(i.slug)?.catch(() => {}); // the note is for the chat being started, and would be lost in joining it
  const chat = ofIssue(i.slug);
  if (chat) {
    await agents.tell(chat.session, fill(HANDED_ON, { who, Who, note: note.trim(), where }));
    return { chat, started: false };
  }
  const p = { title: i.title, base: BASE, slug: i.slug };
  const start = fill(ON_ISSUE, { ...p, told: fill(HANDED_TOLD, { Who, where }), todo: HANDED_TODO });
  return { chat: await onIssue(i, fill(HANDED, { who, note: note.trim(), start }), sender ? { from: sender.id } : {}), started: true };
}

// "17 Oct 19:24", for the name desk gives the session it starts. strftime's %b in the C locale: Sep, never Sept.
function stamp(): string {
  const d = new Date(), month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  return `${d.getDate()} ${month} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// --- chats with the user's agents ------------------------------------------------------------------------------------
// The user's words: "i would like a way to start psy from here, to talk about situation. psy = any agent" (18 Oct). A
// chat with an agent runs as `psy` runs it in a terminal: `claude --agent <name>` from the home folder, the output style
// at the default, the effort the agent names. Either side starts it: the user with @name, or a script (push).

const AGENT_SETTINGS = { outputStyle: "default" }; // as `psy` and bin/coach start theirs

// The agent's own model and effort, else a desk chat's (Settings > Preferences).
function agentRuns(agent: Agent): models.Pick {
  const s = settings.load();
  return { model: agent.model ?? s.chat_model, effort: agent.effort ?? s.chat_effort };
}

// A new chat with the agent, or a bare one with none, its session started in the host, with a first message when given
// one.
export async function agentChat(agent: Agent | null, message?: hosted.Content, more: Partial<Chat> = {}): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", ...(agent ? { agent: agent.name, title: agent.name } : { bare: true, title: "Chat" }), created: now(),
    session: randomUUID(), cwd: HOME, ...more };
  const s = settings.load();
  await models.keep(chat.session, agent ? agentRuns(agent) : { model: s.chat_model, effort: s.chat_effort });
  await hosted.start({ ...(await hostOptions(chat)), title: `${agent?.name ?? "chat"} ${stamp()}`, ...(message ? { message } : {}) });
  await save(chat);
  return chat;
}

// @name as the first words of a new chat: the chat, which nobody has written in yet, becomes the agent's. It runs from
// the home folder, or from the one picked in its composer (startIn).
export const becomeAgent = (chat: Chat, agent: Agent, message: hosted.Content) =>
  startAs(chat, { agent: agent.name, title: agent.name, cwd: chat.cwd ?? HOME }, agentRuns(agent), `${agent.name} ${stamp()}`, message);

// Any other first message of a new chat: the chat becomes bare, on the model and effort picked for it so far, in the
// folder picked for it, or the home folder.
export const becomeBare = (chat: Chat, message: hosted.Content) =>
  startAs(chat, { bare: true, cwd: chat.cwd ?? HOME }, runsOn(chat), `chat ${stamp()}`, message);

// The composer's folder chip, before the first message: the chat runs there whatever its first message makes it, and
// nothing starts until then. The home folder, where it runs anyway, is no pick. "allowing me to select the dir in the
// beginning" (the user, 19 Oct).
export async function startIn(chat: Chat, folder: string) {
  if (same(folder, HOME)) delete chat.cwd;
  else chat.cwd = folder;
  await save(chat);
}

// A new chat's first message starts its session as what the message made it, with the message as typed, so the panel
// finds it in the transcript. When that session will not start, the chat stays as it was. It is the user's own message,
// which the pool lets start at once (hosted.ts, start): until 15 Nov it leased as an issue's work, and a new chat waited
// in the pool's line behind memory. A new chat from before 15 Nov holds desk's agent idle, which closes first.
async function startAs(chat: Chat, became: Partial<Chat>, runs: models.Pick, title: string, message: hosted.Content) {
  if (await hosted.holds(chat.session)) {
    await hosted.close(chat.session).catch(() => {});
  }
  const was = { ...chat };
  Object.assign(chat, became);
  try {
    await hosted.start({ ...(await hostOptions(chat)), ...runs, title, message }, true);
  } catch (error) {
    Object.assign(chat, was);
    throw error;
  }
  await models.keep(chat.session, runs);
  await save(chat);
}

// A script's message for the user (POST /api/agents/<name>/say): a new chat with the agent, whose first turn passes it
// on. The panel shows the message only as who sent it (transcript.ts, PUSH); the agent's reply is what the user reads.
export async function push(agent: Agent, text: string, from: string): Promise<Chat> {
  const who = from.replace(/["<>\n]/g, " ").trim().slice(0, 60) || "a script";
  let message = `<desk-push from="${who}">\n${text.trim()}\n</desk-push>\n\n${who} sent this for the user. desk opens a chat with you for it: your ` +
    "reply is the first thing the user reads, and they may answer you there. Tell them what matters in it, briefly.";
  const id = newId();
  if (agent.inbox === "needs") message += fill(NEEDS, { id, port: String(PORT) });
  return agentChat(agent, message, { id, from: who });
}

// An agent whose turns reach the Inbox only when they need the user (roster.ts, inbox) says so for each script's
// message, with one call; a turn with none counts as needing them, so that nothing is hidden by a call forgotten.
const NEEDS = "\n\nEnd this turn with one call saying whether the user must read it: " +
  "curl -s \"http://127.0.0.1:{port}/api/chats/{id}/inbox\" --json '{\"needs\": false}' when nothing needs them " +
  "(desk then shows the turn in its chat only), or '{\"needs\": true}' when they must decide " +
  "something, which puts it in their Inbox.";

// The agent's word on its turn (POST /api/chats/<id>/inbox): needs nothing, and the turn makes no Inbox row.
export async function noted(id: string, needs: boolean): Promise<Chat> {
  const chat = load(id);
  if (needs) delete chat.noted;
  else chat.noted = Date.now() / 1000;
  await save(chat);
  return chat;
}

// desk's agent chat on something that came in, started on its message, which files its issue in the backlog from its first
// reply, its Context quoting the message: "it's just a normal chat. but i want instead, it starts with the context of
// that msg/email/event, then we'll create issue in desk" (the user, 3 Nov). Until then a thread's row and an automation
// with no agent started a bare Chat, which did real work with no issue to show for it.
async function cameIn(message: string, more: Partial<Chat>): Promise<Chat> {
  const chat: Chat = { id: newId(), kind: "panel", title: "New chat", created: now(), session: randomUUID(), ...more };
  await models.keep(chat.session, await startsOn(chat.session, message));
  await hosted.start({ ...(await hostOptions(chat)), title: `desk chat ${stamp()}`, message });
  await save(chat, (tx) => takeFrom(tx, chat));
  return chat;
}

// A chat on a Slack thread's, DM's or mail thread's Inbox row (threads.ts), named after the thread until it files its
// issue, which follows the thread from its start, so that it never hangs on the model remembering a call. One started
// before 3 Nov stays bare: a chat never changes kind.
export const onThread = (thread: string, title: string, message: string) => cameIn(message, { threads: [thread], named: title });

// --- the threads a chat follows --------------------------------------------------------------------------------------
// A chat follows the threads attached to it, with no end: "attach slack threads to a chat, and it'll follow that thread
// forever" (the user, 3 Nov), the attachment living on the chat, not on desk's copy of the messages, which goes after 14
// days (notices.ts). desk attaches the one a chat starts on (onThread); the chat's model attaches any other and lets one
// go, on the user's word (follow, letGo). A thread is one chat's, since its messages go somewhere: attaching it moves it.
// A deleted chat follows none, and a DM is followed only while the chat's issue is open, since a DM has no end and would
// bring every later message from that person here.

const DM = /^slack:[^:]+$/; // a DM's or a group DM's, the whole DM
const CLOSED = new Set(["done", "dropped"]);

// The threads the chat follows now, of those attached to it.
export function follows(chat: Chat, issues: Map<string, Issue>): string[] {
  if (chat.deleted) return [];
  const closed = Boolean(chat.issue) && CLOSED.has(issues.get(chat.issue!)?.state ?? "");
  return (chat.threads ?? []).filter((t) => !closed || !DM.test(t));
}

// The chat following the thread, or null: the newest the thread is attached to, as one from before 3 Nov may share it.
export function followerOf(thread: string, issues: Map<string, Issue>): Chat | null {
  const found = [...all().values()].filter((c) => c.threads?.includes(thread)).sort((a, b) => b.created.localeCompare(a.created))
    .find((c) => follows(c, issues).includes(thread));
  return found ? structuredClone(found) : null;
}

// Every thread attached to a chat not deleted, as Slack's door lets them in from a non-work channel too, and its
// read-back reads each (slack.ts).
export const attached = (): Set<string> => new Set([...all().values()].filter((c) => !c.deleted).flatMap((c) => c.threads ?? []));

// The same, reading the issue of the chat it is attached to.
export async function follower(thread: string): Promise<Chat | null> {
  const slugs = [...all().values()].filter((c) => c.issue && c.threads?.includes(thread)).map((c) => c.issue!);
  const issues = new Map<string, Issue>();
  for (const slug of new Set(slugs)) if (await store.exists(slug)) issues.set(slug, await store.load(slug));
  return followerOf(thread, issues);
}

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
export async function follow(id: string, thread: string): Promise<{ chat: Chat; from: Chat | null }> {
  const chat = load(id), had = await follower(thread);
  if (!chat.threads?.includes(thread)) chat.threads = [...(chat.threads ?? []), thread];
  await save(chat, (tx) => takeFrom(tx, chat));
  return { chat, from: had && had.id !== chat.id ? had : null };
}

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

// The user's words and the agent's, in order, from a chat's transcript.
export function* said(chat: Chat): Generator<[string, string]> {
  const path = transcripts.pathOf(chat.session);
  if (!path) return;
  for (const item of transcripts.read(path, 0)[0].flatMap(transcripts.itemsOf)) {
    if (item.t === "you" && item.text) yield ["user", item.text];
    else if (item.t === "text" && item.text) yield ["assistant", item.text.trim()];
  }
}

// A chat nobody has written in yet: no issue, and no transcript, which its session writes only from its first message.
// One desk started on a thread or a run has its message, though its transcript may not be written yet.
export const empty = (chat: Chat) => !chat.issue && !chat.agent && !chat.bare && !chat.threads?.length && !chat.automation && !transcripts.pathOf(chat.session);

// Every chat as kept, to read, not to change: load() gives one to change.
const chats = (): Chat[] => [...all().values()];

// The agent chat whose session this is, if any, as a copy to change.
// Any chat whose session this is.
export const chatOfSession = (session: string): Chat | null => structuredClone(ofSession(session) ?? null);

// --- labels ----------------------------------------------------------------------------------------------------------
// Labels a chat carries to the pool besides the facts desk gives it (hosted.ts, leaseOf), for pool.json's rules to
// match: the user's, from its composer's chip ("desk will need a mechanism to allow me to tag label"), or its agent's,
// with curl ("or agent to tags it", the user, 15 Nov). desk's facts keep their names, so that no label makes a session
// look like the user's own and skip the pool's line. A change reaches a session already running at the pool's next look.

export const FACTS = ["kind", "by", "agent", "issue", "team", "chat"];
// As Kubernetes allows a label, and the pool takes one: up to 63 letters, digits, dashes, underscores and dots, starting
// and ending with a letter or digit.
const LABEL = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,61}[A-Za-z0-9])?$/;

export class BadLabel extends Error {}

// The chat, by its id or its session's, with each label given set, or taken away by null.
export async function setLabels(id: string, given: unknown): Promise<Chat> {
  const chat = all().get(id) ?? ofSession(id);
  if (!chat) throw new NoChat(`No chat ${id}`);
  if (typeof given !== "object" || given === null || Array.isArray(given)) throw new BadLabel('labels: names and values, as {"heavy": "yes"}, a value null taking one away');
  const next = { ...chat.labels };
  for (const [k, v] of Object.entries(given)) {
    if (FACTS.includes(k)) throw new BadLabel(`${k} is a label desk gives the chat itself`);
    if (!LABEL.test(k) || (v !== null && (typeof v !== "string" || !LABEL.test(v))))
      throw new BadLabel(`${k}: a name and a value of up to 63 letters, digits, dashes, underscores and dots, each starting and ending with a letter or digit`);
    if (v === null) delete next[k];
    else next[k] = v;
  }
  const copy = { ...structuredClone(chat), labels: Object.keys(next).length ? next : undefined };
  await save(copy);
  await (await import("./poolstatus.ts")).relabel(copy.session, given as Record<string, string | null>);
  return copy;
}

export function agentChatOf(session: string | null | undefined): Chat | null {
  const chat = session ? ofSession(session) : undefined;
  return chat && KINDS.has(chat.kind ?? "") ? structuredClone(chat) : null;
}

// The folder the chat's session runs in: DESK_DATA, where every chat starts, until desk moves it.
export const runsIn = (chat: Chat) => chat.cwd || DATA_DIR;

// The folder a chat's session runs in, when the session is a chat's.
export async function sessionRunsIn(session: string | null | undefined): Promise<string | null> {
  const chat = session ? ofSession(session) : undefined;
  return chat ? runsIn(chat) : null;
}

// The agent chats, the one that moved last first, as kept: to read, not to change.
export function agentChats(): Chat[] {
  return chats().filter((c) => KINDS.has(c.kind ?? "")).sort((a, b) => (lastMoved.get(b.id) ?? 0) - (lastMoved.get(a.id) ?? 0));
}

// The chat filing an issue of this title now, for a call that does not send the chat's id: one with no issue yet whose
// transcript holds the curl that files it. Claude Code writes the tool call to the transcript some 30 ms after it starts
// the command, and desk answers a curl sooner, so it looks again for a few seconds (18 Oct: looking once, it bound no
// chat, and the Inbox could not open one).
export async function filing(title: string): Promise<Chat | null> {
  for (let waited = 0; waited < 3000; waited += 100) {
    const chat = filingNow(title);
    if (chat) return chat;
    await sleep(100);
  }
  return null;
}

function filingNow(title: string): Chat | null {
  const typed = JSON.stringify(title).slice(1, -1);
  for (const chat of chats()) {
    if (!KINDS.has(chat.kind ?? "") || chat.issue || chat.agent) continue;
    const path = transcripts.pathOf(chat.session);
    if (!path || Date.now() - statSync(path).mtimeMs > 60_000) continue;
    const [recent] = transcripts.read(path, Math.max(0, statSync(path).size - 256 * 1024)); // its last steps
    const calls = recent.flatMap((e) => (e.type === "assistant" && Array.isArray(e.message?.content) ? e.message.content : []));
    if (calls.some((b) => b.type === "tool_use" && String(b.input?.command ?? "").includes("/api/issues") && String(b.input.command).includes(typed)))
      return structuredClone(chat); // which the caller binds
  }
  return null;
}

// --- moving a chat -------------------------------------------------------------------------------------------------
// A chat's session loads the folder it runs in, and only that one, so once it binds to an issue in another folder, or
// asks to move (moveTo), desk moves it there, between two turns (chats.py, in git history, said what was checked, 15 Oct).

const MOVING = new Set<string>(); // the chats a move waits on, so a second bind does not start a second move
export const moving = (id: string) => MOVING.has(id);
const MOVE_WAIT = 4 * 3600; // seconds a move waits for the chat's turn to end

export function same(a: string, b: string): boolean {
  const real = (p: string) => { const full = resolve(p.startsWith("~") ? join(HOME, p.slice(1)) : p); try { return realpathSync(full); } catch { return full; } };
  return real(a) === real(b);
}

// Desk's data folder, which holds the issues' files, for a chat that runs elsewhere.
const adds = (cwd: string) => (same(DATA_DIR, cwd) || !existsSync(DATA_DIR) ? [] : [DATA_DIR]);

function setOff(chat: Chat, base: string) {
  if (same(chat.folder!, runsIn(chat)) || MOVING.has(chat.id)) return;
  MOVING.add(chat.id);
  void move(chat.id, base);
}

// The chat's session asked to move (api.ts). An issue's folder is where its chat works, so the issue goes with its chat.
export async function moveTo(chat: Chat, folder: string, base: string) {
  if (chat.issue) {
    const i = await store.load(chat.issue);
    i.folder = folder;
    return bind(chat, i, base);
  }
  chat.folder = resolve(expand(folder));
  await save(chat);
  setOff(chat, base);
}

async function move(id: string, base: string) {
  try {
    await carryOver(id, base);
  } catch (error) {
    console.error(`desk: could not move ${id}: ${error}`); // nothing else would see a failure here
  } finally {
    MOVING.delete(id);
  }
}

// End the chat's process once its turn is over, and start it again in its new folder, telling it to carry on.
// When the folder will not take it, start it where it was, telling it why. Its panel follows by itself: the host
// holds the same session id again.
async function carryOver(id: string, base: string) {
  if (!(await turns.settled(load(id).session, MOVE_WAIT))) return; // the turn usually ends right after the bind
  const row = await agents.liveRow(load(id).session, true);
  let chat = load(id);
  if ((row.kind === "interactive" && row.pid) || same(chat.folder!, runsIn(chat))) return;
  if (!Object.keys(row).length) { // nothing runs, so the next message starts it in the folder
    chat.cwd = chat.folder;
    await save(chat);
    return;
  }
  if (row.kind === "host") {
    await hosted.close(chat.session).catch(() => {});
  } else {
    // From before the panel: drop the daemon's record of it, which would otherwise wake it in its old folder.
    await run(["claude", "rm", row.id!], { timeout: 30 });
    if (row.pid) await agents.exited(row.pid);
  }
  const i = chat.issue ? await store.load(chat.issue) : null;
  const words = { folder: chat.folder!, issue: i ? fill(MOVED_ISSUE, { title: i.title, base, slug: i.slug }) : "" };
  let moved = false;
  try {
    await hosted.start({ ...(await hostOptions(chat, chat.folder!)), message: fill(MOVED, words) });
    moved = true;
  } catch (error) {
    await hosted.start({ ...(await hostOptions(chat)), message: fill(NOT_MOVED, { why: (error as Error).message, ...words }) });
  }
  chat = load(id);
  if (moved) {
    chat.cwd = chat.folder;
    await save(chat);
  }
}
