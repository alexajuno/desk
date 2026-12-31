import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expand, HOME, tilde } from "./config.ts";
import { filesIn, git, inFolder, named, scoreOf, SEARCH_ROWS, withFolders } from "./live.ts";
import * as settings from "./settings.ts";

const SKIP = new Set(["node_modules", "vendor", ".venv", "venv", "__pycache__", "dist", "build", ".git"]);
const NEVER = [".cache", ".local", ".config", "node_modules", ".git", "worktrees"];
const DEPENDENCIES = ["vendor", ".venv", "venv", "__pycache__"];
const OUT = new RegExp(`(^|/)(${NEVER.join("|").replaceAll(".", "\\.")})(/|$)`);
const WORKTREE = /^(.*?)\/\.claude\/worktrees\/[^/]+/;
const FRESH_MS = 30_000;
const OWN_MS = 800;
const SLICE_MS = 10;
const GITS = 4;
const NOTES_DEPTH = 3;

export const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

let reposCache: [number, string[]] = [0, []];

export function repos(): string[] {
  if (Date.now() / 1000 - reposCache[0] < 60) return reposCache[1];
  const found: string[] = [], stack: [string, number][] = settings.roots().map((root) => [root, 0]);
  while (stack.length) {
    const [folder, depth] = stack.pop()!;
    let entries: string[];
    try {
      entries = readdirSync(folder).filter((name) => !SKIP.has(name) && !name.startsWith(".") && isDir(join(folder, name))).sort();
    } catch {
      continue;
    }
    for (const name of entries) {
      const entry = join(folder, name);
      if (existsSync(join(entry, ".git"))) found.push(entry);
      else if (depth < 2) stack.push([entry, depth + 1]);
    }
  }
  reposCache = [Date.now() / 1000, found.sort()];
  return reposCache[1];
}

interface Ref { path: string; scored: string; hay: string; cut: number }

const ref = (path: string, scored: string): Ref =>
  ({ path, scored, hay: scored.toLowerCase(), cut: scored.lastIndexOf("/", scored.length - 2) + 1 });

function labelOf(folder: string): string {
  const root = settings.roots().find((root) => folder.startsWith(root + sep));
  return root ? relative(root, folder) : basename(folder);
}

function breathing() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise(setImmediate);
    since = performance.now();
  };
}

async function refsIn(root: string, paths: Iterable<string>): Promise<Ref[]> {
  const under = tilde(root), label = labelOf(root), breathe = breathing(), found: Ref[] = [];
  let n = 0;
  for (const path of paths) {
    if (++n % 500 === 0) await breathe();
    if (!OUT.test(path)) found.push(ref(`${under}/${path}`, `${label}/${path}`));
  }
  return found;
}

let gits = 0;
const waiting: (() => void)[] = [];

async function listRepo(repo: string): Promise<Ref[]> {
  while (gits >= GITS) await new Promise<void>((go) => waiting.push(go));
  gits++;
  const listed = await git(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).finally(() => {
    gits--;
    waiting.shift()?.();
  });
  return refsIn(repo, withFolders(listed?.split("\0").filter(Boolean) ?? []));
}

async function shallow(root: string, depth: number, under = ""): Promise<string[]> {
  const found = (await inFolder(join(root, under))).filter((e) => !e.name.startsWith(".") && !SKIP.has(e.name));
  return (await Promise.all(found.map(async (e) => {
    const path = under + named(e);
    return e.isDirectory() && depth > 1 ? [path, ...(await shallow(root, depth - 1, path))] : [path];
  }))).flat();
}

async function listHome(): Promise<Ref[]> {
  const top = (await inFolder(HOME)).filter((e) => e.isDirectory() && !e.name.startsWith(".") && !OUT.test(e.name))
    .map((e) => ref(`~/${e.name}/`, `${e.name}/`));
  const notes = join(HOME, "notes");
  if (!isDir(notes)) return top;
  return top.concat(existsSync(join(notes, ".git")) ? await listRepo(notes) : await refsIn(notes, await shallow(notes, NOTES_DEPTH)));
}

const lists = new Map<string, { at: number; list: Promise<Ref[]> }>();

function kept(folder: string, read: () => Promise<Ref[]>): Promise<Ref[]> {
  let known = lists.get(folder);
  if (!known) lists.set(folder, known = { at: Date.now(), list: read() });
  else if (Date.now() - known.at >= FRESH_MS) {
    const stale = known, next = read();
    stale.at = Date.now();
    void next.then(() => (stale.list = next));
  }
  return known.list;
}

async function rootOf(cwd: string): Promise<string> {
  const tree = WORKTREE.exec(cwd)?.[0] ?? repos().find((repo) => cwd === repo || cwd.startsWith(repo + sep));
  return tree ?? resolve(cwd, (await git(cwd, ["rev-parse", "--show-cdup"]))?.trim() ?? "");
}

