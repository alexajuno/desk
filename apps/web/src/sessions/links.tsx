import { ported } from "../app/nav";
import { openLink } from "../editor/links";
import { fold, KEY } from "../lib/desk";
import { linksIn, linksOf } from "../lib/markdown";
import { issues } from "../store/issues";
import { GLYPH, githubMark, jiraMark, slackMark, StateIcon } from "../ui/icons";
import { openMenu, type MenuItem } from "../ui/menu";
import { listed } from "./ChatNav";
import type { LiveSession } from "./live";

type Found = { href: string; text: string };

const SHOWN = 50, DIGITS = 9;

const address = (href: string) => href.replace(/^https?:\/\/(?:www\.)?/, "").replace(/[/:;,.]+$/, "");
const opens = (href: string) => /^https?:/.test(href) || ported(href) || /^\/(?:issue|api\/live)\//.test(href);
const issueOf = (href: string) => {
  const id = /^\/issue\/([\w-]+)$/.exec(href)?.[1];
  return id ? issues.bySlug.get(issues.slugOfId(id) ?? id) : undefined;
};
const same = (href: string) => issueOf(href)?.slug ?? address(href);
const bare = (l: Found) => address(l.text) === address(l.href);

function linksFrom(s: LiveSession): Found[] {
  const said = [
    ...s.items.flatMap((i): Found[] => {
      if (i.t === "text") return linksOf(i.text ?? "", s.id);
      if (i.t === "you") return linksIn(i.text ?? "").map((l) => ({ href: l.href, text: (i.text ?? "").slice(l.start, l.end) }));
      return i.came?.link ? [{ href: i.came.link, text: i.came.name }] : [];
    }),
    ...s.partial.flatMap((b) => (b.kind === "text" ? linksOf(b.text, s.id) : [])),
  ];
  const links = new Map<string, Found>(), own = s.meta?.issue?.slug;
  for (const l of said.reverse()) {
    if (!opens(l.href) || (own && issueOf(l.href)?.slug === own)) continue;
    const had = links.get(same(l.href));
    if (!had) links.set(same(l.href), { ...l });
    else if (bare(had)) had.text = l.text;
  }
  return [...links.values()];
}

function onScreen(view: HTMLElement): string[] {
  const top = view.getBoundingClientRect().top;
  const composer = view.closest(".session-view")?.querySelector("[data-ui=composer]");
  const bottom = Math.min(view.getBoundingClientRect().bottom, composer?.getBoundingClientRect().top ?? Infinity);
  return [...view.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((a) => {
    const r = a.getBoundingClientRect();
    return r.height > 0 && r.bottom > top && r.top < bottom;
  }).map((a) => same(a.getAttribute("href")!)).reverse();
}

function siteMark(href: string) {
  const host = /^https?:/.test(href) ? new URL(href).hostname : "";
  if (host === "github.com") return githubMark(16);
  if (host.endsWith(".slack.com")) return slackMark(16);
  if (host.endsWith(".atlassian.net")) return jiraMark(16);
  return GLYPH.link;
}

function rowOf(l: Found): MenuItem {
  const issue = issueOf(l.href);
  if (issue) return { icon: <StateIcon state={issue.state} size={16} />, label: issue.title, sub: `${KEY}-${issue.num}`, run: () => openLink(l.href) };
  return {
    icon: siteMark(l.href), label: bare(l) ? address(l.href) : l.text, sub: bare(l) ? undefined : address(l.href),
    run: () => openLink(l.href, l.href.startsWith("/api/")),
  };
}

export function openLinks(view: HTMLElement | null): boolean {
  const s = view && listed.get(view)?.session;
  if (!s) return false;
  const all = linksFrom(s), seen = onScreen(view);
  const near = [...new Set(seen)].flatMap((key) => all.find((l) => same(l.href) === key) ?? []);
  const far = all.filter((l) => !near.includes(l));
  const rows = [
    ...near.map((l) => ({ ...rowOf(l), group: 0, heading: "On screen" })),
    ...far.map((l) => ({ ...rowOf(l), group: 1, heading: near.length ? "Elsewhere in the chat" : "In this chat" })),
  ];
  const was = document.activeElement as HTMLElement | null;
  openMenu({
    center: true, filter: "keys", className: "command", placeholder: "Open link…", icon: GLYPH.link, foot: "Open",
    empty: rows.length ? "No results" : "No links in this chat",
    items: (query) => {
      const words = fold(query).split(/\s+/).filter(Boolean);
      if (!words.length) return rows.slice(0, SHOWN).map((r, n) => (n < DIGITS ? { ...r, num: n + 1, hint: n + 1 } : r));
      return rows.filter((r) => words.every((w) => fold(`${r.label} ${r.sub ?? ""}`).includes(w)))
        .slice(0, SHOWN).map((r) => ({ ...r, group: undefined, heading: undefined }));
    },
    onClose: () => was?.focus({ preventScroll: true }),
  });
  return true;
}
