// Markdown to HTML (ported from desk/render.py), with ```d2 blocks drawn as SVG diagrams by the d2 command, and each ## and ###
// section wrapped so the page can fold it. render.py used Python-Markdown with its tables, fenced_code, sane_lists and
// toc extensions; this follows that dialect where it differs from CommonMark, as the documents desk holds use it.
import MarkdownIt, { type Token } from "markdown-it";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { HOME } from "./config.ts";
import { turnDown, wrapLabels } from "./narrow.ts";

// A ```d2 block, and its caption: what follows "d2" on its fence line, such as ```d2 Today.
export const D2_BLOCK = /^```d2(?:[ \t]+([^\n]*?))?[ \t]*\n([\s\S]*?)^```/gm;
// D2's theme for each of desk's, Linear's and Paper's, dark and light: 200 is "Dark Mauve", 0 its default light one.
// Every render goes on the page and desk.css shows the one for the palette and the mode in use.
const D2_THEMES: [string, number][] = [["dark", 200], ["light", 0], ["paper-dark", 200], ["paper-light", 0]];

// Linear's look, as its Mermaid diagrams have it (its changelog, 20 Nov 2025): grey boxes a step above the ground, thin
// grey lines and arrows, small corners, a mono font, upright labels, no colour. The greys are desk.css's tokens in hex,
// which d2 needs: the ground is --bg-raised, the text --text-2, the dim text --text-3.
const PALETTES: Record<string, { ground: string; fills: [string, string, string]; line: string; text: string; dim: string; faint: string }> = {
  dark: { ground: "#1a1a1b", fills: ["#1d1d1f", "#202122", "#232425"], line: "#414244", text: "#e3e4e6", dim: "#959597", faint: "#6a6a6c" },
  light: { ground: "#efeff0", fills: ["#f3f3f4", "#f8f8f9", "#fdfefe"], line: "#c6c6c7", text: "#2f2f31", dim: "#5c5c5e", faint: "#9c9d9f" },
  // Paper's ramps (muse's setup/theme, gone with muse since 19 Nov): the ground paper-900 in dark and paper-100 in light, a step off the
  // panel as Linear's is, the fills stepping toward paper-800 or paper-50, the lines paper-700 or -300, the text
  // paper-100 or -900, dim -400 or -700, faint -500.
  "paper-dark": { ground: "#2e2723", fills: ["#312a26", "#352d28", "#38302b"], line: "#5e5349", text: "#f3eee3", dim: "#bbaf9f", faint: "#978a7b" },
  "paper-light": { ground: "#f3eee3", fills: ["#f5f0e6", "#f7f3ea", "#f9f5ed"], line: "#dbd1c1", text: "#2e2723", dim: "#5e5349", faint: "#978a7b" },
};

// The look as one line of d2 put before each diagram, so an error's line number is off by one only. D2's colour codes:
// N1 text, N2 an edge's label, B1 every line, B2 a dashed line and a table's column names, B4 to B6 the fills by depth,
// N7 the fill from depth 4 and the ground (so the ground is the root's own fill), N4 a diamond's, B3 a person's, AA2 a
// table's constraint (its "+ new"), the other AA and AB codes the other shapes'. A table's stroke fills its rows.
function look(name: string): string {
  const p = PALETTES[name], [b4, b5, b6] = p.fills;
  const colours = { N1: p.text, N2: p.dim, N3: p.faint, N4: b6, N5: b5, N6: b4, N7: b6, B1: p.line, B2: p.dim, B3: b6,
    B4: b4, B5: b5, B6: b6, AA2: p.text, AA4: b6, AA5: b6, AB4: b6, AB5: b6 };
  return [
    `vars: {d2-config: {theme-overrides: {${Object.entries(colours).map(([code, hex]) => `${code}: "${hex}"`).join("; ")}}}}`,
    `style.fill: "${p.ground}"`,
    // font-size: a group's title takes the size of the words in it, in place of d2's 28px, which shrinking used to hide.
    "**.style: {border-radius: 4; font: mono; stroke-width: 1; bold: false; font-size: 16}",
    ...["->", "<-", "<->", "--"].map((arrow) => `(** ${arrow} **)[*].style: {stroke-width: 1; italic: false; font: mono}`),
    `**: {&shape: sql_table; style: {fill: "${b6}"; font-color: "${p.text}"; stroke: "${b5}"}}`,
  ].join("; ") + "\n";
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const widthOf = (svg: string) => Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) [\d.]+"/.exec(svg)?.[1]) || 0;

