// Sync for the app (ported from desk/sync.py): a WebSocket that gives the app every row it holds, issues,
// chats and the Inbox's, then each changed row the moment it is written, numbered in this run of desk (db.ts), whoever
// made it: a page, an agent's curl, or desk itself. The app's own changes go through the JSON API and come back this
// way, like everyone else's. An app that lost desk, as when desk restarts, connects again with the last change it
// applied, and gets every row again unless it missed nothing.
//
//     /api/sync?log=<log>&since=<seq>     the run and the last change the app applied; a new tab sends both empty
//
//     {"type": "snapshot", "log": "<log>", "seq": 812, "rows": {"issues": [<issue>, ...], "chats": [<chat>, ...], "inbox": [<row>, ...]}}
//     {"type": "changes", "after": 811, "changes": [{"seq": 812, "kind": "issues", "key": "<slug>", "row": <issue>}, ...]}
//     {"type": "frame", "frame": <frame>}                         on connect, then when it changed
//     {"type": "files", "slugs": [<slug>, ...]}                   its other files changed
//     {"type": "page", "slug": "<slug>", "page": <page>}         the issue the app shows, then each time it changed
//     {"type": "extensions", "bar": [<item>, ...], "commands": [<command>, ...]}   on connect, then when it changed
//
// The app sends {"type": "show", "slug": "<slug>"}, or "slug": null, naming the issue it shows, as the
// Inbox's right pane does: desk answers with its <page>, the issue as its page draws it (pages.ts, issuePageJson), or
// null once it is gone, and again whenever it changed, until the app shows another or leaves.
//
// The first answer is the snapshot, or no changes when the app missed none. Each "changes" goes on from the one
// before it, whose last change is its "after": an app that holds another seq missed some, and connects again to get
// them. A row is the table's, less what the app is not sent (db.ts, HELD): an <issue> is every column but
// its description and its team, project and milestone from before labels, a <chat> its id, session, issue, title and who it is
// with, an Inbox <row> every column (inbox.ts); a deleted row comes as null. A description is part of its issue's row, so a new one comes as a change: the page
// showing it asks again. A <frame> is the sidebar's sessions, with each open issue's session state
// (pages.ts, framePage), which no table holds yet. "files" names the issues whose files may have changed
// (a screenshot), which no row holds either: a page showing one of them asks
// again.
//
// No file holds a copy of an issue (db.ts).
import type { WebSocket } from "ws";
import * as agents from "./agents.ts";
import { asJson } from "./api.ts";
import * as chats from "./chats.ts";
import * as db from "./db.ts";
import type { Change } from "./db.ts";
import * as store from "./issues.ts";
import type { Issue } from "./issues.ts";
import * as live from "./live.ts";
import * as pages from "./pages.ts";
import * as push from "./push.ts";
import * as turns from "./turns.ts";

const listeners = new Set<WebSocket>();

// Each write's changes, as it commits, to every app: still under db.locked, so an app joining sees them in order.
function told(changes: db.Change[], after: number) {
  const message = JSON.stringify({ type: "changes", after, changes });
  for (const ws of listeners) ws.send(message);
  if (legacy.size) {
    const old = oldChanges(changes);
    for (const ws of legacy) ws.send(old);
  }
}

// --- a tab still on the app from before the log (19 Oct), which reads issues as GET /api/issues lists them, and the
// Inbox's count and Triage (empty since 16 Nov) from the frame (pages.ts, framePage): until it reloads.

const legacy = new Set<WebSocket>();

// Whether such a tab is open, whose frame, fetched too after an action, then carries what it reads there.
export const oldTabs = () => legacy.size > 0;

async function oldSnapshot(): Promise<string> {
  const { seq, rows } = await db.snapshot();
  return JSON.stringify({ type: "snapshot", seq, issues: rows.issues.map((i) => asJson(i as unknown as Issue)) });
}

function oldChanges(changes: Change[]): string {
  const issues = changes.filter((c) => c.kind === "issues");
  return JSON.stringify({ type: "changes", seq: changes.at(-1)!.seq, upsert: issues.filter((c) => c.row).map((c) => asJson(c.row as unknown as Issue)),
    delete: issues.filter((c) => !c.row).map((c) => c.key) });
}

