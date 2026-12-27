// The session panel's side on the server: one WebSocket per open panel, which tells the app the session's
// conversation and keeps it current, and what the panel sends back (a message, Stop).
//
//     {"type": "hello", "meta": <meta>, "items": [<item>, ...], "working": false, "asks": [], "partial": [], "took": {...}}
//     {"type": "items", "items": [<item>, ...]}                  new items, from the transcript or the host, each once
//     {"type": "stream", "msg": …, "index": 0, "kind": "text", "text": "…"}   a piece of a reply (host.ts)
//     {"type": "working", "working": true}
//     {"type": "tasks", "tasks": [...]}                          what runs beside the conversation now (host.ts)
//     {"type": "status", "status": {...} | null}                 a retry, a compaction or a usage limit holds the turn up
//     {"type": "meta", "meta": <meta>}                           its title, folder, issue, model, effort or usage changed
//
// An <item> is transcript.ts's. The app sends {"type": "visible", "visible": true} as its tab shows or hides, so desk
// knows whether the user reads a chat's reply as it comes (the Inbox then leaves it out).
//
// Claude's own messages come from the host's stream while a host holds the session. The user's, and what Claude Code
// noted between them, only the transcript says: what it gained is read before each new block or message from the stream,
// so that a message comes before its reply (connect, gained). The rest a panel looks at again when desk says something
// moved (moved): a write that changed a row, such as the chat's title, or the host's word that the session's turn
// started or ended, or that a host took it in. A session no host holds, such as one in a terminal, shows what its
// transcript gained each time.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import type { WebSocket } from "ws";
import * as agents from "./agents.ts";
import * as agy from "./agy.ts";
import * as chats from "./chats.ts";
import { HOME, tilde } from "./config.ts";
import * as conversation from "./conversation.ts";
import * as hosted from "./hosted.ts";
import * as inbox from "./inbox.ts";
import * as store from "./issues.ts";
import * as models from "./models.ts";
import * as roster from "./roster.ts";
import * as silence from "./silence.ts";
import * as rootruns from "./rootruns.ts";
import * as sudo from "./sudo.ts";
import * as teammates from "./teammates.ts";
import * as transcript from "./transcript.ts";
import type { Item } from "./transcript.ts";
import * as turns from "./turns.ts";
import * as uploads from "./uploads.ts";

export const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const visible = new Map<WebSocket, string>(); // the panels showing now, and their sessions
// Each open panel's session, its look again, and its dropping of what an edit replaces.
const panels = new Map<WebSocket, [string, () => void, (key: string, uuid: string) => void]>();

// Something an open panel shows may have moved: the sessions named, or null for any (sync.ts). Each of their panels
// looks again.
export function moved(sessions: string[] | null) {
  for (const [id, look] of panels.values()) if (!sessions || sessions.includes(id)) look();
}

// A new count of a session's context moves its panels.
models.onCounted((session) => moved([session]));

// Whether a panel the user looks at shows the session now.
export function watching(session: string | null | undefined): boolean {
  return Boolean(session) && [...visible.values()].includes(session!);
}

interface Meta {
  id: string;
  title: string;
  cwd: string;
  folder: string;
  issue: { slug: string; title: string; state: string } | null;
  chat: boolean;
  agent: string | null; // the agent a chat is with
  bare: boolean;
  picked: boolean; // a new chat's folder, picked in its composer (chats.ts, startIn)
  lead: string | null;
  lead_issue: string | null;
  teammate: string | null;
  runs: Runs; // the model and effort, for the composer's chip
  usage: ReturnType<typeof models.outright>;
}

type Runs = Awaited<ReturnType<typeof models.describe>>;
type Applied = Awaited<ReturnType<typeof hosted.runs>>;

// What the session runs on: its process's, as Claude Code said it (now), else what it starts on next, its pick if it has
// one (chats.ts, hostOptions), or what Claude Code resumes a session on, the model of its last reply.
async function runsOf(id: string, now: Applied | null): Promise<Runs> {
  if (now) return { ...(await models.describe(now.model)), effort: now.effort ?? "" };
  const pick = models.pickOf(id), next = await models.describe(pick.model ?? transcript.lastModel(id) ?? undefined);
  return { ...next, effort: pick.effort ?? next.effort };
}