// A picture drawn wider than this is made narrower (narrow.ts): in a half of 633px its words then read at 13px.
const WIDE = 800;
const TIGHT = ["--dagre-nodesep=24", "--dagre-edgesep=10"];
type Form = { source: string; flags: string[] };

type Run = { status: number | null; stdout: Buffer; stderr: Buffer };
type Ask = { name: string; theme: number; form: Form }; // one run of d2: a theme, and the form drawn in it

const argsOf = ({ theme, form }: Ask) => ["--pad=16", ...form.flags, `--theme=${theme}`, "-", "-"];
const runD2 = (ask: Ask): Run => spawnSync("d2", argsOf(ask), { input: look(ask.name) + ask.form.source });

// The same run with desk free meanwhile.
function runD2Later(ask: Ask): Promise<Run> {
  return new Promise((resolve) => {
    const child = spawn("d2", argsOf(ask));
    const out: Buffer[] = [], err: Buffer[] = [];
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.on("error", (error) => resolve({ status: null, stdout: Buffer.alloc(0), stderr: Buffer.from(String(error)) }));
    child.on("close", (status) => resolve({ status, stdout: Buffer.concat(out), stderr: Buffer.concat(err) }));
    child.stdin.on("error", () => {}); // d2 quit before reading it all: its status says why
    child.stdin.end(look(ask.name) + ask.form.source);
  });
}

// The narrowest form of a picture too wide, with its drawing: its long labels on more lines, and, when that is not
// enough, what flows left to right flowing down. A form d2 refuses, or no narrower, stays out, so that this never turns
// a diagram that draws into an error.
function* narrower(name: string, theme: number, form: Form, svg: string): Generator<Ask, { form: Form; svg: string }, Run> {
  let best = { form, svg };
  function* attempt(source: string): Generator<Ask, void, Run> {
    const next = { source, flags: TIGHT };
    const run = yield { name, theme, form: next };
    const narrow = run.stdout.toString();
    if (run.status === 0 && widthOf(narrow) < widthOf(best.svg)) best = { form: next, svg: narrow };
  }
  const wrapped = wrapLabels(form.source);
  yield* attempt(wrapped);
  if (widthOf(best.svg) > WIDE) yield* attempt(turnDown(wrapped));
  return best;
}

// A diagram drawn in each of desk's themes, as the d2 runs it asks for one after another, which draw makes with desk
// waiting and drawAll with desk free.
function* drawing(source: string): Generator<Ask, { html: string; ok: boolean }, Run> {
  let form: Form = { source, flags: [] };
  const renders: string[] = [];
  let width = 0;
  for (const [name, theme] of D2_THEMES) {
    const run = yield { name, theme, form };
    if (run.status !== 0) {
      const stderr = run.stderr.toString().replace(/-:(\d+):(\d+)/g, (_, line, col) => `-:${Number(line) - 1}:${col}`);
      return { html: `<pre class="err">${escapeHtml(stderr)}</pre>`, ok: false };
    }
    let svg = run.stdout.toString();
    if (!renders.length) {
      if (widthOf(svg) > WIDE) ({ form, svg } = yield* narrower(name, theme, form, svg));
      width = widthOf(svg);
    }
    renders.push(`<div class="for-${name}">${svg}</div>`);
  }
  // --w, the width d2 drew it at: desk.css draws it no larger, however wide the room.
  return { html: `<div class="d2" style="--w: ${Math.round(width)}">${renders.join("")}</div>`, ok: true };
}

