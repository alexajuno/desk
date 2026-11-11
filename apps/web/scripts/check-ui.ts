// Keeps desk's colours on its tokens (.claude/rules/ui.md): a colour written out (#hex, rgb(), lch(), color-mix of no
// variable...) is allowed only as a custom property's value in a theme's block, a :root selector with nothing under
// it, as the top of desk.css holds them. In a .ts or .tsx file it needs a `colour-ok` comment on its line, saying why
// it cannot be a variable. Run it with `pnpm --filter web check`, which runs it after the types.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const src = new URL("../src", import.meta.url).pathname;
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|lch|oklch|lab|oklab|hwb|color)\(|(?<![\w-])(?:white|black)(?![\w-])/gi;
// In code, a hex counts only as a whole string ("#2684ff"), so "QA on #570" is no colour.
const CODE_COLOUR = /["'`]#[0-9a-f]{3,8}["'`]|\b(?:rgba?|hsla?|lch|oklch|lab|oklab|hwb)\(/gi;
const ROOT = /^:root(?:\[[^\]]*\]|:not\(\[[^\]]*\]\))*$/; // :root, :root[data-palette=paper][data-theme=light]...

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.(css|tsx?)$/.test(e.name) ? [join(dir, e.name)] : []);
}
const lineAt = (text: string, i: number) => text.slice(0, i).split("\n").length;
const found: string[] = [];

for (const file of files(src)) {
  const text = readFileSync(file, "utf8");
  const name = relative(src, file);
  if (!file.endsWith(".css")) {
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
    if (ch === "{") stack.push(piece.trim().replace(/\s+/g, " "));
    else if (piece.trim()) {
      const selector = [...stack].reverse().find((s) => !s.startsWith("@")) ?? "";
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
process.exit(found.length ? 1 : 0);
