// Settings, which the app finds itself, since their names are its own (settings/SettingsPage.tsx); the server's search
// answers every other kind (pages.ts, searchPage). Before anything is typed, every setting is listed
// (step 1.4); a Status filter leaves them all out, since a setting has none (step 1.6).
import { SETTINGS, TITLES } from "../settings/SettingsPage";
import { scoreWords } from "./fuzzy";
import { picks } from "./picks";

export interface SettingHit {
  kind: "setting";
  key: string;
  title: string; // HTML, the words found marked, as the server's hits are
  snippet: string; // what its row says of it, where a word the name lacks was found
  section: string; // its page's name
  path: string; // its page, at its row
  score: number;
}

const W = "[\\p{L}\\p{N}_]";
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&#34;").replace(/'/g, "&#39;");
const has = (p: RegExp, text: string) => {
  p.lastIndex = 0;
  return p.test(text);
};

// The text as HTML, each match of the patterns marked: from its start, since matchAll goes on from where a test stopped.
function marked(text: string, patterns: RegExp[], at: number[] = []): string {
  const spans = [...at.map((i) => [i, i + 1]), ...patterns.flatMap((p) => {
    p.lastIndex = 0;
    return [...text.matchAll(p)].map((m) => [m.index, m.index + m[0].length]);
  })].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: number[][] = [];
  for (const [start, end] of spans) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  let out = "", done = 0;
  for (const [start, end] of merged) {
    out += escape(text.slice(done, start)) + `<mark>${escape(text.slice(start, end))}</mark>`;
    done = end;
  }
  return out + escape(text.slice(done));
}

export function findSettings(query: string, filtered: boolean, loose = false): { kind: "settings"; count: number; hits: SettingHit[] } {
  const words = query.split(/\s+/).filter(Boolean);
  const pattern = (w: string) => new RegExp(`(?<!${W})${escapeRe(w)}`, "giu");
  const found = filtered ? [] : SETTINGS.flatMap((s) => {
    const page = TITLES[s.page], around = [s.about, s.section, page].join(" ");
    const m = scoreWords(words, s.title, (w) => has(pattern(w), around), loose);
    if (!m) return [];
    const missing = words.map(pattern).filter((p) => !has(p, s.title));
    const key = `setting/${s.id}`;
    const hit: SettingHit = { kind: "setting", key, title: marked(s.title, [], m.positions),
      snippet: missing.some((p) => has(p, s.about)) ? marked(s.about, words.map(pattern)) : "", section: page, path: `/settings/${s.page}#${s.id}`,
      score: words.length ? m.score + picks.bonus(key) : 0 };
    return [hit];
  });
  const hits = found.sort((a, b) => b.score - a.score);
  return { kind: "settings", count: hits.length, hits };
}
