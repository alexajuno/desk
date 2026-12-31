// Sync for the app (ported from rein/sync.py): a WebSocket that gives the app every row it holds, chats and the
// Inbox's, then each changed row the moment it is written, numbered in this run of rein (db.ts), whoever made it: a
// page, a script's curl, or rein itself. The app's own changes go through the JSON API and come back this way, like
// everyone else's. An app that lost rein, as when rein restarts, connects again with the last change it applied.
//
//     /api/sync?log=<log>&since=<seq>     the run and the last change the app applied; a new tab sends both empty
//
//     {"type": "snapshot", "log": "<log>", "seq": 812, "rows": {"chats": [<chat>, ...], "inbox": [<row>, ...]}}
//     {"type": "changes", "after": 811, "changes": [{"seq": 812, "kind": "chats", "key": "<id>", "row": <chat>}, ...]}
//     {"type": "frame", "frame": <frame>}                         on connect, then when it changed
//     {"type": "waits", "waits": {"<session>": <count>, ...}}     on connect, then when it changed
//
// Each "changes" goes on from the one before it, whose last change is its "after": an app that holds another seq missed
// some, and connects again to get them. A row is the table's, less what the app is not sent (db.ts, HELD); a deleted row
// comes as null. A <frame> is the sidebar's sessions (pages.ts, framePage), which no table holds yet.
import type { WebSocket } from "ws";
import * as agents from "./agents.ts";
import * as db from "./db.ts";
import * as live from "./live.ts";
import * as pages from "./pages.ts";
import * as push from "./push.ts";
import * as turns from "./turns.ts";
import * as web from "./web.ts";

const listeners = new Set<WebSocket>();

// Each write's changes, as it commits, to every app: still under db.locked, so an app joining sees them in order.
function told(changes: db.Change[], after: number) {
  const message = JSON.stringify({ type: "changes", after, changes });
  for (const ws of listeners) ws.send(message);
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
// A session that starts or stops working, or asks you something, changes no row the app holds, yet the Inbox and the
// list say it. So the frame goes again after every write that changed a row of any table (db.onCommit), such as the
// line's, and on each word from the session host: a turn started or ended, a question waits, a process ended (turns.ts).
// (While a host of older code runs, which says nothing, turns.ts looks again every few seconds instead, until it gives
// way.)

let frameText = ""; // the frame as the apps were last told
// The apps that connected since, told no frame yet: the next one goes to them even when it is the last one again. An app
// that connects waits for a frame worked out afresh rather than the last, which can be a while old: its sidebar's chats
// then reordered a second after the page drew (25 Oct).
const unframed = new Set<WebSocket>();

async function frameNow() {
  if (!listeners.size) {
    frameText = ""; // an app that connects next is told afresh
    if (!(await push.wanted())) return;
  }
  if (!turns.knows()) await agents.live(true); // the frame's own asks of the host reuse this answer
  if (!listeners.size) {
    await pages.notifications();
    return;
  }
  const text = JSON.stringify(await pages.framePage());
  const to = text === frameText ? [...unframed] : [...listeners];
  unframed.clear();
  frameText = text;
  const message = `{"type":"frame","frame":${text}}`;
  for (const ws of to) if (ws.readyState === ws.OPEN) ws.send(message);
}

const frame = serial("sync frame", frameNow);

// Something the frame shows changed that no write says: tell the apps now.
export const frameChanged = () => void frame();

// Tell the apps each write, and the frame after it and after each word from the host; and the open chats.
export async function start() {
  db.onWrite(told);
  db.onCommit(() => {
    void frame();
    live.moved(null);
  });
  turns.onChange((sessions) => {
    void frame();
    live.moved(sessions);
  });
}

let waitsText = "";

export function waits(waits: object) {
  const text = JSON.stringify({ type: "waits", waits });
  if (text === waitsText) return;
  waitsText = text;
  for (const ws of listeners) ws.send(text);
}

// A connected app: every row, or what it missed since the change it names, and the frame; then each change until it
// leaves.
export async function connect(ws: WebSocket, query: Record<string, string | undefined>) {
  const leave = () => {
    listeners.delete(ws);
    unframed.delete(ws);
  };
  ws.on("close", leave);
  ws.on("error", leave);
  try {
    await db.locked(async () => {
      if (ws.readyState !== ws.OPEN) return;
      const missed = query.since ? await db.since(query.log ?? "", Number(query.since)) : null;
      ws.send(JSON.stringify({ app: web.build(), version: web.VERSION, ...(missed ? { type: "changes", after: Number(query.since), changes: missed } : { type: "snapshot", ...(await db.snapshot()) }) }));
      if (waitsText) ws.send(waitsText);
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

// The process is stopping: close every socket, so the apps reconnect to the rein that comes next (code 1012, restart).
export function closeAll() {
  for (const ws of listeners) ws.close(1012);
  listeners.clear();
}
