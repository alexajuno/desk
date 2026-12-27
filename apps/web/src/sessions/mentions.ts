import { CLOSED, fold, KEY, type State } from "../lib/desk";
import { issues } from "../store/issues";
import { mentionOf, pathRef, placeOf, type RefKind } from "./refs";

export interface MentionPick {
  label: string;
  hint?: string;
  insert: string;
  ref: RefKind;
  into?: string; // what Tab writes, to go on inside a folder
  group?: string;
  issue?: { id: string; state: State };
}

interface Ranked { pick: MentionPick; rank: number }
interface Where { session: string; cwd?: string; opening: boolean }

const PATH = /^(~|\.\.?)?\//;
const HOME = /^\/home\/[^/]+(?=\/|$)/;
const SHOWN = { paths: 7, issues: 5, agents: 6 };
const BESIDE_OTHERS = 3;

type Agent = { name: string; description: string };
let agentList: Promise<Agent[]> | null = null;
const agents = (): Promise<Agent[]> => (agentList ??= fetch("/api/agents").then((r) => r.json()).catch(() => (agentList = null, [])));

const rankOf = (name: string, word: string) => {
  const at = name.indexOf(word);
  return at < 0 ? 5 : name === word ? 0 : at === 0 ? 1 : /[^a-z0-9]/.test(name[at - 1]) ? 2 : 3;
};

const best = (found: Ranked[]) => found.sort((a, b) => a.rank - b.rank);

async function agentPicks(word: string, opening: boolean): Promise<Ranked[]> {
  return best((await agents()).map((a) => ({
    rank: rankOf(a.name.toLowerCase(), word),
    pick: { label: a.name, hint: a.description, insert: opening ? `@${a.name}` : mentionOf(a.name), ref: "agent" as const, group: "Agents" },
  })).filter((a) => a.rank < 5)).slice(0, SHOWN.agents);
}

export function issuePicks(typed: string): Ranked[] {
  const phrase = fold(typed).trim(), words = phrase.split(/\s+/).filter(Boolean);
  if (!words.length || typed.includes("/")) return [];
  const num = new RegExp(`^(?:${KEY.toLowerCase()}-?)?(\\d+)$`).exec(phrase)?.[1];
  const found: (Ranked & { created: string; closed: boolean })[] = [];
  for (const i of issues.bySlug.values()) {
    if (!i.num) continue;
    const id = `${KEY}-${i.num}`, title = fold(i.title), n = String(i.num);
    const rank = n === num ? 0 : num && n.startsWith(num) ? 1 : title.startsWith(phrase) ? 2 : title.includes(phrase) ? 3 : 4;
    if (rank === 4 && !words.every((w) => `${fold(id)} ${title}`.includes(w))) continue;
    found.push({ rank, created: i.created, closed: CLOSED.includes(i.state), pick: issuePick(id, i.title, i.state) });
  }
  return found.sort((a, b) => Number(a.closed) - Number(b.closed) || a.rank - b.rank || b.created.localeCompare(a.created)).slice(0, SHOWN.issues);
}

const issuePick = (id: string, title: string, state: State): MentionPick => ({ label: title, insert: id, ref: "issue", group: "Issues", issue: { id, state } });

function pathPick(path: string, group?: string): MentionPick {
  const { name, under } = placeOf(path), folder = path.endsWith("/");
  return { label: name, hint: under, insert: pathRef(path), ref: folder ? "folder" : "file", into: folder ? `@${/\s/.test(path) ? '"' : ""}${path}` : undefined, group };
}

const ask = async (address: string): Promise<string[]> => (await fetch(address)).json().catch(() => []);
const full = (path: string, cwd: string) => {
  const parts = `${cwd}/${path}`.split("/");
  const out: string[] = [];
  for (const [n, part] of parts.entries()) {
    if (part === "..") out.pop();
    else if (part !== "." && (part || !n || n === parts.length - 1)) out.push(part);
  }
  return out.join("/").replace(HOME, "~");
};

async function pathPicks(word: string, { session, cwd = "~" }: Where): Promise<Ranked[]> {
  const q = encodeURIComponent(word);
  const [folders, files] = await Promise.all([ask(`/api/folders?q=${q}`), ask(`/api/live/${session}/files?q=${q}`)]);
  const projects = new Set(folders.map((f) => `${f}/`));
  const paths = [...new Set([...projects, ...files.map((f) => full(f, cwd))])].filter((p) => !/^~\/\.(cache|local|config)\//.test(p));
  return best(paths.map((path) => {
    const rank = rankOf(placeOf(path).name.toLowerCase(), word);
    return { rank: projects.has(path) ? rank : Math.max(rank, 1) + (path.endsWith("/") ? 0.3 : 0.6), pick: pathPick(path, "Folders and files") };
  })).slice(0, SHOWN.paths);
}

async function insidePicks(word: string, { session, cwd = "~" }: Where): Promise<MentionPick[]> {
  const found = (await ask(`/api/live/${session}/entries?q=${encodeURIComponent(word)}`)).map((p) => (/^[~/]/.test(p) ? p : full(p, cwd)));
  const inside = found.map((p) => ({ ...pathPick(p), hint: undefined }));
  return word.endsWith("/") && word.length > 2 ? [{ ...pathPick(/^[~/]/.test(word) ? word : full(word, cwd)), into: undefined }, ...inside] : inside;
}

function lately(): MentionPick[] {
  const newest = [...issues.bySlug.values()].filter((i) => i.num).sort((a, b) => b.created.localeCompare(a.created));
  const folders = [...new Set(newest.flatMap((i) => (i.folder && i.folder !== "~" && !i.folder.includes("/worktrees/") ? [`${i.folder}/`] : [])))].slice(0, 4);
  return [...folders.map((f) => pathPick(f, "Folders and files")), ...newest.filter((i) => i.state !== "dropped").slice(0, 4).map((i) => issuePick(`${KEY}-${i.num}`, i.title, i.state))];
}

export async function mentions(word: string, where: Where): Promise<MentionPick[]> {
  if (PATH.test(word)) return insidePicks(word, where);
  const typed = word.toLowerCase();
  if (!typed) {
    const named = (await agentPicks("", where.opening)).map((a) => a.pick);
    return [...lately(), ...named];
  }
  const [paths, named] = await Promise.all([pathPicks(typed, where), agentPicks(typed, where.opening)]);
  const groups = [...(where.opening ? [named, paths] : [paths, named]), issuePicks(word)].filter((g) => g.length);
  return groups.sort((a, b) => Math.floor(a[0].rank) - Math.floor(b[0].rank)).flatMap((g) => (groups.length > 1 ? g.slice(0, BESIDE_OTHERS) : g).map((r) => r.pick));
}
