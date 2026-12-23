import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { SCENES, type Scene, type Step } from "./style-diff-scenes.ts";

const HELP = `Draws desk's screens with two builds of the web app on one desk's data, and lists every element whose computed style differs.

  node scripts/style-diff.ts --server http://127.0.0.1:8799 --base ~/.cache/desk/stylex-base [--head dist]
      [--scenes inbox,issues] [--themes linear:dark,paper:light] [--widths desk,phone] [--out file] [--shots dir]

--server  a running desk: its API and data serve both builds
--base    the build to compare against, a dist folder
--head    the build under test, apps/web/dist by default
--scenes  names from scripts/style-diff-scenes.ts, all by default; a name ending in * matches its prefix
--themes  palette:mode pairs, every palette in dark and light by default
--widths  desk (1436x862), phone (390x844), both by default
--out     also write the report to this file
--shots   save a screenshot of each side where they differ
--every   with --shots, save one of every drawing, to see what each scene draws

STYLE_DIFF_IDS=1 prints what each path's placeholder stands for on this server.`;

const { values: args } = parseArgs({
  options: {
    server: { type: "string" }, base: { type: "string" }, head: { type: "string" },
    scenes: { type: "string" }, themes: { type: "string" }, widths: { type: "string" },
    out: { type: "string" }, shots: { type: "string" }, every: { type: "boolean" }, help: { type: "boolean" },
  },
});
if (args.help || !args.server || !args.base) {
  console.log(HELP);
  process.exit(args.help ? 0 : 2);
}
const home = (p: string) => resolve(p.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
const server = args.server.replace(/\/$/, "");
const builds = { base: home(args.base), head: home(args.head ?? new URL("../dist", import.meta.url).pathname) };
for (const dir of Object.values(builds)) if (!existsSync(join(dir, "index.html"))) throw new Error(`${dir} holds no index.html: build it first`);

const PALETTES = ["linear", "paper", "oneui", "jetbrains", "noel"];
const themes = (args.themes?.split(",") ?? PALETTES.flatMap((p) => [`${p}:dark`, `${p}:light`])).map((t) => t.split(":") as [string, string]);
const WIDTHS = {
  desk: { viewport: { width: 1436, height: 862 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
} as const;
const widths = (args.widths?.split(",") ?? Object.keys(WIDTHS)) as (keyof typeof WIDTHS)[];
const wanted = args.scenes?.split(",");
const scenes = SCENES.filter((s) => !wanted || wanted.some((w) => (w.endsWith("*") ? s.name.startsWith(w.slice(0, -1)) : s.name === w)));

const PROPS = [
  "display", "position", "top", "right", "bottom", "left", "z-index", "float", "box-sizing",
  "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "order", "align-items", "align-self", "align-content",
  "justify-content", "justify-items", "justify-self", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows",
  "grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end", "grid-auto-flow", "place-self",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "min-width", "max-width", "min-height", "max-height", "aspect-ratio",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "outline-style", "outline-width", "outline-color", "outline-offset",
  "overflow-x", "overflow-y", "text-overflow", "white-space", "word-break", "overflow-wrap", "-webkit-line-clamp",
  "color", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-clip",
  "opacity", "visibility", "box-shadow", "filter", "backdrop-filter", "mix-blend-mode", "mask-image", "clip-path",
  "font-family", "font-size", "font-weight", "font-style", "font-variant-numeric", "font-feature-settings", "line-height", "letter-spacing",
  "text-align", "text-decoration-line", "text-decoration-color", "text-transform", "text-indent", "vertical-align", "list-style-type",
  "cursor", "pointer-events", "user-select", "transform", "translate", "scale", "rotate",
  "transition-property", "transition-duration", "transition-timing-function", "transition-delay", "animation-name", "animation-duration",
  "fill", "stroke", "stroke-width", "object-fit", "object-position", "content", "caret-color", "accent-color",
  "scrollbar-width", "scrollbar-color", "scrollbar-gutter", "appearance", "resize", "inset-inline-start", "will-change", "contain",
  "container-type", "table-layout", "border-collapse", "border-spacing", "tab-size", "hyphens", "isolation",
];

type Dump = { paths: string[]; desc: string[]; rows: string[][] };

function dump(props: string[]): Dump {
  const paths: string[] = [], desc: string[] = [], rows: string[][] = [];
  const laid = /^(?:margin|padding|top|right|bottom|left|inset|grid-template)/;
  const read = (cs: CSSStyleDeclaration, el?: HTMLElement) => {
    const map = el?.computedStyleMap?.();
    return props.map((p) => {
      if (el?.style?.getPropertyValue(p)) return "(set by script)";
      if (map && laid.test(p)) return map.get(p)?.toString() ?? cs.getPropertyValue(p);
      if (p === "animation-name") return cs.getPropertyValue(p).split(", ").map((n) => (n === "none" ? n : "(keyframes)")).join(", ");
      return cs.getPropertyValue(p);
    });
  };
  const say = (el: Element) => {
    const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter((c) => c && !/^x[a-z0-9]{5,}$/.test(c)).slice(0, 3).join(".") : "";
    const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${text ? ` "${text}"` : ""}`;
  };
  const walk = (el: Element, path: string) => {
    const cs = getComputedStyle(el);
    paths.push(path); desc.push(say(el)); rows.push(read(cs, el as HTMLElement));
    if (cs.display === "none") return;
    for (const pseudo of ["::before", "::after", "::marker", "::placeholder"]) {
      const ps = getComputedStyle(el, pseudo);
      const content = ps.getPropertyValue("content");
      if (pseudo === "::placeholder" ? !(el as HTMLInputElement).placeholder : content === "none" || content === "normal") continue;
      paths.push(path + pseudo); desc.push(say(el) + pseudo); rows.push(read(ps));
    }
    const seen: Record<string, number> = {};
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "link") continue;
      const n = (seen[tag] = (seen[tag] ?? 0) + 1);
      walk(child, `${path}>${tag}${n > 1 ? n : ""}`);
    }
  };
  walk(document.documentElement, "html");
  return { paths, desc, rows };
}

const TYPES: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json",
};

async function open(browser: Browser, width: keyof typeof WIDTHS, dist: string, palette: string, mode: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ ...WIDTHS[width], reducedMotion: "reduce", timezoneId: "Asia/Ho_Chi_Minh", locale: "en-US" });
  await context.addInitScript(([p, m]) => {
    if (!sessionStorage.styleDiff) { localStorage.clear(); localStorage.palette = p; localStorage.theme = m; sessionStorage.styleDiff = "1"; }
  }, [palette, mode]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date("2026-12-13T12:00:00+07:00"));
  await page.routeWebSocket(/\/api\/sync/, (socket) => {
    const real = socket.connectToServer();
    real.onMessage((message) => socket.send(JSON.stringify({ ...JSON.parse(String(message)), app: "" })));
  });
  await page.route(`${server}/**`, async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.resourceType() === "document") return route.fulfill({ path: join(dist, "index.html"), contentType: "text/html" });
    if (path.startsWith("/api/") || path === "/") return route.continue();
    const file = join(dist, decodeURIComponent(path));
    if (existsSync(file) && statSync(file).isFile()) {
      return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
    }
    return route.continue();
  });
  return { context, page };
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 3; i++) {
      for (const a of document.getAnimations()) { try { a.finish(); } catch { a.cancel(); } }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
}

async function act(page: Page, steps: Step[] = []) {
  for (const step of steps) {
    const [kind, a, b] = step;
    if (kind === "click") await page.locator(a).first().click();
    else if (kind === "context") await page.locator(a).first().click({ button: "right" });
    else if (kind === "hover") await page.locator(a).first().hover();
    else if (kind === "press") await page.keyboard.press(a);
    else if (kind === "eval") await page.evaluate(a);
    else if (kind === "type") await page.locator(a).first().fill(b ?? "");
    else if (kind === "wait") await page.waitForTimeout(Number(a));
    else if (kind === "waitFor") await page.locator(a).first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(120);
  }
}

const fill = (scene: Scene, ids: Record<string, string>) => {
  const missing = [...scene.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !(k in ids));
  return missing.length ? null : scene.path.replace(/\{(\w+)\}/g, (_, k) => ids[k]);
};

async function placeholders(): Promise<Record<string, string>> {
  const get = async (p: string) => (await fetch(server + p)).json();
  const issues: { slug: string; session?: string; state: string; parent?: string | null }[] = [...await get("/api/issues"), ...await get("/api/issues?state=all")];
  const ids: Record<string, string> = {};
  const withChat = issues.find((i) => i.session);
  if (withChat) { ids.issue = withChat.slug; ids.session = withChat.session!; }
  const done = issues.find((i) => i.state === "done");
  if (done) ids.done = done.slug;
  const parent = issues.find((i) => issues.some((c) => c.parent === i.slug));
  if (parent) ids.parent = parent.slug;
  const plain = issues.find((i) => !i.session);
  if (plain) ids.plain = plain.slug;
  const own = issues.filter((i) => !i.session);
  const fresh = own.find((i) => i.state === "backlog");
  if (fresh) ids.fresh = fresh.slug;
  const kin = own.find((i) => issues.some((c) => c.parent === i.slug));
  if (kin) ids.kin = kin.slug;
  const waits = own.find((i) => i.state === "waiting");
  if (waits) ids.waits = waits.slug;
  for (const i of own.filter((i) => i.state === "running")) {
    if ((await get(`/api/page/issue/${i.slug}`)).reviewing) { ids.review = i.slug; break; }
  }
  for (const i of issues.filter((i) => i.session && i.state === "done")) {
    const page: { issue: { link?: string }; landed?: string } = await get(`/api/page/issue/${i.slug}`);
    if (page.issue.link && page.landed) { ids.linked = i.slug; break; }
  }
  const agents: { name: string }[] = await get("/api/agents");
  for (const a of agents) if (!ids.agent && (await get(`/api/page/agent/${a.name}`)).chats?.length) ids.agent = a.name;
  const need = new Set(scenes.flatMap((s) => [...s.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1])));
  if (need.has("mates") || need.has("lead")) {
    for (const i of issues) {
      if (!i.session || ids.mates || !(await get(`/api/live/${i.session}/teammates`)).length) continue;
      ids.mates = i.slug;
      ids.lead = i.session;
    }
  }
  if (need.has("came")) {
    const chats = (await syncRows()).chats ?? [];
    const named = chats.filter((c) => c.session && c.named && !c.deleted && !c.lead).sort((a, b) => b.created.localeCompare(a.created)).slice(0, 30);
    for (const c of named) {
      const items = await liveItems(c.session!);
      if (items.some((i) => i.t === "came" && (i.came?.said?.length ?? 0) > 1)) { ids.came = c.session!; break; }
    }
  }
  if (need.has("threads") || need.has("review")) {
    const threads = ((await syncRows()).diff_threads ?? []) as { session: string }[];
    for (const session of new Set(threads.map((t) => t.session))) {
      if (!ids.review && (await liveItems(session)).some((i) => i.t === "you" && i.text?.includes("\n\nAnswer each thread on its lines:"))) ids.review = session;
      if (!ids.threads && (await get(`/api/page/session/${session}/changes`)).steps?.length) ids.threads = session;
    }
  }
  const known = new Set(issues.map((i) => i.slug));
  const synced = await syncRows();
  const rows = synced.inbox ?? [];
  const still = new Date(Date.now() - 3 * 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 19);
  const chats = (synced.chats ?? []).filter((c) => !c.deleted && c.updated < still).sort((a, b) => b.updated.localeCompare(a.updated));
  const talked = new Set(rows.filter((r) => !r.issue && !r.agent && r.says === "replied").map((r) => r.slug));
  const plainChat = chats.find((c) => talked.has(c.id) && !c.issue && !c.agent && !c.lead);
  if (plainChat?.session) ids.chat = plainChat.session;
  const mate = chats.find((c) => c.lead);
  if (mate?.session) ids.mate = mate.session;
  const read = rows.filter((r) => !r.gone && r.read !== null && (!r.issue || known.has(r.slug))).sort((a, b) => b.at - a.at)[0];
  if (read) ids.inboxread = read.slug;
  Object.assign(ids, transcriptsOf(synced.chats ?? []), await changesOf(synced.chats ?? []), await filesOf((synced.issues ?? []).sort((a, b) => b.num - a.num).map((i) => i.slug)));
  return ids;
}

type Entry = { type?: string; message?: { content?: string | { type: string; text?: string }[] }; toolUseResult?: { structuredPatch?: unknown } };

function transcriptsOf(chats: ChatRow[]): Record<string, string> {
  const root = join(process.env.HOME ?? "", ".claude/projects"), where = new Map<string, string>(), ids: Record<string, string> = {};
  if (!existsSync(root)) return ids;
  for (const dir of readdirSync(root)) for (const f of readdirSync(join(root, dir))) if (f.endsWith(".jsonl")) where.set(f.slice(0, -6), join(root, dir, f));
  const blocksOf = (lines: Entry[]) => lines.flatMap((e) => (e.type === "assistant" && Array.isArray(e.message?.content) ? e.message.content : []));
  for (const c of chats) {
    const file = c.session && !c.deleted && !c.teammate ? where.get(c.session) : undefined;
    if (!file || statSync(file).size > 400_000) continue;
    const lines: Entry[] = readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    const fence = blocksOf(lines).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").indexOf("```");
    const patch = lines.findIndex((e) => e.toolUseResult?.structuredPatch);
    if (!ids.codechat && fence >= 0 && fence < 600) ids.codechat = c.session!;
    if (!ids.editchat && patch >= 0 && blocksOf(lines.slice(0, patch)).filter((b) => b.type === "tool_use").length <= 3) ids.editchat = c.session!;
    if (ids.codechat && ids.editchat) break;
  }
  return ids;
}

async function changesOf(chats: ChatRow[]): Promise<Record<string, string>> {
  const sessions = chats.filter((c) => c.session && !c.deleted).map((c) => c.session!).slice(0, 800);
  for (let i = 0; i < sessions.length; i += 16) {
    const found = await Promise.all(sessions.slice(i, i + 16).map(async (session) => {
      const d = await fetch(`${server}/api/page/session/${session}/changes`).then((r) => r.json()).catch(() => null);
      const files: { path: string; length?: number }[] = d?.whole?.files ?? [];
      return d?.steps?.length >= 2 && files.length >= 4 && files.length <= 20 && files.some((f) => f.path.includes("/") && f.length) ? session : null;
    }));
    const session = found.find(Boolean);
    if (session) return { changes: session };
  }
  return {};
}

async function filesOf(slugs: string[]): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const look = async (slug: string) => {
    const i: { files?: string[]; body?: string } = await fetch(`${server}/api/issues/${slug}`).then((r) => r.json()).catch(() => ({}));
    const found: Record<string, string> = {};
    if (/^```d2/m.test(i.body ?? "")) found.d2issue = slug;
    if (/\]\(https?:/.test(i.body ?? "")) found.linkissue = slug;
    for (const name of i.files ?? []) {
      if (name.endsWith(".d2")) found.d2file ??= `${slug}/f/${encodeURIComponent(name)}`;
      if (found.file || !name.endsWith(".md")) continue;
      const page: { toc?: string; body?: string } = await fetch(`${server}/api/page/file/${slug}/${encodeURIComponent(name)}`).then((r) => r.json()).catch(() => ({}));
      if (page.toc?.includes("<li>") && page.body?.includes("<pre")) found.file = `${slug}/f/${encodeURIComponent(name)}`;
    }
    return found;
  };
  for (let i = 0; i < slugs.length && Object.keys(ids).length < 4; i += 16) {
    for (const found of await Promise.all(slugs.slice(i, i + 16).map(look))) for (const [k, v] of Object.entries(found)) ids[k] ??= v;
  }
  return ids;
}

type InboxRow = { slug: string; issue: boolean; agent: string | null; says: string; read: number | null; gone: number | null; at: number };
type ChatRow = { id: string; session: string | null; issue: string | null; agent: string | null; lead: string | null; teammate: string | null; named: string | null; bare: boolean; kind: string | null; deleted: string | null; created: string; updated: string };
type IssueRow = { slug: string; num: number };

function syncRows(): Promise<{ inbox?: InboxRow[]; chats?: ChatRow[]; issues?: IssueRow[]; [table: string]: unknown[] | undefined }> {
  return new Promise((done) => {
    const ws = new WebSocket(`${server.replace(/^http/, "ws")}/api/sync?log=&since=`, { headers: { Origin: server } } as never);
    const stop = setTimeout(() => { ws.close(); done({}); }, 10000);
    ws.onmessage = (m) => {
      const d = JSON.parse(String(m.data));
      if (d.type !== "snapshot") return;
      clearTimeout(stop);
      ws.close();
      done(d.rows ?? {});
    };
    ws.onerror = () => { clearTimeout(stop); done([]); };
  });
}

type LiveItem = { t: string; text?: string; came?: { said?: unknown[] } };

function liveItems(session: string): Promise<LiveItem[]> {
  return new Promise((done) => {
    const ws = new WebSocket(`${server.replace(/^http/, "ws")}/api/live/${session}`, { headers: { Origin: server } } as never);
    const stop = setTimeout(() => { ws.close(); done([]); }, 10000);
    ws.onmessage = (m) => {
      clearTimeout(stop);
      ws.close();
      done(JSON.parse(String(m.data)).items ?? []);
    };
    ws.onerror = () => { clearTimeout(stop); done([]); };
  });
}

function compare(base: Dump, head: Dump) {
  const at = new Map(head.paths.map((p, i) => [p, i]));
  const changes = new Map<string, { n: number; where: string[] }>();
  const onlyBase: string[] = [];
  base.paths.forEach((p, i) => {
    const j = at.get(p);
    if (j === undefined) { onlyBase.push(`${p} ${base.desc[i]}`); return; }
    at.delete(p);
    PROPS.forEach((prop, k) => {
      const was = base.rows[i][k], now = head.rows[j][k];
      if (was === now) return;
      const key = `${prop}: ${was}  ->  ${now}`;
      const c = changes.get(key) ?? changes.set(key, { n: 0, where: [] }).get(key)!;
      c.n++;
      if (c.where.length < 4) c.where.push(`${base.desc[i]}  @ ${p.split(">").slice(-4).join(">")}`);
    });
  });
  const onlyHead = [...at.keys()].map((p) => `${p} ${head.desc[at.get(p)!]}`);
  return { changes, onlyBase, onlyHead };
}

const lines: string[] = [];
const say = (s: string) => { lines.push(s); console.log(s); };
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-features=LocalNetworkAccessChecks"] });
const ids = await placeholders();
if (process.env.STYLE_DIFF_IDS) console.log(ids);
let differing = 0, compared = 0;

for (const scene of scenes) {
  const path = fill(scene, ids);
  if (!path) { say(`\n## ${scene.name}: skipped, the server has nothing for ${scene.path}`); continue; }
  for (const width of widths) {
    if (scene.widths && !scene.widths.includes(width)) continue;
    const [p0, m0] = themes[0];
    const sides = await Promise.all([open(browser, width, builds.base, p0, m0), open(browser, width, builds.head, p0, m0)]);
    try {
      await Promise.all(sides.map(async ({ page }) => {
        await page.goto(server + path, { waitUntil: "networkidle" });
        await page.waitForSelector("#splash", { state: "detached", timeout: 15000 });
        await act(page, scene.steps);
        if (!scene.keepScroll) await page.evaluate(() => { for (const el of document.querySelectorAll("*")) if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } });
        await page.waitForTimeout(300);
      }));
    } catch (e) {
      say(`\n## ${scene.name} @ ${width}: could not draw (${(e as Error).message.split("\n")[0]})`);
      differing++;
      await Promise.all(sides.map((s) => s.context.close()));
      continue;
    }
    for (const [palette, mode] of themes) {
      await Promise.all(sides.map(async ({ page }) => {
        await page.evaluate(([p, m]) => { localStorage.palette = p; localStorage.theme = m; dispatchEvent(new StorageEvent("storage")); }, [palette, mode]);
        await settle(page);
      }));
      const draw = async () => {
        const [base, head] = await Promise.all(sides.map(({ page }) => page.evaluate(dump, PROPS)));
        return compare(base, head);
      };
      compared++;
      let found = await draw();
      if (found.changes.size || found.onlyBase.length || found.onlyHead.length) {
        await Promise.all(sides.map(async ({ page }) => { await page.waitForTimeout(1500); await settle(page); }));
        found = await draw();
      }
      const { changes, onlyBase, onlyHead } = found;
      const stem = `${scene.name}-${width}-${palette}-${mode}`.replace(/[^\w-]/g, "_");
      if (args.shots && args.every) await sides[1].page.screenshot({ path: join(home(args.shots), `${stem}.png`) });
      if (!changes.size && !onlyBase.length && !onlyHead.length) continue;
      differing++;
      say(`\n## ${scene.name} @ ${width} ${palette}:${mode}: ${changes.size} changes, ${onlyBase.length} elements only in base, ${onlyHead.length} only in head`);
      for (const [key, c] of [...changes].sort((a, b) => b[1].n - a[1].n).slice(0, 40)) {
        say(`  ${key}  (${c.n}x)`);
        for (const w of c.where) say(`      ${w}`);
      }
      for (const e of onlyBase.slice(0, 8)) say(`  only in base: ${e}`);
      for (const e of onlyHead.slice(0, 8)) say(`  only in head: ${e}`);
      if (args.shots) {
        await sides[0].page.screenshot({ path: join(home(args.shots), `${stem}-base.png`) });
        await sides[1].page.screenshot({ path: join(home(args.shots), `${stem}-head.png`) });
      }
    }
    await Promise.all(sides.map((s) => s.context.close()));
  }
}
await browser.close();
say(`\n${compared} drawings compared over ${scenes.length} scenes, ${differing} differ`);
if (args.out) writeFileSync(home(args.out), lines.join("\n") + "\n");
process.exit(differing ? 1 : 0);