// Drawn diagrams, by their source: in memory, since a page draws its diagrams again on every change, and on disk, since
// desk restarts with every landing and would otherwise draw each issue's again on its first open. A file is named by
// the diagram and by the code that draws it, so a change to how desk draws draws them anew.
const drawn = new Map<string, string>();
const DRAWN_DIR = join(HOME, ".cache", "desk", "d2");
const DRAWN_BY = ["render.ts", "narrow.ts", "d2read.ts"].reduce((h, f) => h.update(readFileSync(new URL(`./${f}`, import.meta.url))),
  createHash("sha1")).digest("hex");
const fileOf = (source: string) => join(DRAWN_DIR, `${createHash("sha1").update(DRAWN_BY).update(source).digest("hex")}.html`);

function remember(source: string, html: string) {
  if (drawn.size > 256) drawn.delete(drawn.keys().next().value!);
  drawn.set(source, html);
}

function known(source: string): string | undefined {
  const hit = drawn.get(source);
  if (hit !== undefined) return hit;
  const file = fileOf(source);
  try {
    const html = readFileSync(file, "utf8");
    const now = new Date();
    utimesSync(file, now, now); // in use: pruneDrawn keeps it
    remember(source, html);
    return html;
  } catch {
    return undefined;
  }
}

// An error stays in memory only: d2 itself may have failed, as when it was missing.
function keep(source: string, { html, ok }: { html: string; ok: boolean }) {
  remember(source, html);
  if (!ok) return;
  try {
    mkdirSync(DRAWN_DIR, { recursive: true });
    const file = fileOf(source), part = `${file}.${process.pid}.part`;
    writeFileSync(part, html);
    renameSync(part, file);
  } catch (error) {
    console.error("desk: keeping a drawn diagram", error);
  }
}

// A diagram as HTML, drawn now if it never was, with desk waiting on d2: a page draws its diagrams first with drawAll.
export function draw(source: string): string {
  const hit = known(source);
  if (hit !== undefined) return hit;
  const steps = drawing(source);
  let step = steps.next();
  while (!step.done) step = steps.next(runD2(step.value));
  keep(source, step.value);
  return step.value.html;
}

// d2 runs at once, leaving the machine room for the rest.
const AT_ONCE = Math.max(1, Math.floor(availableParallelism() / 2));
let running = 0;
const waiting: (() => void)[] = [];
async function inTurn<T>(run: () => Promise<T>): Promise<T> {
  if (running < AT_ONCE) running++;
  else await new Promise<void>((go) => waiting.push(go)); // handed the place of a run that ended
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

const pending = new Map<string, Promise<void>>(); // diagrams being drawn, which a second page waits for rather than draws
async function drawLater(source: string) {
  const steps = drawing(source);
  let step = steps.next();
  while (!step.done) {
    const ask = step.value;
    step = steps.next(await inTurn(() => runD2Later(ask)));
  }
  keep(source, step.value);
}

// Every diagram in these texts drawn, several at once and with desk free meanwhile, so that toHtml finds each drawn.
export async function drawAll(texts: string[]): Promise<void> {
  const sources = new Set(texts.flatMap((text) => [...text.matchAll(D2_BLOCK)].map((m) => m[2])));
  await Promise.all([...sources].filter((source) => known(source) === undefined).map((source) => {
    let p = pending.get(source);
    if (!p) {
      p = drawLater(source).finally(() => pending.delete(source));
      pending.set(source, p);
    }
    return p;
  }));
}

// Drawings no page has read from disk for a while go, so that the folder holds the diagrams still in use.
const UNUSED = 30 * 86_400_000; // ms
export function pruneDrawn() {
  let names: string[];
  try {
    names = readdirSync(DRAWN_DIR);
  } catch {
    return; // nothing drawn yet
  }
  const before = Date.now() - UNUSED;
  for (const name of names) {
    try {
      const file = join(DRAWN_DIR, name);
      if (statSync(file).mtimeMs < before) unlinkSync(file);
    } catch {
      // gone meanwhile
    }
  }
}

// A drawn block with its caption above it. In a row it carries its own width, --w, which desk.css sizes it by: each
// picture shrinks with the row until its text would read under 12px, then the row breaks. A lone block with no caption
// stays as it was.
type Picture = { caption: string; html: string };
function picture({ caption, html }: Picture, inRow: boolean): string {
  if (!caption && !inRow) return html;
  const width = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) [\d.]+"/.exec(html)?.[1];
  const style = inRow && width ? ` style="--w: ${Math.round(Number(width))}"` : "";
  return `<figure class="d2-pic"${style}>${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ""}${html}</figure>`;
}