export async function meta(id: string, applied: Applied | null = null): Promise<Meta> {
  const chat = chats.agentChatOf(id);
  const all = await store.shown();
  // The chat's own issue: the first issue naming the session took a done issue a chat had left for its next (29 Oct).
  const lead = chat?.lead ? chats.all().get(chat.lead) ?? null : null;
  const issue = (!chat?.lead && chat?.issue && all.get(chat.issue)) || null;
  const row = await agents.shownRow(id);
  // A chat the host runs is where desk last started it: a listing from before its composer picked a folder still names
  // the old one (26 Oct). A process of the user's own, such as one resumed in a terminal, is where it runs.
  const cwd = (chat && (!row.cwd || row.kind === "host") ? chats.runsIn(chat) : row.cwd ?? transcript.cwdOf(id)) ?? "";
  const { chatTitleOf, titleOf } = await import("./sessions.ts");
  return {
    id, cwd, folder: tilde(cwd), chat: Boolean(chat), agent: chat?.agent ?? null, bare: Boolean(chat?.bare),
    picked: Boolean(chat?.cwd && !chat.issue && !chat.agent && !chat.bare), // a bound chat's cwd is its issue's folder
    // A bare chat by the title the sidebar's Chats give it, not by the name desk started its session with; any chat by
    // the user's own title.
    title: issue?.title || chat?.named || (chat?.bare ? chatTitleOf(id) : "") || (chat && chat.title !== "New chat" ? chat.title : "") || titleOf(id) || "New session",
    issue: issue ? { slug: issue.slug, title: issue.title, state: issue.state } : null,
    lead: lead?.session ?? null, lead_issue: chat?.lead ? lead?.issue ?? chat.issue ?? null : null, teammate: chat?.teammate ?? null,
    runs: await runsOf(id, applied),
    usage: models.outright(id),
  };
}

export async function glance(id: string): Promise<{ meta: Meta; items: Item[]; plan: teammates.Task[]; ran: rootruns.RootRun[] }> {
  return { meta: await meta(id), items: conversation.endOf(id).items, plan: teammates.tasks(id), ran: await rootruns.of(id) };
}

// --- the socket ------------------------------------------------------------------------------------------------------

// Hear whether the socket's page shows the session. To be called before anything is awaited: the app says so as soon
// as the socket opens, and a message with no listener yet is lost.
export function watchShown(ws: WebSocket, id: string) {
  ws.on("message", (data) => {
    try {
      const e = JSON.parse(data.toString());
      if (e.type === "visible") {
        // A session on screen is read, up to the moment it leaves the screen: its Inbox row, in every tab.
        if (e.visible && !visible.has(ws)) void chats.opened(id); // opened once, not at each message the app repeats
        if (e.visible) visible.set(ws, id);
        if (e.visible || visible.delete(ws)) void inbox.read({ session: id });
      }
    } catch {
      // not ours
    }
  });
  ws.on("close", () => { if (visible.delete(ws)) void inbox.read({ session: id }); });
}

// Claude's own items, which the host's stream brings as they finish, after their streamed words.
const CLAUDES = new Set(["text", "thinking", "tool", "result"]);