// One run at a time, and one more after it when asked meanwhile.
function serial(name: string, work: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null, again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await work();
        } while (again);
      } catch (error) {
        console.error(name, error);
      } finally {
        running = null;
      }
    })();
    return running;
  };
}

// --- the frame ---------------------------------------------------------------------------------------------------------
// A session that starts or stops working, or asks you something, changes no row the app holds, yet the Inbox and an
// issue's page say it. So the frame goes again after every write that changed a row of any table (db.onCommit), such as the
// line's, and on each word from the session host: a turn started or ended, a question waits, a process ended (turns.ts).
// What a session wrote beside its issue, such as a screenshot, is read again once its turn ends. Only time moves the
// frame on its own, when a landing has been stuck for a minute: one timer, set for that moment. (While a host of older
// code runs, which says nothing, turns.ts looks again every few seconds instead, until it gives way.)

let frameText = ""; // the frame as the apps were last told
// The apps that connected since, told no frame yet: the next one goes to them even when it is the last one again. An app
// that connects waits for a frame worked out afresh rather than the last, which can be a while old: its sidebar's chats
// then reordered a second after the page drew (25 Oct).
const unframed = new Set<WebSocket>();

async function frameNow() {
  const open = listeners.size > 0 || legacy.size > 0;
  if (!open) {
    frameText = ""; // an app that connects next is told afresh
    if (!(await push.wanted())) return;
  }
  if (!turns.reports()) await agents.live(true); // the frame's own asks of the host reuse this answer
  const all = await store.shown();
  if (!open) {
    await pages.notifications(all);
    wakeAt(pages.nextMove(all));
    return;
  }
  const text = JSON.stringify(await pages.framePage(legacy.size > 0, all));
  wakeAt(pages.nextMove(all));
  const to = text === frameText ? [...unframed] : [...listeners, ...legacy];
  unframed.clear();
  frameText = text;
  const message = `{"type":"frame","frame":${text}}`;
  for (const ws of to) if (ws.readyState === ws.OPEN) ws.send(message);
}

const frame = serial("sync frame", frameNow);

// Something the frame shows changed that no write says: tell the apps now.
export const frameChanged = () => tellAgain();

let wake: NodeJS.Timeout | null = null;

// The frame goes again at the moment time alone will move it, if any (ms).
function wakeAt(at: number | null) {
  if (wake) clearTimeout(wake);
  wake = at === null ? null : setTimeout(() => { wake = null; void frame(); }, Math.max(0, at - Date.now()));
}

// --- the issue each app shows --------------------------------------------------------------------------------------
// Its page goes again at the frame's moments, and when its files changed: only when it differs from what that app was
// last told.

const shown = new Map<WebSocket, { slug: string; text: string }>();

async function pagesNow() {
  if (!shown.size) return;
  const all = await store.shown(), texts = new Map<string, string>(); // one page per issue, however many apps show it
  for (const [ws, s] of shown) {
    if (!texts.has(s.slug)) texts.set(s.slug, JSON.stringify(all.has(s.slug) ? await pages.issuePageJson(all, s.slug) : null));
    const text = texts.get(s.slug)!;
    if (text === s.text || shown.get(ws) !== s) continue; // told already, or it moved on to another meanwhile
    s.text = text;
    ws.send(`{"type":"page","slug":${JSON.stringify(s.slug)},"page":${text}}`);
  }
}

const pagesJob = serial("sync pages", pagesNow);

// What the frame and the pages show may have moved: tell the apps.
function tellAgain() {
  void frame();
  void pagesJob();
}

// The issues whose files a session may have written, now that its turn ended: its chat's.
async function wroteIn(sessions: string[]): Promise<string[]> {
  const ended = new Set(sessions), slugs = new Set<string>();
  for (const chat of chats.agentChats()) if (chat.issue && ended.has(chat.session)) slugs.add(chat.issue);
  return [...slugs];
}

