import { agentRows, rowOfSession } from "../agents/listing";
import { fold, KEY, type State } from "../lib/rein";
import { picks } from "../search/picks";
import { issues, type Issue } from "../store/issues";
import { mentionOf, pathRef, placeOf, type RefKind } from "./refs";

export interface MentionPick {
  label: string;
  hint?: string;
  insert: string;
  ref: RefKind;
  key: string; // what the search log knows it by
  into?: string; // what Tab writes, to go on inside a folder
  group?: string;
  issue?: { id: string; state: State };
}

interface Ranked { pick: MentionPick; rank: number }
interface Where { session: string; cwd?: string; opening: boolean }
interface Found { path: string; project: boolean }

const PATH = /^(~|\.\.?)?\//;
const HOME = /^\/home\/[^/]+(?=\/|$)/;
const SHOWN = { paths: 7, issues: 5, agents: 6 };
const BESIDE_OTHERS = 3;
const NO_MATCH = 6;
const SLOW_MS = 120;
const DAY = 86400;

type Agent = { name: string; description: string };
let agentList: Promise<Agent[]> | null = null;
export const agents = (): Promise<Agent[]> => (agentList ??= fetch("/api/agents").then((r) => r.json()).catch(() => (agentList = null, [])));

const rankOf = (name: string, word: string) => {
  const at = name.indexOf(word);
  return at < 0 ? NO_MATCH : name === word ? 0 : at === 0 ? 1 : /[^a-z0-9]/.test(name[at - 1]) ? 2 : 3;
};

function inOrder(found: Ranked[], word: string): Ranked[] {
  const last = picks.last(word, false)[0];
  const rank = ({ pick, rank }: Ranked) => rank - Math.min(1, picks.bonus(pick.key) / 20) - (pick.key === last ? 1 : 0);
  return found.map((f) => ({ pick: f.pick, rank: rank(f) })).sort((a, b) => a.rank - b.rank);
}

async function agentPicks(word: string, opening: boolean): Promise<Ranked[]> {
  return inOrder((await agents()).map((a) => ({
    rank: rankOf(a.name.toLowerCase(), word),
    pick: { label: a.name, hint: a.description, insert: opening ? `@${a.name}` : mentionOf(a.name), key: `agent:${a.name}`, ref: "agent" as const, group: "Agents" },
  })).filter((a) => a.rank < NO_MATCH), word).slice(0, SHOWN.agents);
}

const newness = (at: number) => 1 / (1 + Math.max(0, Date.now() / 1000 - at) / (3 * DAY));

function issuePicks(typed: string): Ranked[] {
  const phrase = fold(typed).trim(), words = phrase.split(/\s+/).filter(Boolean);
  if (!words.length || typed.includes("/")) return [];
  const num = new RegExp(`^(?:(?:${KEY.toLowerCase()}|desk)-?)?(\\d+)$`).exec(phrase)?.[1];
  const found: Ranked[] = [];
  for (const i of issues.bySlug.values()) {
    if (!i.num) continue;
    const id = `${KEY}-${i.num}`, title = fold(i.title), n = String(i.num);
    const rank = n === num ? 0 : num && n.startsWith(num) ? 1 : title.startsWith(phrase) ? 2 : title.includes(phrase) ? 3 : 4;
    if (rank === 4 && !words.every((w) => `${fold(id)} ${title}`.includes(w))) continue;
    found.push({ rank: rank && rank + (i.state === "dropped" ? 1 : -newness(rowOfSession(issues.sessionOf(i.slug))?.at ?? 0)), pick: issuePick(i) });
  }
  return inOrder(found, phrase).slice(0, SHOWN.issues);
}

export async function issuesNamed(words: string): Promise<MentionPick[]> {
  const first = words.split(/\s/)[0];
  return (await agents()).some((a) => a.name === first) ? [] : issuePicks(words).map((f) => f.pick);
}

function issuePick(i: Issue): MentionPick {
  const id = `${KEY}-${i.num}`;
  return { label: i.title, insert: id, key: i.slug, ref: "issue", group: "Issues", issue: { id, state: i.state } };
}

