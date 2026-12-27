// How long a chat took to open, from the click or key that asked for it to its conversation drawn, and where that time
// went. An open slower than SLOW is sent to rein, which writes it to its log (the server's app.ts, slow-open): coming
// back to a chat took about 10 s on the laptop and the phone alike, which no test copy showed ("it happens on returning
// a session", the user, 19 Nov).
import { postJson } from "../api/http";
import { phone } from "../lib/phone";

const SLOW = 2000; // ms from the input to the conversation drawn
const FRESH_INPUT = 30_000; // ms an input stays the cause of a chat that comes on screen after it

const now = () => performance.now();
let input = 0; // the user's last click, tap or key
let visibleAt = 0; // when the tab last came back into view, 0 while it never left
let syncUp = false;
let syncAt = 0; // when the sync socket last connected
const longTasks: [number, number][] = []; // start and length of each long task since the page loaded

addEventListener("pointerdown", () => { input = now(); }, { capture: true });
addEventListener("keydown", () => { input = now(); }, { capture: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden) visibleAt = now(); });
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) longTasks.push([e.startTime, e.duration]);
    if (longTasks.length > 500) longTasks.splice(0, longTasks.length - 500);
  }).observe({ type: "longtask", buffered: true });
} catch {
  // a browser with no long tasks to watch
}

export function syncConnected(up: boolean) {
  syncUp = up;
  if (up) syncAt = now();
}

interface Open {
  input: number | null;
  mounted: number;
  moved?: number; // the screen's transition, from its start until the chat's DOM was in (Dock.tsx, move)
  socket?: number;
  opened?: number;
  hello?: number;
  bytes?: number;
  items?: number;
  server?: { read: number; meta: number };
  sync: boolean;
  sinceSync: number | null;
  sinceVisible: number | null;
  done?: boolean;
}

const opens = new Map<string, Open>();
let lastMove: { start: number; end: number } | null = null;

// The chat's view came on screen.
export function mounted(id: string) {
  const at = now(), cause = at - input < FRESH_INPUT ? input : null;
  opens.set(id, { input: cause, mounted: at, sync: syncUp, sinceSync: cause && syncAt ? cause - syncAt : null,
    sinceVisible: cause && visibleAt ? cause - visibleAt : null });
}

export function moved(start: number, end: number) {
  lastMove = { start, end };
}

export function socketNew(id: string) {
  const o = opens.get(id);
  if (o && !o.socket) o.socket = now();
}

export function socketOpen(id: string) {
  const o = opens.get(id);
  if (o && !o.opened) o.opened = now();
}

export function hello(id: string, bytes: number, items: number, server?: { read: number; meta: number }) {
  const o = opens.get(id);
  if (o && !o.hello) Object.assign(o, { hello: now(), bytes, items, server });
}

// The conversation is on screen: measured at the next frame, and sent when slow.
export function drawn(id: string, held: { chats: number; items: number }) {
  const o = opens.get(id);
  if (!o || o.done) return;
  o.done = true;
  requestAnimationFrame(() => {
    const end = now(), from = o.input ?? o.mounted;
    opens.delete(id);
    if (end - from < SLOW) return;
    const long = longTasks.filter(([s, d]) => s + d > from && s < end);
    const ms = (a?: number, b?: number) => (a !== undefined && b !== undefined ? Math.round(b - a) : null);
    const move = lastMove && lastMove.end >= from && lastMove.start <= o.mounted ? lastMove : null;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    void postJson("/api/page/slow-open", {
      session: id,
      total: Math.round(end - from),
      to_mount: ms(o.input ?? undefined, o.mounted), // the route's data, the screen's transition and React drawing the view
      transition: move ? Math.round(move.end - move.start) : null,
      to_socket: ms(o.mounted, o.socket),
      to_open: ms(o.socket, o.opened),
      to_hello: ms(o.opened ?? o.mounted, o.hello),
      to_drawn: ms(o.hello ?? o.mounted, end),
      bytes: o.bytes ?? null, items: o.items ?? null, server: o.server ?? null,
      long_total: Math.round(long.reduce((n, [, d]) => n + d, 0)), long_max: Math.round(Math.max(0, ...long.map(([, d]) => d))),
      sync_up: o.sync, since_sync: o.sinceSync === null ? null : Math.round(o.sinceSync),
      since_visible: o.sinceVisible === null ? null : Math.round(o.sinceVisible),
      since_load: Math.round(from),
      phone: phone.matches,
      held_chats: held.chats, held_items: held.items,
      heap_mb: memory ? Math.round(memory.usedJSHeapSize / 1048576) : null,
    }).catch(() => {});
  });
}