export async function connect(ws: WebSocket, id: string) {
  watchShown(ws, id);
  const sent = new Set<string>(); // the items' keys the panel has, so each comes once from whichever source is first
  let closed = false, host: WebSocket | null = null, joined = false;
  let applied: Applied | null = null; // what its process runs on, as the host last said
  const opened = Date.now();
  const say = (event: Record<string, unknown>) => {
    if (!closed && ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  };
  const give = (items: Item[]) => {
    const added = items.filter((i) => !sent.has(i.key) && sent.add(i.key));
    if (added.length) say({ type: "items", items: added });
  };

  const began = performance.now();
  const end = conversation.endOf(id);
  for (const i of end.items) sent.add(i.key);
  let path = end.path, readTo = end.to;
  const read = performance.now();
  models.context(id); // counted again when a turn ran since the last count, which comes as a meta
  let lastMeta = JSON.stringify(await meta(id)), lastRan = JSON.stringify(await rootruns.of(id)), lastAsks = JSON.stringify(sudo.asksOf(id));
  // took: what the hello cost here, for a slow open's log (the app's opening.ts)
  const hello = (items: Item[], whole: boolean) =>
    say({ type: "hello", meta: JSON.parse(lastMeta), items, whole, plan: whole ? [] : teammates.tasks(id), working: turns.working(id), asks: JSON.parse(lastAsks), ran: JSON.parse(lastRan), partial: [],
      took: { read: Math.round(read - began), meta: Math.round(performance.now() - read) } });
  hello(end.items, end.whole);

  const older = async () => {
    const whole = await conversation.wholeOf(id);
    if (closed) return;
    const found = conversation.olderThan(end.items, whole);
    for (const i of found?.before ?? whole) sent.add(i.key);
    if (found) say({ type: "older", pages: found.pages, items: found.items });
    else hello(whole, true);
  };

  // What the transcript gained, whoever wrote it. While the host's stream is joined, Claude's own items wait for it,
  // and are given once its turn ends should it not have sent one; the rest go at once, such as the user's message, which
  // only the transcript says, so that a message comes before its reply.
  let held: Item[] = [];
  const gained = () => {
    if (closed) return;
    const now = transcript.pathOf(id);
    if (now !== path) [path, readTo] = [now, 0]; // a session that moved may go on in the new folder's transcript
    if (!path) return;
    const [entries, next] = transcript.read(path, readTo);
    readTo = next;
    // A /model or /effort typed since the panel opened, which the chat keeps as its pick (models.ts). An older one, read
    // again as a moved chat's transcript is read from its start, is left: the chip may have picked over it since.
    for (const e of entries) {
      const run = Date.parse(e.timestamp) >= opened && transcript.commandRun(e);
      if (run) void models.ran(id, run).catch((error) => console.error(`desk: ${id} ran /${run.command}`, error));
    }
    const items = entries.flatMap(transcript.itemsOf);
    if (joined) held.push(...items.filter((i) => CLAUDES.has(i.t)));
    give(joined ? items.filter((i) => !CLAUDES.has(i.t)) : items);
  };
  const release = () => {
    give(held);
    held = [];
  };

  // The host's stream: the words as they come, whether it works, what runs beside it. Joined whenever a host holds the
  // session, which it may take in later, with the panel's first message. It sends nothing that finished before its
  // hello, which the transcript holds.
  const join = () => {
    if (host || closed) return;
    const h = hosted.events(id);
    host = h;
    let greeted = false; // by its hello: a stream that never said it found no process there
    let goesOn = false;
    const heard = () => void hosted.runs(id).then((now) => (applied = now), () => {}).then(look);
    h.on("message", (data) => {
      const e = JSON.parse(data.toString());
      if (e.type === "hello") {
        greeted = true;
        joined = false;
        gained();
        joined = true;
        heard();
        return say({ type: "working", working: e.working, since: e.since, partial: e.partial, tasks: e.tasks ?? [], status: e.status ?? null });
      }
      if (e.type !== "stream" || !e.text) gained(); // a piece of a block streaming adds nothing
      if (e.type === "message") give(transcript.itemsOf(e.entry));
      else if (e.type === "runs") heard();
      else if (e.type === "closed") {
        goesOn = Boolean(e.goesOn);
        h.close();
      }
      else say(e);
      if (e.type === "working" && !e.working) release();
    });
    // The process ended, or desk lost the host: what it ran ended with it, and the transcript says the rest. It looks
    // again at once, since the host may have started the session again already, as after a move: desk's word that it
    // did may have come while this stream was still closing.
    const left = () => {
      if (host !== h) return;
      host = null;
      joined = false;
      applied = null;
      gained();
      release();
      if (!goesOn) say({ type: "working", working: false, partial: [], tasks: [], status: null });
      if (greeted) look();
    };
    h.on("close", left);
    h.on("error", left);
  };

  // Whether a host took the session in, and whether its title, folder, issue or model changed: one look at a time, and
  // one more after it when told meanwhile. A session no host holds, such as one in a terminal, shows what its transcript
  // gained each time desk looks.
  let looking: Promise<void> | null = null, again = false;
  const look = () => {
    if (closed) return;
    if (looking) {
      again = true;
      return;
    }
    looking = (async () => {
      do {
        again = false;
        try {
          if (await turns.hosting(id)) join();
          gained();
          const asks = JSON.stringify(sudo.asksOf(id));
          if (asks !== lastAsks) {
            lastAsks = asks;
            say({ type: "asks", asks: JSON.parse(asks) });
          }
          const ran = JSON.stringify(await rootruns.of(id));
          if (ran !== lastRan) {
            lastRan = ran;
            say({ type: "ran", ran: JSON.parse(ran) });
          }
          const next = JSON.stringify(await meta(id, applied));
          if (next !== lastMeta) {
            lastMeta = next;
            say({ type: "meta", meta: JSON.parse(next) });
          }
        } catch (error) {
          console.error(`desk: the panel of ${id}`, error); // the next change looks again
        }
      } while (again && !closed);
      looking = null;
    })();
  };
  // An edit took the conversation back to before the message `key` (edit): the panel drops that and all after it, once
  // it has what the old process wrote last.
  const rewind = (key: string, uuid: string) => {
    gained();
    held = [];
    say({ type: "rewound", key, uuid });
  };
  panels.set(ws, [id, look, rewind]);
  look(); // what moved while it said hello
  if (!end.whole) void older().catch((error) => console.error(`desk: the older messages of ${id}`, error));

  const left = () => {
    closed = true;
    panels.delete(ws);
    host?.close();
  };
  ws.on("close", left);
  ws.on("error", left);
}

// --- what the panel sends --------------------------------------------------------------------------------------------

export interface Sent {
  text: string;
  images?: { media_type: string; data: string }[];
  files?: uploads.Upload[]; // attached files Claude takes by path (uploads.ts)
  uuid?: string; // the panel's, to take it back while it waits
  now?: boolean; // Ctrl+Enter: Claude reads it at once, as Claude Code's send now
}

// The message as Claude Code reads it: plain text, or blocks when it carries screenshots.
function content(m: Sent): hosted.Content {
  if (!m.images?.length) return m.text;
  return [...m.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } })),
    ...(m.text.trim() ? [{ type: "text", text: m.text }] : [])];
}

