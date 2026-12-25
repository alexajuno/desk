import { fileURLToPath } from "node:url";
import * as desk from "desk";

const EVERY = 60_000;
const FILES = fileURLToPath(new URL("./web/files", import.meta.url));
const HERE = "http://127.0.0.1:8768";
const ASKED = ["GET decision", "POST answer"];
const LOOKING = "A test desk reads your real numbers and changes none. Set keeper.url to a copy's address to try a change.";

interface Week { left: number | null; allowance: number; until: string | null; food: number; free: number | null }
type Said = "accept" | "refuse" | null;
interface Decision {
  id: number; kind: string; title: string; why: string; said: Said; accept: string; refuse: string; done: string; after: string;
  at: number; ends: number | null; until: number | null;
}

export async function activate(context: desk.ExtensionContext) {
  const url = () => desk.workspace.getConfiguration("keeper").get<string>("url", HERE);
  const readOnly = () => context.extensionMode === desk.ExtensionMode.Test && url() === HERE;
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 120);
  item.name = "Keeper";
  item.tooltip = "Free to spend until Sunday";
  item.command = "keeper.open";
  context.subscriptions.push(item);

  let shown = false, down = false;
  const show = () => {
    if (shown) return;
    shown = true;
    context.subscriptions.push(desk.window.registerPageProvider("keeper", { answer }));
  };

  const ask = (path: string, query = "", init: RequestInit = {}) => {
    const words = new URLSearchParams(query);
    if (readOnly() && !words.has("at")) words.set("at", localTime(new Date()));
    return fetch(`${url()}/api/keeper/${path}${words.size ? `?${words}` : ""}`, { signal: AbortSignal.timeout(15_000), ...init });
  };

  async function answer({ method, path, query, body }: desk.PageRequest): Promise<desk.PageAnswer> {
    if (!ASKED.includes(`${method} ${path}`)) return { status: 404, body: { detail: "desk asks keeper only for its decision. The rest is in keeper's own app." } };
    if (method !== "GET" && readOnly()) return { status: 403, body: { detail: LOOKING } };
    let res: Response;
    try {
      res = await ask(path, query, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    } catch {
      return { status: 503, body: { detail: "keeper is not answering." } };
    }
    const said = (await res.json()) as { error?: string };
    if (method !== "GET" && res.ok) await look();
    return { status: res.status, body: res.ok ? said : { detail: said.error ?? `keeper answered ${res.status}` } };
  }

  async function read<T>(path: string): Promise<T> {
    const res = await ask(path);
    if (!res.ok) throw new Error(`it answered ${res.status}`);
    return (await res.json()) as T;
  }

  async function look() {
    try {
      drawWeek(item, await read<Week>("week"));
      show();
      if (!context.globalState.get("seen")) await context.globalState.update("seen", true);
      const { decision } = await read<{ decision: Decision | null }>("decision");
      await desk.window.setInboxItem("keeper", decision && inInbox(decision));
      if (decision?.until) await desk.window.quietUntil(decision.said === "accept" ? decision.until : null);
      if (down) console.log("desk: keeper answers again");
      down = false;
    } catch (error) {
      if (!down) console.error("desk: reading keeper", (error as Error).message);
      down = true;
      item.hide();
    }
  }

  let door: desk.Disposable | null = null;
  const refuse = (method: string, path: string) => {
    if (!readOnly()) return null;
    const { pathname, searchParams } = new URL(path, HERE);
    const reads = method === "GET" && !pathname.startsWith("/api/keeper/agent") && (pathname !== "/api/keeper/decision" || Boolean(searchParams.get("at")));
    return reads ? null : LOOKING;
  };
  const letIn = () => {
    door?.dispose();
    const app = desk.window.registerApp("keeper", { url: url(), files: FILES, refuse });
    door = readOnly() ? app : desk.Disposable.from(app, desk.chats.registerChatClient("keeper", url()));
  };
  letIn();
  context.subscriptions.push({ dispose: () => door?.dispose() });

  if (context.globalState.get("seen")) show();
  void look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration("keeper")) return;
    letIn();
    void look();
  }));
}

function localTime(d: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

function inInbox(d: Decision): desk.InboxItem {
  const taken = d.said === "accept";
  const say = (said: Said) => ({ path: "answer", body: { id: d.id, said } });
  return {
    id: `${d.kind}-${d.id}`, title: taken ? d.done : d.title, says: taken ? d.after : d.why, at: d.at, ends: d.ends, settled: d.said !== null,
    actions: [{ title: d.accept, ...say("accept"), done: { title: d.done, body: d.after } }, { title: d.refuse, ...say("refuse") }],
  };
}

function drawWeek(item: desk.StatusBarItem, w: Week) {
  if (w.free === null) return item.hide();
  const used = w.allowance ? Math.max(0, Math.min(100, Math.round((1 - w.free / w.allowance) * 100))) : 100;
  item.text = `Week $(ring-${used}) ${!w.free ? "0" : w.free >= 1e6 ? `${Number((w.free / 1e6).toFixed(1))}M` : `${Math.round(w.free / 1e3)}k`}`;
  item.show();
}
