// Claude's replies as HTML, drawn in the browser as they stream in. Raw HTML in a reply shows as text, and a link to
// another site opens in a new tab.
import MarkdownIt from "markdown-it";
import { postJson, reason } from "../api/http";
import { toClipboard } from "./clipboard";
import { toast } from "luic";
import { KEY } from "./desk";
import { shellCommand, shellOf } from "./shellblock";

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

for (const key of [KEY, "REIN"])
  md.linkify.add(`${key.toLowerCase()}-`, {
    validate: (text, pos) => (text.slice(pos - key.length - 1, pos) === `${key}-` ? /^\d+\b/.exec(text.slice(pos))?.[0].length ?? 0 : 0),
    normalize: (match) => { match.url = `/issue/${match.raw}`; },
  });

// A link an agent writes to desk on its own machine, http://localhost:8790/issue/x as desk's prompts give it: this
// desk's own page, so it opens here, as the phone reaches desk at another address (tailscale serve onto 8790).
const DESK_HERE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)(\/[^]*)$/;

function place(url: string) {
  const here = DESK_HERE.exec(url);
  const href = here && (here[1] === "8790" || here[1] === location.port) ? here[2] : url;
  return { href, outside: /^https?:\/\//.test(href) && !href.startsWith(location.origin) };
}

const linkOpen = md.renderer.rules.link_open ?? ((tokens, i, options, _env, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  const { href, outside } = place(String(tokens[i].attrGet("href") ?? ""));
  tokens[i].attrSet("href", href);
  if (outside) {
    tokens[i].attrSet("target", "_blank");
    tokens[i].attrSet("rel", "noreferrer");
  }
  return linkOpen(tokens, i, options, env, self);
};

export type Linked = { start: number; end: number; href: string; outside: boolean };

export function linksIn(text: string): Linked[] {
  return (md.linkify.match(text) ?? []).flatMap((m) => {
    const url = md.normalizeLink(m.url);
    return md.validateLink(url) ? [{ start: m.index, end: m.lastIndex, ...place(url) }] : [];
  });
}

// A local image a reply names, as a full path ending in an image's extension, written as plain text, code, a link or
// ![](…): desk draws it, from the file, under the paragraph or list item naming it, the path staying as written ("how
// about desk's code deterministically convert the local path to image within desk?", the user, 27 Nov). A path starts at
// ~/ or at one of Linux's own top folders, so that desk's own addresses, as /issue/<slug>/f/review-1.png, stay links.
// The server serves only a path the chat's replies name (app.ts, /api/live/:id/file); a code block draws none.
const LOCAL = /(?<![\w.~/:-])(?:~|\/(?:home|tmp|mnt|media|opt|srv|var|usr|root|run|etc|data))\/[^\s`'"<>()[\]{}|*]*?\.(?:png|jpe?g|gif|webp)(?![\w/])/gi;
const isLocal = (path: string) => { LOCAL.lastIndex = 0; const m = LOCAL.exec(path); return m?.[0] === path; };
const fileOf = (session: string, path: string) => `/api/live/${session}/file?path=${encodeURIComponent(path)}`;
const shot = (session: string, path: string) =>
  `<img class="local-shot" src="${md.utils.escapeHtml(fileOf(session, path))}" alt="${md.utils.escapeHtml(path)}">`;

md.core.ruler.push("local_images", (state) => {
  const { session, drawn: all } = state.env as { session?: string; drawn?: Set<string> };
  if (!session) return;
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline" || !inline.children) continue;
    const drawn = new Set<string>();
    for (const c of inline.children) {
      if (c.type === "image" && isLocal(String(c.attrGet("src") ?? ""))) {
        drawn.add(String(c.attrGet("src")));
        all?.add(String(c.attrGet("src")));
        c.attrSet("src", fileOf(session, String(c.attrGet("src"))));
        c.attrSet("class", "local-shot");
      } else if (c.type === "link_open" && isLocal(String(c.attrGet("href") ?? ""))) {
        c.attrSet("href", fileOf(session, String(c.attrGet("href"))));
        c.attrSet("target", "_blank");
      }
    }
    const paths = [...new Set(inline.content.match(LOCAL) ?? [])].filter((p) => !drawn.has(p));
    if (!paths.length) continue;
    for (const p of paths) all?.add(p);
    // Under the block the words are in: after its close, a paragraph's (in a list item too) or a heading's.
    let end = i + 1;
    while (end < tokens.length && !(tokens[end].nesting === -1 && tokens[end].level === inline.level - 1)) end++;
    const under = new state.Token("local_images", "", 0);
    under.meta = { paths };
    under.block = true;
    tokens.splice(Math.min(end + 1, tokens.length), 0, under);
  }
});
md.renderer.rules.local_images = (tokens, i, _options, env) =>
  `<div class="local-shots">${(tokens[i].meta?.paths as string[]).map((p) => shot((env as { session: string }).session, p)).join("")}</div>\n`;

// A picture shows once its file loads: a path to no file stays only the path, with no broken picture.
document.addEventListener("load", (e) => {
  const img = e.target as Element;
  if (img instanceof HTMLImageElement && img.classList.contains("local-shot")) img.classList.add("loaded");
}, true);

// A code block's Copy, as Linear's on its own code blocks (read on linear.app, 30 Nov): a pill at the block's top
// right with Linear's "Copy content" icon, which shows a tick for 2 s once copied, as a message's Copy does. The wrapper
// holds it in place while a long line scrolls under it. It holds no text, so a reply's words read as before (pace.ts).
const COPY = '<svg class="copy" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M11.75 15.077a3.25 3.25 0 0 0 3.25-3.25v-4.5a3.25 3.25 0 0 0-3.25-3.25h-4.5A3.25 3.25 0 0 0 4 7.327v4.5a3.25 3.25 0 0 0 3.25 3.25h4.5Zm1.75-3.25a1.75 1.75 0 0 1-1.75 1.75h-4.5a1.75 1.75 0 0 1-1.75-1.75v-4.5c0-.967.784-1.75 1.75-1.75h4.5c.966 0 1.75.783 1.75 1.75v4.5Z"/><path d="M10.957 1.941c.487.451.062 1.136-.602 1.136-.244 0-.472-.106-.678-.235a1.742 1.742 0 0 0-.927-.265h-4.5c-.477 0-.91.19-1.225.5H3v.025c-.31.316-.5.748-.5 1.225v4.5c0 .34.097.658.265.927.13.206.235.434.235.677 0 .665-.685 1.09-1.136.603A3.239 3.239 0 0 1 1 8.827v-4.5a3.25 3.25 0 0 1 3.25-3.25h4.5c.852 0 1.627.328 2.207.864Z"/></svg>';
// GLYPH.check (icons.tsx), as markup, since a reply is built outside React.
const TICK = '<svg class="tick" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.25l3 3 6-6.5"/></svg>';

export const CODE_COPY = `<button class="code-copy" type="button" title="Copy content">${COPY}${TICK}</button>`;

const RUN = '<button class="code-run" type="button" title="Run in kitty"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3.5v9l7.5-4.5z"/></svg></button>';

const NONE: ReadonlySet<string> = new Set();
let programs: ReadonlySet<string> = NONE;

const runnable = (block: Element) => {
  const code = block.querySelector("pre");
  return Boolean(code) && shellCommand(block.getAttribute("data-label") ?? "", code!.textContent!, programs) !== null;
};

// The server answers an empty list to a page that is not on this laptop (app.ts), which then draws no Run button.
void fetch("/api/programs").then((res) => (res.ok ? res.json() : Promise.reject(res))).then((names: string[]) => {
  if (!names.includes("kitty")) return;
  programs = new Set(names);
  for (const block of document.querySelectorAll(".code-block[data-session]:not(:has(.code-run))")) {
    if (runnable(block)) block.querySelector(".code-actions")?.insertAdjacentHTML("afterbegin", RUN);
  }
}).catch(() => undefined);

for (const name of ["fence", "code_block"] as const) {
  const draw = md.renderer.rules[name]!;
  md.renderer.rules[name] = (tokens, i, options, env, self) => {
    const { session } = env as { session?: string };
    const label = name === "fence" ? tokens[i].info.trim().split(/\s+/)[0] ?? "" : "";
    const run = programs.has("kitty") && session && shellCommand(label, tokens[i].content, programs) !== null;
    const tag = session ? ` data-session="${md.utils.escapeHtml(session)}" data-label="${md.utils.escapeHtml(label)}"` : "";
    return `<div class="code-block"${tag}>${draw(tokens, i, options, env, self)}<div class="code-actions">${run ? RUN : ""}${CODE_COPY}</div></div>\n`;
  };
}

const sending = new WeakSet<Element>();

document.addEventListener("click", (e) => {
  const target = e.target as Element;
  const block = target.closest?.(".code-block");
  const code = block?.querySelector("pre");
  if (!block || !code) return;
  const run = target.closest(".code-run");
  if (run) {
    const session = block.getAttribute("data-session"), label = block.getAttribute("data-label") ?? "", command = shellCommand(label, code.textContent!, programs);
    if (!session || command === null || sending.has(run)) return;
    sending.add(run);
    void postJson(`/api/live/${session}/run`, { command, shell: shellOf(label) })
      .then(async (res) => { if (!res.ok) toast(await reason(res)); })
      .catch(() => toast("desk did not answer."))
      .finally(() => sending.delete(run));
    return;
  }
  const button = target.closest(".code-copy");
  if (!button) return;
  // Without the block's last newline, so a command pasted into a terminal waits for Enter.
  void toClipboard(code.textContent!.replace(/\n$/, "")).then(() => {
    button.classList.add("copied");
    setTimeout(() => button.classList.remove("copied"), 2000);
  });
});

// A reply as HTML; given its chat, a local image path it names draws as a picture.
export const markdown = (text: string, session?: string) => md.render(text, { session });

export function linksOf(text: string, session: string): { href: string; text: string }[] {
  const links: { href: string; text: string }[] = [];
  for (const block of md.parse(text, { session })) {
    let open: { href: string; text: string } | null = null;
    for (const t of block.children ?? []) {
      if (t.type === "link_open") open = { href: place(String(t.attrGet("href") ?? "")).href, text: "" };
      else if (t.type === "link_close" && open) {
        links.push({ ...open, text: open.text.trim() || open.href });
        open = null;
      } else if (open) open.text += t.type === "softbreak" ? " " : t.content;
    }
  }
  return links;
}

export function drawnBy(text: string): Set<string> {
  const env = { session: "-", drawn: new Set<string>() };
  md.parse(text, env);
  return env.drawn;
}

export function picturesOf(text: string, session: string): string[] {
  if (!/!\[|\.(?:png|jpe?g|gif|webp)/i.test(text)) return [];
  return md.parse(text, { session }).flatMap((block) => {
    if (block.type === "local_images") return (block.meta?.paths as string[]).map((p) => fileOf(session, p));
    let linked = 0;
    return (block.children ?? []).flatMap((t) => {
      if (t.type === "link_open" || t.type === "link_close") linked += t.nesting;
      return t.type === "image" && !linked ? [String(t.attrGet("src") ?? "")] : [];
    });
  });
}
