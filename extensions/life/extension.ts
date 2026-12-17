import * as desk from "desk";

const EVERY = 60_000;
const HERE = "http://127.0.0.1:8768";

interface Week {
  started: boolean;
  allowance: number;
  spent: number;
  held: number;
  food: number;
  free: number | null;
}

export async function activate(context: desk.ExtensionContext) {
  const url = () => desk.workspace.getConfiguration("life").get<string>("url", HERE);
  const readOnly = () => context.extensionMode === desk.ExtensionMode.Test && url() === HERE;
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 120);
  item.name = "Life";
  item.tooltip = "Free to spend until Sunday";
  item.command = "workbench.view.extension.life";
  context.subscriptions.push(item);

  let shown = false, down = false;
  const show = () => {
    if (shown) return;
    shown = true;
    context.subscriptions.push(desk.window.registerPageProvider("life", { answer }));
  };

  async function answer({ method, path, query, body }: desk.PageRequest): Promise<desk.PageAnswer> {
    if (method !== "GET" && readOnly()) return { status: 403, body: { detail: "A test desk reads your real numbers and changes none. Set life.url to a copy's address to try a change." } };
    let res: Response;
    try {
      res = await fetch(`${url()}/api/life${path ? `/${path}` : ""}${query ? `?${query}` : ""}`, {
        method, signal: AbortSignal.timeout(15_000), ...(method === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }),
      });
    } catch {
      return { status: 503, body: { detail: "life-calc is not answering." } };
    }
    const said = (await res.json()) as { error?: string };
    if (method !== "GET" && res.ok) void look();
    return { status: res.status, body: res.ok ? said : { detail: said.error ?? `life-calc answered ${res.status}` } };
  }

  async function look() {
    try {
      const res = await fetch(`${url()}/api/life/week`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      draw(item, (await res.json()) as Week);
      show();
      if (!context.globalState.get("seen")) await context.globalState.update("seen", true);
      if (down) console.log("desk: life-calc answers again");
      down = false;
    } catch (error) {
      if (!down) console.error("desk: reading life-calc", (error as Error).message);
      down = true;
      item.hide();
    }
  }

  if (context.globalState.get("seen")) show();
  void look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("life")) void look();
  }));
}

function draw(item: desk.StatusBarItem, w: Week) {
  if (!w.started || w.free === null) return item.hide();
  const used = w.allowance ? Math.min(100, Math.round(((w.spent + w.held + w.food) / w.allowance) * 100)) : 100;
  item.text = `Week $(ring-${used}) ${w.free >= 1e6 ? `${Number((w.free / 1e6).toFixed(1))}M` : `${Math.round(w.free / 1e3)}k`}`;
  item.show();
}