// Send the user's message: the host takes it, starting the session again when it holds none.
export async function send(id: string, sent: Sent): Promise<void> {
  const { files = [], ...m } = sent;
  if (switches(m.text ?? "")) throw new Error("/clear starts a new session, which this chat can’t follow: start a new chat instead.");
  m.text = uploads.attach(id, m.text ?? "", files);
  // A new chat's first message starts its session, which nothing started before it (chats.ts, newChat). desk's own
  // agent starts here no more, since the desk skill files issues from any chat: "i think now the flow is i'm using
  // `/desk` skill rather than desk agaent" (the user, 15 Nov). It still works an issue's chat, which the issue's page
  // starts.
  const chat = chats.agentChatOf(id);
  if (chat && chats.empty(chat)) {
    const tag = /^@([\w.-]+)(?:\s|$)/.exec(m.text.trim()), tagged = tag ? roster.find(tag[1]) : null;
    if (tagged) await chats.becomeAgent(chat, tagged, content(m));
    else await chats.becomeBare(chat, content(m));
    moved([id]);
    return;
  }
  await agents.tell(id, content(m), m.uuid, m.now);
  await silence.reopen(id);
  moved([id]); // the host holds it now: its panels join its stream
}

export interface Edit {
  key: string; // the message edited, by its uuid in the transcript
  text: string;
  uuid: string; // the new message's
}

