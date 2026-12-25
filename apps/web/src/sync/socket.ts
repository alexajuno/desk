import type { SwitchApp } from "luic";
import type { IssuePageData } from "../issues/IssueView";
import { dock } from "../store/dock";
import { extensions, type BarItem, type Command, type ExtensionPage } from "../store/extensions";
import { frame, type FrameData } from "../store/frame";
import type { IssueStore, SyncMessage } from "../store/issues";
import { reloadPages } from "../store/ui";
import { syncConnected } from "../sessions/opening";
import { drawn, lastKept } from "./early";
import { served } from "./newer";
import { shown } from "./shown";

// The one connection to desk (the server's sync.ts): every row and the frame on connect, then each change as it is
// written. On a drop, such as desk restarting, try again each second, naming the last change applied. The pages fetch themselves again,
// since what they show besides the rows may have moved meanwhile, and desk is told again which issue the app shows
// (sync/shown.ts), whose page it pushes.
export function connect(store: IssueStore, again = false) {
  const since = store.log ? `log=${encodeURIComponent(store.log)}&since=${store.seq}` : (!again && lastKept()) || "log=&since=";
  let early: Promise<void> | null = again ? null : drawn;
  void early?.then(() => { early = null; });
  const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/sync?${since}`);
  let older = false;
  socket.onopen = () => {
    store.setConnected(true);
    syncConnected(true);
    shown.attach(socket);
    if (again) void reloadPages();
  };
  socket.onmessage = (event) => {
    if (early) void early.then(() => take(event));
    else take(event);
  };
  const take = (event: MessageEvent) => {
    const message = JSON.parse(event.data) as SyncMessage | { type: "frame"; frame: FrameData } | { type: "page"; slug: string; page: IssuePageData | null }
      | { type: "extensions"; bar: BarItem[]; commands: Command[]; pages: ExtensionPage[]; apps?: SwitchApp[] };
    if (message.type === "frame") return frame.take(message.frame);
    if (message.type === "extensions") return extensions.take(message);
    if (message.type === "page") return shown.take(message.slug, message.page);
    if ("app" in message && message.app !== undefined) served(message.app, message.version);
    if (message.type === "snapshot" && !message.rows) older = olderDesk();
    if (!older && !store.apply(message)) socket.close(); // a change missed: connect again, asking for it
  };
  socket.onclose = () => {
    store.setConnected(false);
    syncConnected(false);
    setTimeout(() => connect(store, true), 1000);
  };
}

// A desk from before the log (19 Oct), such as a branch tried that began before it, sends its rows another way, which
// the app it serves reads: so reload to that app, once a minute at most.
function olderDesk(): true {
  if (Date.now() - Number(sessionStorage.olderDeskAt ?? 0) > 60_000) {
    sessionStorage.olderDeskAt = Date.now();
    location.reload();
  }
  return true;
}