// A step's pictures, as api.ts keeps them: each d2 block's caption, such as Today, and its source. takePictures splits a
// step's Markdown into its blocks and the rest, its decisions; picturesText gives the blocks back one after another,
// which toHtml draws as a row.
export type StepPicture = { caption?: string; d2: string };
export function takePictures(text: string): { pictures: StepPicture[]; rest: string } {
  const pictures: StepPicture[] = [];
  const rest = text.replace(D2_BLOCK, (_, caption: string | undefined, source: string) => {
    pictures.push({ ...(caption ? { caption } : {}), d2: source.trim() });
    return "";
  });
  return { pictures, rest: rest.replace(/\n{3,}/g, "\n\n").trim() };
}
export const picturesText = (pictures: StepPicture[]) =>
  pictures.map((p) => `\`\`\`d2${p.caption ? ` ${p.caption}` : ""}\n${p.d2}\n\`\`\``).join("\n\n");

// A step written as parts, each its own text and diagram, which the chat shows as the text on
// the left and the diagram of the part being read on the right: "text equals to voice on the left and diagrams equals to
// video on the right" (the user, 3 Nov). Each ### heading outside a code block starts a part, and a ### Decisions heading
// the decisions, read last. null when the text has no ### heading, a step written as one diagram and its decisions.
export type StepPart = { title: string; text?: string; pictures?: StepPicture[] };
export const DECISIONS = "Decisions";
export function takeParts(text: string): { parts: StepPart[]; said: string; before: string } | null {
  const lines = text.split("\n"), heads: number[] = [];
  let fence = "";
  lines.forEach((line, n) => {
    const mark = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? "" : mark;
    else if (!fence && /^###[ \t]+\S/.test(line)) heads.push(n);
  });
  if (!heads.length) return null;
  const parts: StepPart[] = [], said: string[] = [];
  heads.forEach((at, k) => {
    const title = lines[at].replace(/^###[ \t]+/, "").replace(/[ \t]+#+[ \t]*$/, "").trim();
    const body = lines.slice(at + 1, heads[k + 1]).join("\n");
    if (title.toLowerCase() === DECISIONS.toLowerCase()) return void said.push(body.trim());
    const { pictures, rest } = takePictures(body);
    parts.push({ title, ...(rest ? { text: rest } : {}), ...(pictures.length ? { pictures } : {}) });
  });
  return { parts, said: said.filter(Boolean).join("\n\n"), before: lines.slice(0, heads[0]).join("\n").trim() };
}
export const partsText = (parts: StepPart[]) =>
  parts.map((p) => [`### ${p.title}`, p.text ?? "", picturesText(p.pictures ?? [])].filter(Boolean).join("\n\n")).join("\n\n");

// Linear's group triangle, so a section folds the way a list group does.
const TRIANGLE = "M6.75194 10.6239C6.41861 10.8183 6 10.5779 6 10.192V5.80802C6 5.42212 6.41861 5.18169 6.75194 5.37613" +
  "L10.5096 7.56811C10.8404 7.76105 10.8404 8.23895 10.5096 8.43189L6.75194 10.6239Z";
const TOGGLE = `<button aria-expanded="true" aria-label="Collapse section" class="sec-toggle" type="button"><svg height="16" viewBox="0 0 16 16" width="16"><path d="${TRIANGLE}"></path></svg></button>`;

// Python-Markdown's toc slug: Latin letters to ASCII, anything but word characters, spaces and hyphens dropped,
// lowercased, runs of spaces and hyphens made one hyphen; a repeat gets _1, _2 (markdown/extensions/toc.py).
function slugify(text: string): string {
  const ascii = text.normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
  return ascii.replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[-\s]+/g, "-");
}

function unique(id: string, ids: Set<string>): string {
  while (ids.has(id) || !id) {
    const m = /^(.*)_([0-9]+)$/.exec(id);
    id = m ? `${m[1]}_${Number(m[2]) + 1}` : `${id}_1`;
  }
  ids.add(id);
  return id;
}

// Python-Markdown starts a list only after a blank line, so "Steps:" with "- a" and "- b" under it would run together
// as one paragraph; render.py put the blank line in (ListsAfterText), outside code blocks.
const LIST_ITEM = /^ *([-*+]|\d+\.) +\S/;
const RULE = /^ *([-*_])( *\1){2,} *$/;
function listsAfterText(text: string): string {
  const out: string[] = [];
  let inList = false, fence = false;
  for (const line of text.split("\n")) {
    if (/^```/.test(line)) fence = !fence;
    const item = !fence && LIST_ITEM.test(line) && !RULE.test(line);
    const last = out[out.length - 1];
    if (item && out.length && last.trim() && !inList && !last.startsWith("    ") && !last.startsWith("\t")) out.push("");
    if (item) inList = true;
    else if (!line.trim()) inList = false;
    out.push(line);
  }
  return out.join("\n");
}

// Python-Markdown nests a list only under an item indented by 4 spaces (its tab length): an item indented by 1 to 3
// spaces is the next item of the same list, so "- a" with "  - b" under it is one flat list of two. CommonMark nests
// by the item's own text column instead, so each list item's indent is written as Python-Markdown reads it: whole
// levels of 4 spaces.
const ITEM = /^( *)([-*+]|\d+\.)( +)(?=\S)/;
// The same goes for a block after a blank line inside a list: Python-Markdown keeps it in the item only when it is
// indented by a whole level, so its indent is written in whole levels too.
function listLevels(text: string): string {
  let fence = false, blank = false;
  return text.split("\n").map((line) => {
    if (/^\s*```/.test(line)) fence = !fence;
    const indent = /^ */.exec(line)![0].length;
    const out = !fence && (ITEM.test(line) || (blank && indent % 4 && line.trim()))
      ? " ".repeat(Math.floor(indent / 4) * 4) + line.slice(indent) : line;
    blank = !line.trim();
    return out;
  }).join("\n");
}