// Edit an earlier message, as claude.ai does: the conversation goes back to before it, and Claude reads the new words
// from there. Only the conversation: what Claude did since, to files or elsewhere, stays done.
export async function edit(id: string, { key, text, uuid }: Edit): Promise<void> {
  if (switches(text)) throw new Error("/clear starts a new session, which this chat can’t follow: start a new chat instead.");
  const point = transcript.editPoint(id, key);
  const message = transcript.reworded(point.content, text);
  const open = () => [...panels].filter(([, [session]]) => session === id);
  let cut = false;
  try {
    await agents.resumeFrom(id, point.at, message, uuid, () => {
      cut = true;
      for (const [, [, , rewind]] of open()) rewind(key, uuid);
    });
  } catch (error) {
    // They connect again, and take the conversation as the transcript has it.
    if (cut) for (const [ws] of open()) ws.close();
    throw error;
  }
  await silence.reopen(id);
  moved([id]);
}

// Take back a message Claude has not read yet (the composer's ↑): true when it never will.
export async function withdraw(id: string, uuid: string): Promise<boolean> {
  return Boolean(await hosted.holds(id)) && hosted.withdraw(id, uuid);
}

export async function interrupt(id: string) {
  if (await hosted.holds(id)) return void (await hosted.interrupt(id));
  const row = await agents.liveRow(id, true);
  if (row.status === "busy") throw new Error("This turn runs outside desk's panel, so stop it where it runs.");
}


// --- what the composer completes ------------------------------------------------------------------------------------

const INDEX_CAP = 200_000;
const WALK_MS = 3_000;
export const SEARCH_ROWS = 15;
const PATH_ROWS = 10;
const KEPT_LISTS = 8;

const lists = new Map<string, { at: number; list: Promise<string[]> }>(); // folder: when its files were listed, and them

function respectsGitignore(cwd: string): boolean {
  for (const file of [join(cwd, ".claude", "settings.local.json"), join(cwd, ".claude", "settings.json"), join(HOME, ".claude", "settings.json")]) {
    try {
      const set = (JSON.parse(readFileSync(file, "utf8")) as { respectGitignore?: unknown }).respectGitignore;
      if (typeof set === "boolean") return set;
    } catch {
      continue;
    }
  }
  return true;
}