const owned = new WeakMap<string[], Promise<Ref[]>>();

async function ownRefs(cwd: string): Promise<Ref[]> {
  // With respectGitignore off this walks ignored folders too, where dependencies run to 100k files and stall desk. A repo
  // under the folder has a list of its own.
  const paths = await filesIn(cwd, (name, path) => NEVER.includes(name) || DEPENDENCIES.includes(name) || repos().includes(path));
  let known = owned.get(paths);
  if (!known) {
    owned.set(paths, known = rootOf(cwd).then(async (root) => {
      const main = WORKTREE.exec(root)?.[1], label = labelOf(main ?? root), breathe = breathing(), found: Ref[] = [];
      let n = 0;
      for (const path of paths) {
        if (++n % 500 === 0) await breathe();
        const inside = relative(root, resolve(cwd, path)) + (path.endsWith("/") ? "/" : "");
        if (!inside.startsWith("..") && !OUT.test(inside)) found.push(ref(tilde(join(root, inside)), `${label}/${inside}`));
      }
      return found;
    }));
  }
  return known;
}

interface Hit { path: string; project: boolean; tier: number; score: number; own: boolean; length: number }

const before = (a: Hit, b: Hit) =>
  b.tier - a.tier || b.score - a.score || Number(b.own) - Number(a.own) || a.length - b.length || (a.path < b.path ? -1 : 1);

function keep(top: Hit[], hit: Hit) {
  if (top.length === SEARCH_ROWS && before(hit, top[top.length - 1]) > 0) return;
  if (top.some((other) => other.path === hit.path)) return;
  const at = top.findIndex((other) => before(hit, other) < 0);
  top.splice(at < 0 ? top.length : at, 0, hit);
  if (top.length > SEARCH_ROWS) top.pop();
}

function inOrder(hay: string, q: string): boolean {
  for (let i = 0, at = -1; i < q.length; i++) if ((at = hay.indexOf(q[i], at + 1)) < 0) return false;
  return true;
}

function match({ scored, hay: lower, cut }: Ref, q: string, head: string, tail: string, exact: boolean): [number, number] | null {
  const hay = exact ? scored : lower;
  if (!inOrder(hay, q)) return null;
  if (tail) {
    const end = scored.length - (scored.endsWith("/") ? 1 : 0), name = hay.slice(cut, end);
    const inName = scoreOf(scored.slice(cut, end), name, tail);
    const over = inName === null || !head ? 0 : scoreOf(scored.slice(0, cut), hay.slice(0, cut), head);
    if (inName !== null && over !== null) return [name.includes(tail) ? 2 : 1, inName + over];
  }
  return [0, scoreOf(scored, hay, q)!];
}

export async function refs(cwd: string, q: string, used: string[]): Promise<{ path: string; project: boolean }[]> {
  const found = repos(), at = cwd && existsSync(cwd) ? resolve(cwd) : "";
  // The home folder, and any folder over it, is never walked.
  const walkable = at && !(HOME + sep).startsWith(join(at, sep));
  const listing = Promise.all([
    // A folder that is no repo can take seconds to walk; it joins a later ask.
    walkable ? Promise.race([ownRefs(at), sleep(OWN_MS, [] as Ref[], { ref: false })]) : [],
    kept(HOME, listHome),
    ...found.map((repo) => kept(repo, () => listRepo(repo))),
  ]);
  if (!q) return [];
  const projects = new Map([...found, ...used.map((folder) => resolve(expand(folder)))]
    .filter((folder) => folder !== HOME && !OUT.test(tilde(folder)))
    .map((folder) => [`${tilde(folder)}/`, ref(`${tilde(folder)}/`, `${labelOf(folder)}/`)]));

  const cut = q.lastIndexOf("/"), head = q.slice(0, Math.max(cut, 0)), tail = q.slice(cut + 1), exact = q !== q.toLowerCase();
  const own = at && `${tilde(at)}/`, breathe = breathing();
  const folders: Hit[] = [], others: Hit[] = [];
  let n = 0;
  for (const list of [[...projects.values()], ...(await listing)]) {
    for (const entry of list) {
      if (++n % 500 === 0) await breathe();
      const rank = match(entry, q, head, tail, exact);
      if (!rank) continue;
      const project = projects.has(entry.path);
      keep(project ? folders : others,
        { path: entry.path, project, tier: rank[0], score: rank[1], own: Boolean(own) && entry.path.startsWith(own), length: entry.scored.length });
    }
  }
  return [...folders, ...others.slice(0, SEARCH_ROWS - folders.length)].sort(before).map(({ path, project }) => ({ path, project }));
}