// In a quote, a list item right under a line of text goes on that line's paragraph in Python-Markdown: render.py put a
// blank line before such an item only outside quotes. So its marker is escaped there, and shows as text.
// A list marker escaped, so the line reads as text.
const asText = (line: string) => line.replace(/^( *)([-*+]|\d+)(\.?)/, (_, sp: string, mark: string, dot: string) => (dot ? `${sp}${mark}\\.` : `${sp}\\${mark}`));

function quotedLists(text: string): string {
  // What the quote's current block began with: text, whose paragraph takes list-like lines in, or a list.
  let fence = false, block: "text" | "list" | null = null;
  return text.split("\n").map((line) => {
    if (/^\s*```/.test(line)) fence = !fence;
    const q = /^(\s*>+ ?)(.*)$/.exec(line);
    if (fence || !q || !q[2].trim()) { block = null; return line; }
    if (LIST_ITEM.test(q[2])) {
      if (block === "text") return q[1] + asText(q[2]);
      block = "list";
    } else if (!block) block = "text";
    return line;
  }).join("\n");
}

// Python-Markdown's sane lists: a list goes on with items of its own kind only. In an ordered list, a "- " line right
// under an item is more of that item's text, as is a "1. " line in a bulleted one; after a blank line it starts a list of
// its own. Each level of 4 spaces keeps its own kind.
function mixedLists(text: string): string {
  let fence = false, afterBlank = true;
  let kinds: string[] = [];
  return text.split("\n").map((line) => {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence) return line;
    if (!line.trim()) { afterBlank = true; return line; }
    const m = /^( *)([-*+]|\d+\.) +\S/.exec(line);
    const indent = /^ */.exec(line)![0].length;
    let out = line;
    if (m) {
      const level = Math.floor(m[1].length / 4), kind = /\d/.test(m[2]) ? "ol" : "ul";
      if (kinds[level] && kinds[level] !== kind && !afterBlank) out = asText(line);
      else kinds = [...kinds.slice(0, level), kind];
    } else if (afterBlank && indent < 4) kinds = []; // a block of its own: the list ended
    afterBlank = false;
    return out;
  }).join("\n");
}

// Python-Markdown puts an item's text in a paragraph only around a blank line inside the list: the item before the
// blank and the item after it (markdown/blockprocessors.py, OListProcessor.run: the previous item's text moves into a
// <p>, and the first item after the blank is parsed as a loose list). An item holding more than one block shows its
// paragraphs too. CommonMark makes the whole list loose instead; this redraws markdown-it's lists Python-Markdown's way.
function pythonLooseness(tokens: Token[], lines: string[]) {
  const blankBefore = (line: number) => line > 0 && !lines[line - 1].trim();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "bullet_list_open" && t.type !== "ordered_list_open") continue;
    // This list's own items, with where each starts and ends among the tokens.
    const items: { open: number; close: number; line: number }[] = [];
    let depth = 0;
    for (let j = i + 1; j < tokens.length; j++) {
      const u = tokens[j];
      if (u.type === "bullet_list_open" || u.type === "ordered_list_open") depth++;
      else if (u.type === "bullet_list_close" || u.type === "ordered_list_close") { if (depth === 0) break; depth--; }
      else if (depth === 0 && u.type === "list_item_open") items.push({ open: j, close: -1, line: u.map ? u.map[0] : 0 });
      else if (depth === 0 && u.type === "list_item_close") items[items.length - 1].close = j;
    }
    items.forEach((item, k) => {
      const after = items[k + 1], before = items[k - 1];
      const loose = (after && blankBefore(after.line)) || (before && blankBefore(item.line));
      // The item's own paragraphs, not those of a list nested in it.
      const own: number[] = [];
      let d = 0;
      for (let j = item.open + 1; j < item.close; j++) {
        const u = tokens[j];
        if (u.type === "bullet_list_open" || u.type === "ordered_list_open") d++;
        else if (u.type === "bullet_list_close" || u.type === "ordered_list_close") d--;
        else if (d === 0 && (u.type === "paragraph_open" || u.type === "paragraph_close")) own.push(j);
      }
      const show = loose || own.length > 2;
      for (const j of own) tokens[j].hidden = !show;
    });
  }
}

function markdown(base: string) {
  const md = new MarkdownIt({ html: true, linkify: false, typographer: false });
  md.disable(["strikethrough"]); // Python-Markdown has no ~~
  // Python-Markdown strips a code span's text of all its spaces at both ends (inlinepatterns.py, BacktickInlineProcessor).
  md.renderer.rules.code_inline = (tokens, idx) => `<code>${escapeHtml(tokens[idx].content.trim())}</code>`;
  // A relative link or image points at the folder it was written in: plan.md's [card](review-card.md) means the
  // issue's file, also when plan.md shows on the issue page rather than on its own page.
  if (base) {
    md.core.ruler.push("relative", (state) => {
      const fix = (t: Token): void => {
        for (const attr of ["href", "src"]) {
          const url = t.attrGet(attr);
          if (typeof url === "string" && url && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url)) t.attrSet(attr, base + url);
        }
        t.children?.forEach(fix);
      };
      state.tokens.forEach(fix);
    });
  }
  return md;
}

// Each h2 and h3, with what follows it up to the next heading as high, becomes
//   <section class="sec" data-sec="<id>"><h2 class="sec-head" id="<id>">triangle, text</h2><div class="sec-body">...</div></section>
// and an h3's section sits inside its h2's; what comes before the first heading stays as is. Every heading gets the id
// Python-Markdown's toc gave it, and the h2s and h3s make the table of contents.
interface Heading { level: number; id: string; name: string }

export function toHtmlWithToc(text: string, base = ""): [string, string] {
  const diagrams: Picture[] = [];
  const held = text.replace(D2_BLOCK, (_, caption: string | undefined, source: string) => {
    diagrams.push({ caption: caption ?? "", html: draw(source) });
    return `\n\nD2DIAGRAM${diagrams.length - 1}\n\n`;
  });
  const md = markdown(base);
  const env = {};
  const source = listLevels(mixedLists(quotedLists(listsAfterText(held))));
  const tokens = md.parse(source, env);
  pythonLooseness(tokens, source.split("\n"));
  const ids = new Set<string>();
  const toc: Heading[] = [];
  const open: number[] = []; // the levels of the sections open
  let html = "";
  let run: Token[] = []; // the tokens since the last heading, rendered together so markdown-it spaces them as usual
  const flush = () => { html += md.renderer.render(run, md.options, env); run = []; };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "heading_open") {
      const level = Number(t.tag.slice(1));
      const inline = tokens[i + 1];
      const inner = md.renderer.render([inline], md.options, env);
      const name = inner.replace(/<[^>]+>/g, "");
      const id = unique(slugify(decodeEntities(name)), ids);
      // A heading inside another block, such as a list item, keeps its place and gets its id; only the document's own
      // headings open sections (render.py's Sections looks at the top level only).
      if (t.level > 0) {
        t.attrSet("id", id);
        if (level === 2 || level === 3) toc.push({ level, id, name });
        run.push(t);
        continue;
      }
      flush();
      if (level === 1) while (open.length) { html += "</div></section>"; open.pop(); }
      if (level === 2 || level === 3) {
        while (open.length && open[open.length - 1] >= level) { html += "</div></section>"; open.pop(); }
        toc.push({ level, id, name });
        html += `<section class="sec" data-sec="${id}"><${t.tag} class="sec-head" id="${id}">${TOGGLE}${inner}</${t.tag}>\n<div class="sec-body">`;
        open.push(level);
      } else html += `<${t.tag} id="${id}">${inner}</${t.tag}>\n`;
      i += 2; // the inline and the heading_close
      continue;
    }
    run.push(t);
  }
  flush();
  while (open.length) { html += "</div></section>"; open.pop(); }
  // Blocks with only blank lines between them, such as Today and After, are pictures of their own in a row, which the
  // browser lays out side by side or one under the other ("we need two artifacts. two different pictures... and then
  // the browser would handle positioning", the user, 28 Oct).
  html = html.replace(/<p>D2DIAGRAM\d+<\/p>(?:\s*<p>D2DIAGRAM\d+<\/p>)*/g, (run) => {
    const shown = [...run.matchAll(/D2DIAGRAM(\d+)/g)].map((m) => diagrams[Number(m[1])]);
    return shown.length > 1 ? `<div class="d2-row">${shown.map((p) => picture(p, true)).join("")}</div>` : picture(shown[0], false);
  });
  return [html, tocHtml(toc)];
}

export const toHtml = (text: string, base = "") => toHtmlWithToc(text, base)[0];

function decodeEntities(text: string) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// The table of contents as Python-Markdown's toc writes it: <div class="toc"><ul><li><a href="#id">name</a>, the h3s
// nested under their h2.
function tocHtml(toc: Heading[]): string {
  let out = '<div class="toc">\n';
  if (!toc.length) return out + "<ul></ul>\n</div>\n";
  const walk = (items: Heading[], at: number): number => {
    out += "<ul>\n";
    let i = at;
    while (i < items.length) {
      const h = items[i];
      out += `<li><a href="#${h.id}">${h.name}</a>`;
      i++;
      if (i < items.length && items[i].level > h.level) {
        out += "\n";
        i = walk(items, i);
      }
      out += "</li>\n";
      if (i < items.length && items[i].level < items[at].level) break;
    }
    out += "</ul>\n";
    return i;
  };
  walk(toc, 0);
  return out + "</div>\n";
}