export const git = (cwd: string, args: string[]) => new Promise<string | null>((done) =>
  execFile("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done(error ? null : stdout)));

export const inFolder = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);

type Skips = (name: string, path: string) => boolean;

async function walk(root: string, found: Set<string>, skips: Skips) {
  const until = Date.now() + WALK_MS;
  const room = () => found.size < INDEX_CAP && Date.now() < until;
  for (let level = [""], next: string[] = []; level.length && room(); level = next, next = []) {
    for (let i = 0; i < level.length && room(); i += 64) {
      await Promise.all(level.slice(i, i + 64).map(async (dir) => {
        for (const entry of await inFolder(join(root, dir))) {
          const path = dir ? `${dir}/${entry.name}` : entry.name;
          if (!entry.isDirectory()) {
            if (found.size < INDEX_CAP) found.add(path);
          } else if (entry.name !== ".git" && !skips(entry.name, join(root, path))) next.push(path);
        }
      }));
    }
  }
}

export function withFolders(paths: Iterable<string>): Set<string> {
  const all = new Set<string>();
  for (const path of paths) {
    for (let at = path.indexOf("/"); at >= 0; at = path.indexOf("/", at + 1)) all.add(path.slice(0, at + 1));
    if (!path.endsWith("/")) all.add(path);
  }
  return all;
}

async function index(cwd: string, respect: boolean, skips: Skips): Promise<string[]> {
  const place = await git(cwd, ["rev-parse", "--show-cdup", "--show-prefix"]);
  const [up, inside] = place?.split("\n") ?? ["", ""];
  const root = resolve(cwd, up);
  const listed = place === null ? null : await git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  const found = new Set(listed?.split("\0").filter(Boolean));
  if (listed === null || !respect) await walk(listed === null ? cwd : root, found, skips);
  const all = withFolders(found);
  if (listed === null || !inside) return [...all];
  return [...all].flatMap((path) => {
    if (path.startsWith(inside)) return path.slice(inside.length) || [];
    const from = relative(cwd, join(root, path));
    return from && path.endsWith("/") ? `${from}/` : from || [];
  });
}

export function filesIn(cwd: string, skips?: Skips): Promise<string[]> {
  const respect = respectsGitignore(cwd), key = `${respect} ${Boolean(skips)} ${cwd}`, skip = skips ?? (() => false);
  let known = lists.get(key);
  if (!known) known = { at: Date.now(), list: index(cwd, respect, skip) };
  else if (Date.now() - known.at >= 30_000) {
    const stale = known, next = index(cwd, respect, skip);
    stale.at = Date.now();
    void next.then(() => (stale.list = next));
  }
  lists.delete(key);
  lists.set(key, known);
  if (lists.size > KEPT_LISTS) lists.delete(lists.keys().next().value!);
  return known.list;
}

const BOUNDARY = "/_-. ";

export function scoreOf(path: string, hay: string, q: string): number | null {
  let best: number | null = null;
  for (let start = hay.indexOf(q[0]); start >= 0; start = hay.indexOf(q[0], start + 1)) {
    let score = 0;
    for (let i = 0, at = start, last = -1; i < q.length; i++, last = at, at = hay.indexOf(q[i], at + 1)) {
      if (at < 0) return best;
      const boundary = at === 0 || BOUNDARY.includes(path[at - 1]);
      const camel = path[at] !== path[at].toLowerCase() && path[at - 1] === path[at - 1]?.toLowerCase();
      score += 16 + (boundary ? 8 : camel ? 6 : 0);
      if (i) score += at === last + 1 ? 8 : -2 - Math.min(at - last - 1, 12);
      if (i === q.length - 1) {
        best = Math.max(best ?? score, score);
        break;
      }
    }
  }
  return best;
}

function search(paths: string[], q: string): string[] {
  const exact = q !== q.toLowerCase();
  const top: { path: string; score: number }[] = [];
  const before = (a: { path: string; score: number }, b: { path: string; score: number }) =>
    b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1);
  for (const path of paths) {
    const score = scoreOf(path, exact ? path : path.toLowerCase(), q);
    if (score === null) continue;
    const row = { path, score };
    if (top.length === SEARCH_ROWS && before(row, top[top.length - 1]) > 0) continue;
    const at = top.findIndex((other) => before(row, other) < 0);
    top.splice(at < 0 ? top.length : at, 0, row);
    if (top.length > SEARCH_ROWS) top.pop();
  }
  return top.map((row) => row.path);
}

export const named = (entry: { name: string; isDirectory: () => boolean }) => (entry.isDirectory() ? `${entry.name}/` : entry.name);

export async function files(id: string, q: string): Promise<string[]> {
  const cwd = (await meta(id)).cwd;
  if (!cwd || !existsSync(cwd)) return [];
  if (!q) return (await inFolder(cwd)).slice(0, SEARCH_ROWS).map(named);
  return search(await filesIn(cwd), q);
}

export async function entries(id: string, q: string): Promise<string[]> {
  const cwd = (await meta(id)).cwd;
  if (!cwd || !/^(~|\.\.?)?\//.test(q)) return [];
  const cut = q.lastIndexOf("/") + 1, folder = q.slice(0, cut), start = q.slice(cut).toLowerCase();
  const found = await inFolder(folder.startsWith("~/") ? join(HOME, folder.slice(2)) : resolve(cwd, folder));
  const shown = folder.replace(/^(\.\/+)+/, "");
  return found.filter((e) => (start.startsWith(".") || !e.name.startsWith(".")) && e.name.toLowerCase().startsWith(start))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .slice(0, PATH_ROWS).map((e) => shown + named(e));
}

interface Command { name: string; description: string; argumentHint?: string }

// Skills in a skills folder: each one's name and the first line of its description.
function skillsIn(dir: string): Command[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const file = join(dir, name, "SKILL.md");
    if (!existsSync(file)) return [];
    const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, "utf8"))?.[1] ?? "";
    const field = (key: string) => new RegExp(`^${key}:\\s*(.*)$`, "m").exec(head)?.[1]?.replace(/^["']|["']$/g, "") ?? "";
    return [{ name, description: field("description"), argumentHint: field("argument-hint") || undefined }];
  });
}