function pathPick(path: string, group?: string): MentionPick {
  const { name, under } = placeOf(path), folder = path.endsWith("/");
  return { label: name, hint: under, insert: pathRef(path), key: path, ref: folder ? "folder" : "file", into: folder ? `@${/\s/.test(path) ? '"' : ""}${path}` : undefined, group };
}

const ask = async <T>(address: string): Promise<T[]> => fetch(address).then((r) => (r.ok ? r.json() : [])).catch(() => []);
const full = (path: string, cwd: string) => {
  const parts = `${cwd}/${path}`.split("/");
  const out: string[] = [];
  for (const [n, part] of parts.entries()) {
    if (part === "..") out.pop();
    else if (part !== "." && (part || !n || n === parts.length - 1)) out.push(part);
  }
  return out.join("/").replace(HOME, "~");
};

async function pathPicks(word: string, { session }: Where): Promise<Ranked[]> {
  const found = await ask<Found>(`/api/live/${session}/refs?q=${encodeURIComponent(word)}`);
  const name = word.slice(word.lastIndexOf("/") + 1).toLowerCase();
  return inOrder(found.map(({ path, project }) => {
    const rank = rankOf(placeOf(path).name.toLowerCase(), name);
    return { rank: project ? rank : Math.max(rank, 1) + (path.endsWith("/") ? 0.3 : 0.6), pick: pathPick(path, "Folders and files") };
  }), word).slice(0, SHOWN.paths);
}

async function insidePicks(word: string, { session, cwd = "~" }: Where): Promise<MentionPick[]> {
  const found = (await ask<string>(`/api/live/${session}/entries?q=${encodeURIComponent(word)}`)).map((p) => (/^[~/]/.test(p) ? p : full(p, cwd)));
  const inside = found.map((p) => ({ ...pathPick(p), hint: undefined }));
  return word.endsWith("/") && word.length > 2 ? [{ ...pathPick(/^[~/]/.test(word) ? word : full(word, cwd)), into: undefined }, ...inside] : inside;
}

function lately(session: string): MentionPick[] {
  const rows = agentRows().filter((r) => r.session !== session).sort((a, b) => b.at - a.at);
  const newest = rows.flatMap((r) => issues.bySlug.get(issues.chats.get(r.key)?.issue ?? "") ?? []);
  const folders = [...new Set(newest.flatMap((i) => (i.folder && i.folder !== "~" && !i.folder.includes("/worktrees/") ? [`${i.folder}/`] : [])))].slice(0, 4);
  return [...folders.map((f) => pathPick(f, "Folders and files")), ...newest.filter((i) => i.num && i.state !== "dropped").slice(0, 4).map(issuePick)];
}

function together(kinds: Ranked[][]): MentionPick[] {
  const found = kinds.filter((g) => g.length);
  const groups = found.length > 1 ? found.map((g) => g.filter((r) => r.rank < NO_MATCH)).filter((g) => g.length) : found;
  return groups.sort((a, b) => Math.floor(a[0].rank) - Math.floor(b[0].rank)).flatMap((g) => (groups.length > 1 ? g.slice(0, BESIDE_OTHERS) : g).map((r) => r.pick));
}

export async function mentions(word: string, where: Where, early: (list: MentionPick[]) => void): Promise<MentionPick[]> {
  if (PATH.test(word)) return insidePicks(word, where);
  const typed = word.toLowerCase();
  if (!typed) {
    void ask(`/api/live/${where.session}/refs?q=`);
    return [...lately(where.session), ...(await agentPicks("", where.opening)).map((a) => a.pick)];
  }
  const asked = pathPicks(word, where), named = await agentPicks(typed, where.opening), known = issuePicks(word);
  const slow = setTimeout(() => early(together([named, known])), SLOW_MS);
  const paths = await asked;
  clearTimeout(slow);
  return together([...(where.opening ? [named, paths] : [paths, named]), known]);
}
