// Keeps desk's colours on its tokens: a colour written out (#hex, rgb(), lch(), color-mix of no
// variable...). In a .ts or .tsx file it needs a `colour-ok` comment on its line, saying why
// it cannot be a variable. Run it with `pnpm --filter web check`, which runs it after the types.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const src = new URL("../src", import.meta.url).pathname;
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|lch|oklch|lab|oklab|hwb|color)\(|(?<![\w-])(?:white|black)(?![\w-])/gi;
// In code, a hex counts only as a whole string ("#2684ff"), so "QA on #570" is no colour.
const CODE_COLOUR = /["'`]#[0-9a-f]{3,8}["'`]|\b(?:rgba?|hsla?|lch|oklch|lab|oklab|hwb)\(/gi;
const TOKENS = "ui/tokens.stylex.ts";
const ROOT = /^:root(?:\[[^\]]*\]|:not\(\[[^\]]*\]\))*$/; // :root, :root[data-palette=paper][data-theme=light]...

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.(css|tsx?)$/.test(e.name) ? [join(dir, e.name)] : []);
}
const lineAt = (text: string, i: number) => text.slice(0, i).split("\n").length;
const found: string[] = [];

type Kind = "controls" | "rules" | "values";
const COUNTS = new URL("check-ui-counts.json", import.meta.url).pathname;
const SAYS: Record<Kind, string> = {
  controls: "<button> or <input> written out: use ui/'s Button, IconButton or another component (the Design page, /design, lists them)",
  rules: "CSS rules: style a new part with StyleX (stylex.create) in its component, and leave desk's CSS to shrink",
  values: "corners, weights or times written out: read them from ui/tokens.stylex.ts",
};
const counts: Record<string, Partial<Record<Kind, number>>> = {};
const count = (name: string, kind: Kind) => { (counts[name] ??= {})[kind] = (counts[name][kind] ?? 0) + 1; };
const CONTROL = /<(?:button|input)\b/g;
const WRITTEN = /^(?:border-radius\s*:\s*[^;]*\d(?:px|%)|font-weight\s*:\s*\d|font\s*:\s*\d{3}\s|transition[\w-]*\s*:\s*[^;]*\d(?:m?s)\b)/;

for (const file of files(src)) {
  const text = readFileSync(file, "utf8");
  const name = relative(src, file);
  if (name === TOKENS) continue;
  if (!file.endsWith(".css")) {
    if (file.endsWith(".tsx") && !name.startsWith("ui/")) for (const _ of text.matchAll(CONTROL)) count(name, "controls");
    text.split("\n").forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, (c) => (c.includes("colour-ok") ? "\0ok" : ""));
      if (code.includes("\0ok")) return;
      for (const m of code.matchAll(CODE_COLOUR)) {
        found.push(`${name}:${i + 1}: ${m[0]} in ${line.trim().slice(0, 100)}`);
      }
    });
    continue;
  }
  // Blank out comments, keeping offsets, then walk the blocks: each declaration knows its innermost selector.
  const css = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch !== "{" && ch !== "}" && ch !== ";") continue;
    const piece = css.slice(start, i);
    if (ch === "{") {
      const selector = piece.trim().replace(/\s+/g, " ");
      stack.push(selector);
      if (!selector.startsWith("@") && !selector.split(",").every((s) => ROOT.test(s.trim())) && !/^(?:from|to|\d+%)/.test(selector)) count(name, "rules");
    } else if (piece.trim()) {
      const selector = [...stack].reverse().find((s) => !s.startsWith("@")) ?? "";
      if (WRITTEN.test(piece.trim())) count(name, "values");
      const themed = piece.trim().startsWith("--") && selector.split(",").every((s) => ROOT.test(s.trim()));
      if (!themed) for (const m of piece.matchAll(COLOUR)) {
        found.push(`${name}:${lineAt(css, start + m.index!)}: ${m[0]} in ${selector} { ${piece.trim().slice(0, 80)} }`);
      }
    }
    if (ch === "}") stack.pop();
    start = i + 1;
  }
}

for (const f of found) console.log(f);
console.log(found.length ? `${found.length} colours outside desk's tokens: use a role (.claude/rules/ui.md)` : "every colour is a token");

const kinds = Object.keys(SAYS) as Kind[];
const save = () => writeFileSync(COUNTS, JSON.stringify(counts, Object.keys(counts).sort().concat(kinds), 2) + "\n");
if (!existsSync(COUNTS)) { save(); console.log(`counted desk's hand-made UI into ${relative(process.cwd(), COUNTS)}`); process.exit(found.length ? 1 : 0); }
const recorded: typeof counts = JSON.parse(readFileSync(COUNTS, "utf8"));
const grew: string[] = [], shrank: string[] = [];
for (const name of [...new Set([...Object.keys(recorded), ...Object.keys(counts)])].sort()) for (const kind of kinds) {
  const now = counts[name]?.[kind] ?? 0, was = recorded[name]?.[kind] ?? 0;
  if (now > was) grew.push(`${name}: ${now} ${kind}, more than its ${was}: ${SAYS[kind]}`);
  if (now < was) shrank.push(`${name}: ${now} ${kind}, down from ${was}`);
}
if (process.argv.includes("--update") && !grew.length) save();
else {
  for (const g of grew) console.log(g);
  for (const s of shrank) console.log(`${s}: lower its count with \`pnpm --filter web check:ui --update\``);
}
console.log(grew.length || shrank.length ? "desk's hand-made UI may only shrink (.claude/rules/ui.md)" : "no more hand-made UI than before");
process.exit(found.length || grew.length || (shrank.length && !process.argv.includes("--update")) ? 1 : 0);
