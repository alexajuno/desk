// Claude's replies as HTML, drawn in the browser as they stream in. Raw HTML in a reply shows as text, and a link to
// another site opens in a new tab.
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

// A link an agent writes to desk on its own machine, http://localhost:8790/issue/x as desk's prompts give it: this
// desk's own page, so it opens here, as the phone reaches desk at another address (tailscale serve onto 8790).
const DESK_HERE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)(\/[^]*)$/;

const linkOpen = md.renderer.rules.link_open ?? ((tokens, i, options, _env, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  const here = DESK_HERE.exec(String(tokens[i].attrGet("href") ?? ""));
  if (here && (here[1] === "8790" || here[1] === location.port)) tokens[i].attrSet("href", here[2]);
  const href = String(tokens[i].attrGet("href") ?? "");
  if (/^https?:\/\//.test(href) && !href.startsWith(location.origin)) {
    tokens[i].attrSet("target", "_blank");
    tokens[i].attrSet("rel", "noreferrer");
  }
  return linkOpen(tokens, i, options, env, self);
};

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
  const session = (state.env as { session?: string }).session;
  if (!session) return;
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline" || !inline.children) continue;
    const drawn = new Set<string>();
    for (const c of inline.children) {
      if (c.type === "image" && isLocal(String(c.attrGet("src") ?? ""))) {
        drawn.add(String(c.attrGet("src")));
        c.attrSet("src", fileOf(session, String(c.attrGet("src"))));
        c.attrSet("class", "local-shot");
      } else if (c.type === "link_open" && isLocal(String(c.attrGet("href") ?? ""))) {
        c.attrSet("href", fileOf(session, String(c.attrGet("href"))));
        c.attrSet("target", "_blank");
      }
    }
    const paths = [...new Set(inline.content.match(LOCAL) ?? [])].filter((p) => !drawn.has(p));
    if (!paths.length) continue;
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

// A reply as HTML; given its chat, a local image path it names draws as a picture.
export const markdown = (text: string, session?: string) => md.render(text, { session });
