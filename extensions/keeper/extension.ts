import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as desk from "desk";
import { type Engine, run } from "./engine.ts";

const EVERY = 60_000;
const FILES = fileURLToPath(new URL("./web/files", import.meta.url));
const HERE = "http://127.0.0.1:8768", NOWHERE = "http://127.0.0.1:9";
const ASKED = ["GET decision", "POST answer"];

interface Week { left: number | null; allowance: number; until: string | null; food: number; free: number | null }
type Said = "accept" | "refuse" | null;
interface Decision {
  id: number; kind: string; title: string; why: string; said: Said; accept: string; refuse: string; done: string; after: string;
  at: number; ends: number | null; until: number | null;
}

export async function activate(context: desk.ExtensionContext) {
  const trying = context.extensionMode === desk.ExtensionMode.Test;
  const set = () => desk.workspace.getConfiguration("keeper").get<string>("url", HERE);
  const own = () => set() === HERE;
  let up: string | null = null;
  const url = () => (own() ? up ?? (trying ? NOWHERE : HERE) : set());
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 120);
  item.name = "Keeper";
  item.tooltip = "Free to spend until Sunday";
  item.command = "keeper.open";
  context.subscriptions.push(item);

  let down = false;
  const ask = (path: string, query = "", init: RequestInit = {}) =>
    fetch(`${url()}/api/keeper/${path}${query ? `?${query}` : ""}`, { signal: AbortSignal.timeout(15_000), ...init });

  async function answer({ method, path, query, body }: desk.PageRequest): Promise<desk.PageAnswer> {
    if (!ASKED.includes(`${method} ${path}`)) return { status: 404, body: { detail: "desk asks keeper only for its decision. The rest is in keeper's own app." } };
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
  const letIn = () => {
    door?.dispose();
    door = desk.window.registerApp("keeper", { url: url(), files: FILES });
  };
  const onUp = (at: string) => {
    const was = url();
    up = at;
    if (was !== at) letIn();
    void look();
  };
  let engine: Engine | null = null;
  const follow = () => {
    if (own() && !engine) {
      engine = run(trying ? { port: 0, data: join(process.env.DESK_DATA!, "keeper"), from: join(homedir(), ".local/share/keeper"), onUp } : { port: Number(new URL(HERE).port), onUp });
    } else if (!own()) {
      engine?.stop();
      engine = up = null;
    }
    letIn();
    if (!engine || up) void look();
  };
  context.subscriptions.push({ dispose: () => { engine?.stop(); door?.dispose(); } });

  context.subscriptions.push(desk.chats.keepOneChat("keeper"));
  context.subscriptions.push(desk.window.registerPageProvider("keeper", { answer }));
  follow();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("keeper")) follow();
  }));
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