// The commands the composer lists in any chat, held by the host or not: /model and /effort it runs itself (Dock.tsx,
// runsIn), and /compact it sends on, so that the name is marked before a first turn starts the host. Worded as Claude
// Code lists them.
const COMPOSERS: Command[] = [
  { name: "compact", description: "Clear conversation history but keep a summary in context. Optional: /compact [instructions for summarizing]", argumentHint: "<optional custom summarization instructions>" },
  { name: "model", description: "Set the AI model for Claude Code", argumentHint: "<model>" },
  { name: "effort", description: "Set effort level for model usage", argumentHint: "<low|medium|high|xhigh|max|auto|ultracode [on|off]>" },
];

// Claude Code's /clear, with its other names /new and /reset, starts a new session in a new transcript, which the chat,
// kept on its session's id, never reads: the messages after it showed Not sent, and their replies nowhere (11 Nov). A
// desk chat is its issue's whole conversation, so a fresh start is a new chat: the composer leaves them out, and a
// message that runs one is refused.
const SWITCHES = new Set(["clear", "new", "reset"]);
const switches = (text: string) => SWITCHES.has(/^\s*\/([\w-]+)(?:\s|$)/.exec(text)?.[1] ?? "");

// The slash commands and skills the session takes: the host's own list while it holds the session, else the skills on
// disk, the user's and the folder's, with the composer's own /model and /effort and /compact.
export async function commands(id: string): Promise<Command[]> {
  if (await hosted.holds(id)) {
    try {
      return (await hosted.commands(id)).filter((c) => !SWITCHES.has(c.name)).map((c) => ({ name: c.name, description: c.description, argumentHint: c.argumentHint }));
    } catch {
      // closed meanwhile
    }
  }
  if (agy.isAgyModel(models.pickOf(id).model) || transcript.isAgy(id)) {
    return [
      { name: "model", description: "Set the AI model for agy", argumentHint: "<model>" },
      { name: "effort", description: "Set effort level for model usage", argumentHint: "<low|medium|high|xhigh>" },
    ];
  }
  const cwd = (await meta(id)).cwd;
  const had = new Set<string>();
  return [...skillsIn(join(cwd, ".claude", "skills")), ...skillsIn(join(HOME, ".claude", "skills")), ...COMPOSERS]
    .filter((c) => !had.has(c.name) && had.add(c.name));
}

// --- a slow open -----------------------------------------------------------------------------------------------------

// The app's word that a chat took long to open (its opening.ts), written to desk's log as one line, where each second
// went.
export function slowOpen(o: Record<string, unknown>) {
  const s = (v: unknown) => (typeof v === "number" ? `${(v / 1000).toFixed(1)} s` : "–");
  const server = o.server as { read?: number; meta?: number } | null;
  const parts = [
    `to the view ${s(o.to_mount)}${typeof o.transition === "number" ? ` (transition ${s(o.transition)})` : ""}`,
    `socket ${s(o.to_socket)}, open ${s(o.to_open)}`,
    `hello ${s(o.to_hello)}${server ? ` (desk read ${s(server.read)}, meta ${s(server.meta)})` : ""}${typeof o.bytes === "number" ? `, ${(o.bytes / 1048576).toFixed(1)} MB, ${o.items} items` : ""}`,
    `drawn ${s(o.to_drawn)}`,
    `long tasks ${s(o.long_total)} (longest ${s(o.long_max)})`,
    `tab in view ${o.since_visible === null ? "since load" : `${s(o.since_visible)} before`}, page loaded ${s(o.since_load)} before, sync ${o.sync_up ? "up" : "down"}${typeof o.since_sync === "number" ? ` since ${s(o.since_sync)} before` : ""}`,
    `${o.held_chats} chats held (${o.held_items} items)${typeof o.heap_mb === "number" ? `, ${o.heap_mb} MB heap` : ""}`,
  ];
  console.log(`slow open: chat ${String(o.session).slice(0, 8)} took ${s(o.total)} on the ${o.phone ? "phone" : "laptop"}: ${parts.join("; ")}`);
}
