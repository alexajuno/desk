// A page's WebSocket to one session, in the words the chat's panel speaks (live.ts), so that the page draws it with the
// chat's own view: hello with the transcript so far, then items, stream, working, tasks, status and meta as they come.
// What the page sends goes to the routes beside it (app.ts).
//
// Claude's own messages come from the SDK. The user's, and what Claude Code noted between them, only the transcript
// says: what it gained is read before each message that comes, so that a message is drawn before its reply.
import type { WebSocket } from "ws";
import { HOME } from "../config.ts";
import * as live from "../live.ts";
import * as models from "../models.ts";
import * as transcript from "../transcript.ts";
import type { Entry, Item } from "../transcript.ts";
import * as session from "./session.ts";

// The session as the chat's head and composer show it: no desk chat's meta, since desk adds nothing to it.
async function meta(id: string) {
  const [cwd, runs, { title }] = await Promise.all([session.folderOf(id), session.runs(id), live.meta(id)]);
  return { id, title, cwd, folder: cwd.startsWith(HOME) ? `~${cwd.slice(HOME.length)}` : cwd, issue: null, chat: false, agent: null, bare: true, picked: false, runs,
    usage: { context: session.contextOf(id) ?? models.outright(id).context } };
}

const CLAUDES = new Set(["text", "thinking", "tool", "result"]); // the items the SDK's messages bring

export async function connect(ws: WebSocket, id: string) {
  live.watchShown(ws, id);
  const sent = new Set<string>(); // the items' keys the page has, so each comes once from whichever source is first
  const fresh = (items: Item[]) => items.filter((i) => !sent.has(i.key) && sent.add(i.key));
  const say = (event: Record<string, unknown>) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event)); };
  const give = (items: Item[]) => {
    const added = fresh(items);
    if (added.length) say({ type: "items", items: added });
  };

  let path: string | null = null, readTo = 0;
  const gained = (from: (i: Item) => boolean) => {
    const now = transcript.pathOf(id);
    if (now !== path) [path, readTo] = [now, 0]; // a new session's begins with its first message
    if (!path) return;
    const [entries, next] = transcript.read(path, readTo);
    readTo = next;
    give(entries.flatMap(transcript.itemsOf).filter(from));
  };

  const hear = (event: session.Event) => {
    if (event.type === "message") {
      const m = event.message!;
      if (m.type === "stream_event") return; // told as streamed.ts draws it
      gained((i) => !CLAUDES.has(i.t));
      if (m.type === "assistant" || m.type === "user") give(transcript.itemsOf(m as Entry));
    } else if (event.type === "moved") void meta(id).then((m) => say({ type: "meta", meta: m }));
    else say(event);
  };

  // Events that come while hello is put together wait for it; those it tells already are left out.
  let waiting: session.Event[] | null = [];
  const unwatch = session.watch(id, (event) => (waiting ? waiting.push(event) : hear(event)));
  ws.on("close", unwatch);
  const m = await meta(id), now = await session.now(id);
  const missed = waiting.filter((e) => e.type === "message" || e.type === "moved");
  waiting = null;
  const [items, at, to] = transcript.items(id);
  for (const i of items) sent.add(i.key);
  [path, readTo] = [at, to];
  say({ type: "hello", meta: m, items, working: Boolean(now?.working), asks: [], partial: now?.partial ?? [] });
  if (now) say({ type: "working", ...now });
  for (const event of missed) hear(event);
}