export function filesChanged(slugs: string[]) {
  if (!slugs.length) return;
  const message = JSON.stringify({ type: "files", slugs });
  for (const ws of [...listeners, ...legacy]) ws.send(message);
  void pagesJob();
}

// Tell the apps each write, and the frame after it and after each word from the host; and the open chats.
export async function start() {
  db.onWrite(told);
  db.onCommit(() => {
    tellAgain();
    live.moved(null);
  });
  turns.onChange((sessions, ended) => {
    tellAgain();
    live.moved(sessions);
    if (ended.length) void wroteIn(ended).then(filesChanged).catch((error) => console.error("sync files", error));
  });
}

// --- the extensions' part of the window: their status bar items and the commands the running ones contribute
// (extensions.ts, drawn), as they last were, to each app as it connects and to every app when they change.

let extensionsText = "";

export function extensions(state: object) {
  const text = JSON.stringify({ type: "extensions", ...state });
  if (text === extensionsText) return;
  extensionsText = text;
  for (const ws of listeners) ws.send(text);
}

const apps = new Map<WebSocket, { usedAt: number; local: boolean }>();
type Viewed = { ok: boolean; title: string };
const awaited = new Map<number, (answer: Viewed) => void>();
const ANSWER_MS = 3000;
let views = 0;

function ask(ws: WebSocket, path: string): Promise<Viewed | null> {
  const id = ++views;
  return new Promise((done) => {
    const finish = (answer: Viewed | null) => {
      clearTimeout(late);
      awaited.delete(id);
      done(answer);
    };
    const late = setTimeout(finish, ANSWER_MS, null);
    awaited.set(id, finish);
    ws.send(JSON.stringify({ type: "view", id, path }));
  });
}

export async function view(path: string): Promise<(Viewed & { local: boolean }) | null> {
  const latest = [...apps].sort(([, a], [, b]) => b.usedAt - a.usedAt || Number(b.local) - Number(a.local));
  for (const [ws, app] of latest) {
    if (ws.readyState !== ws.OPEN) continue;
    const answer = await ask(ws, path);
    if (answer) return { ...answer, local: app.local };
  }
  return null;
}

// A connected app: every row, or what it missed since the change it names, and the frame; then each change until it
// leaves. An app that names no change at all is one from before the log.
export async function connect(ws: WebSocket, query: Record<string, string | undefined>, local: boolean) {
  const leave = () => {
    listeners.delete(ws);
    legacy.delete(ws);
    unframed.delete(ws);
    shown.delete(ws);
    apps.delete(ws);
  };
  ws.on("close", leave);
  ws.on("error", leave);
  ws.on("message", (data) => {
    const message = JSON.parse(String(data)) as { type: string; slug?: string | null; ago?: number | null; id?: number } & Partial<Viewed>;
    if (message.type === "used") apps.set(ws, { usedAt: typeof message.ago === "number" ? Date.now() - message.ago : 0, local });
    if (message.type === "viewed") awaited.get(message.id ?? 0)?.({ ok: message.ok === true, title: String(message.title ?? "") });
    if (message.type !== "show") return;
    if (message.slug) shown.set(ws, { slug: message.slug, text: "" });
    else shown.delete(ws);
    void pagesJob();
  });
  try {
    await db.locked(async () => {
      if (ws.readyState !== ws.OPEN) return;
      if (query.since === undefined) {
        ws.send(await oldSnapshot());
        legacy.add(ws);
        return;
      }
      const missed = query.since ? await db.since(query.log ?? "", Number(query.since)) : null;
      ws.send(JSON.stringify(missed ? { type: "changes", after: Number(query.since), changes: missed } : { type: "snapshot", ...(await db.snapshot()) }));
      if (extensionsText) ws.send(extensionsText);
      listeners.add(ws);
    });
  } catch (error) {
    console.error("sync connect", error);
    ws.close(1011);
    return;
  }
  unframed.add(ws);
  void frame();
}

// The process is stopping: close every socket, so the apps reconnect to the desk that comes next (code 1012, restart).
export function closeAll() {
  for (const ws of [...listeners, ...legacy]) ws.close(1012);
  listeners.clear();
  legacy.clear();
}
