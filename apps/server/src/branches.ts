import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { git } from "./agents.ts";
import { run } from "./proc.ts";
import type { Call } from "./touched.ts";

export type Repo = { common: string; top: string; name: string; linked: boolean };
export type Made = { sha: string; at: number; made: number; subject: string };
export type Commit = { sha: string; title: string; body: string; at: number; added: number; deleted: number };
// A file of a working tree that differs from its HEAD.
export type Dirty = { top: string; rel: string; was?: string };
export type Span = { base: string; fork: string; trunk: string; tip: string };

const TRUNKS = ["dev", "develop", "main", "master"];
// A commit counts as a command's when its author time is within the command's run, this much either side, and, for a
// command that ran longer than LONG_CALL, when the command or its output names it: another session may commit in the same
// repository meanwhile.
const SLACK = 2, LONG_CALL = 10;

// The repository a folder is in, by the folder's nearest parent still there, as a removed worktree's files lead to the
// checkout that held it.
export async function repoOf(dir: string): Promise<Repo | null> {
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir);
  const got = await git(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--git-dir");
  if (!got) return null;
  const [top, common, own] = got.split("\n");
  return { top, common, name: basename(basename(common) === ".git" ? dirname(common) : common), linked: own !== common };
}

const fixed = new Map<string, Promise<string | null>>();

function always(cwd: string, ...args: string[]): Promise<string | null> {
  const key = [cwd, ...args].join("\0"), kept = fixed.get(key);
  if (kept) return kept;
  if (fixed.size > 5000) fixed.delete(fixed.keys().next().value!);
  const got = run(["git", ...args], { cwd }).then((ran) => {
    if (ran.code > 1) fixed.delete(key);
    return ran.code === 0 ? ran.stdout.trim() : null;
  }, () => (fixed.delete(key), null));
  fixed.set(key, got);
  return got;
}

export const branchAt = (top: string) => git(top, "symbolic-ref", "--short", "-q", "HEAD");

export async function worktreesOf(cwd: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const block of ((await git(cwd, "worktree", "list", "--porcelain")) ?? "").split("\n\n")) {
    const top = /^worktree (.+)$/m.exec(block)?.[1], branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (top && branch && existsSync(top)) found.set(branch, top);
  }
  return found;
}

type Ref = { name: string; sha: string };

const looking = new AsyncLocalStorage<Map<string, Promise<Map<string, string>>>>();

export const atOnce = <T>(look: () => Promise<T>): Promise<T> => looking.run(new Map(), look);

const refsIn = async (cwd: string, ...under: string[]) =>
  new Map(((await git(cwd, "for-each-ref", "--format=%(refname) %(objectname)", ...under)) ?? "").split("\n").map((l) => l.split(" ") as [string, string]));

const there = async (cwd: string, names: string[]): Promise<Ref[]> => {
  if (!names.length) return [];
  const held = looking.getStore();
  if (held && !held.has(cwd)) held.set(cwd, refsIn(cwd, "refs/heads", "refs/remotes/origin"));
  const refs = await (held?.get(cwd) ?? refsIn(cwd, ...names.flatMap((n) => [`refs/heads/${n}`, `refs/remotes/origin/${n}`])));
  return names.flatMap((name) => [`refs/heads/${name}`, `refs/remotes/origin/${name}`].flatMap((ref) => (refs.has(ref) ? [{ name, sha: refs.get(ref)! }] : [])));
};

export async function trunksOf(cwd: string): Promise<Ref[]> {
  const own = (await git(cwd, "symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"))?.replace(/^origin\//, "");
  const found = await there(cwd, [...new Set([...TRUNKS, ...(own ? [own] : [])])]), only = found.length ? null : await branchAt(cwd);
  return only ? there(cwd, [only]) : found;
}

export const isAncestor = async (cwd: string, a: string, b: string) => a === b || (await always(cwd, "merge-base", "--is-ancestor", a, b)) !== null;

export async function tipOf(cwd: string, branch: string): Promise<string | null> {
  const [first, second] = await there(cwd, [branch]);
  if (!first) return null;
  return second && (await isAncestor(cwd, first.sha, second.sha)) ? second.sha : first.sha;
}

async function nearest(cwd: string, tip: string, refs: Ref[]): Promise<(Ref & { ahead: number }) | null> {
  let best: (Ref & { ahead: number }) | null = null;
  for (const r of refs) {
    const ahead = Number((await always(cwd, "rev-list", "--count", `${r.sha}..${tip}`)) ?? NaN);
    if (Number.isFinite(ahead) && (!best || ahead < best.ahead)) best = { ...r, ahead };
  }
  return best;
}

export async function spanOf(cwd: string, branch: string, { into, others = [], tip: given }: { into?: string; others?: string[]; tip?: string } = {}): Promise<Span | null> {
  const tip = given ?? (await tipOf(cwd, branch));
  if (!tip) return null;
  const trunks = (await trunksOf(cwd)).filter((t) => t.name !== branch);
  const trunk = await nearest(cwd, tip, trunks);
  const named = into ? await nearest(cwd, tip, await there(cwd, [into])) : null;
  const under: Ref[] = [];
  if (!named) for (const o of await there(cwd, others.filter((o) => o !== branch))) if (!(await isAncestor(cwd, tip, o.sha))) under.push(o);
  const base = named ?? (await nearest(cwd, tip, [...trunks, ...under]));
  if (!base) return null;
  const fork = first(await always(cwd, "merge-base", base.sha, tip));
  if (!fork) return null;
  return { base: base.name, fork, trunk: (trunk && first(await always(cwd, "merge-base", trunk.sha, tip))) || fork, tip };
}

const first = (text: string | null) => text?.split("\n")[0] || null;

export async function ownOf(cwd: string, { fork, trunk, tip }: Span): Promise<string[]> {
  return ((await always(cwd, "rev-list", "--no-merges", "--topo-order", "--reverse", tip, "--not", fork, trunk)) ?? "").split("\n").filter(Boolean);
}

const starts = new Map<string, string>();

export async function startOf(cwd: string, { fork, trunk }: Span): Promise<string> {
  const key = `${fork}\0${trunk}`, kept = starts.get(key);
  if (kept) return kept;
  let start = fork;
  if (!(await isAncestor(cwd, trunk, fork))) {
    const merged = await run(["git", "merge-tree", "--write-tree", "-X", "theirs", fork, trunk], { cwd }).catch(() => null);
    const tree = merged?.stdout.split("\n")[0] ?? "";
    if (/^[0-9a-f]{40,64}$/.test(tree)) start = tree;
  }
  starts.set(key, start);
  return start;
}

const FIELDS = "%H%x1f%at%x1f%ct%x1f%s";
const madeFrom = (text: string | null): Made[] => (text ?? "").split("\n").filter(Boolean).map((line) => {
  const [sha, at, made, subject] = line.split("\x1f");
  return { sha, at: Number(at), made: Number(made), subject };
});
export const sameAs = (c: { at: number; subject: string }) => `${c.at}\0${c.subject}`;

export const madeBy = async (cwd: string, shas: string[]): Promise<Made[]> =>
  (shas.length ? madeFrom(await always(cwd, "log", "--no-walk=unsorted", `--format=${FIELDS}`, ...shas)) : []);

export async function landedOf(cwd: string, span: Span): Promise<Span | null> {
  const own = await ownOf(cwd, span);
  if (!own.length) return null;
  const into = [...(await there(cwd, [span.base])), ...(await trunksOf(cwd))];
  for (const { name, sha } of into) if (await isAncestor(cwd, span.tip, sha)) return { ...span, base: name };
  const mine = (await madeBy(cwd, own)).map(sameAs);
  for (const { name, sha } of into) {
    const copies = new Map(madeFrom(await always(cwd, "log", "--no-merges", `--format=${FIELDS}`, sha, "--not", span.fork, span.trunk)).map((c) => [sameAs(c), c.sha]));
    const found = mine.map((m) => copies.get(m));
    if (!found.every((sha) => sha !== undefined)) continue;
    const tip = found.at(-1)!, fork = await always(cwd, "rev-parse", "--verify", "-q", `${found[0]}^`);
    const straight = fork && Number(await always(cwd, "rev-list", "--count", `${fork}..${tip}`)) === found.length;
    return straight ? { base: name, fork, trunk: fork, tip } : { ...span, base: name };
  }
  return null;
}

export type Followed = { span: Span | null; landed: boolean };
export type Pull = { base: string; head: string; merge: string | null; merged: boolean };

export async function follow(cwd: string, branch: string, was: Followed, { pr, others }: { pr?: Pull; others?: string[] } = {}): Promise<Followed> {
  const alive = await tipOf(cwd, branch), tip = alive ?? (pr && (await git(cwd, "rev-parse", "--verify", "-q", `${pr.head}^{commit}`)));
  if (was.span && was.landed && (!tip || tip === was.span.tip || !alive)) return was;
  if (tip) {
    const span = await spanOf(cwd, branch, { into: pr?.base, others, tip });
    if (span && (await ownOf(cwd, span)).length) {
      const landed = await landedOf(cwd, span);
      return { span: landed ? (alive ? { ...span, base: landed.base } : landed) : span, landed: Boolean(landed || pr?.merged) };
    }
    if (!was.span && pr?.merge) {
      const fork = first(await always(cwd, "merge-base", `${pr.merge}^1`, tip));
      if (fork) return { span: { base: pr.base, fork, trunk: fork, tip }, landed: true };
    }
    if (!was.span) return { span, landed: false };
  }
  if (!was.span) return was;
  const landed = await landedOf(cwd, was.span);
  if (landed) return { span: alive ? { ...was.span, base: landed.base } : landed, landed: true };
  return pr?.merged ? { span: was.span, landed: true } : was;
}

const known = new Map<string, Commit>();
const TRAILERS = /\n*^(?:Co-Authored-By|Claude-Session|Signed-off-by):[^\n]*/gim;

export async function commitsOf(cwd: string, shas: string[]): Promise<Commit[]> {
  const left = shas.filter((sha) => !known.has(sha));
  if (left.length) {
    const text = await run(["git", "log", "--no-walk=unsorted", "--find-renames", "--numstat", "--format=%x1e%H%x1f%at%x1f%s%x1f%b%x1f", ...left], { cwd }).catch(() => null);
    for (const part of (text?.code === 0 ? text.stdout : "").split("\x1e").slice(1)) {
      const [sha, at, title, body, stat] = part.split("\x1f");
      let added = 0, deleted = 0;
      for (const m of stat.matchAll(/^(\d+)\t(\d+)\t/gm)) { added += Number(m[1]); deleted += Number(m[2]); }
      known.set(sha, { sha, title, body: body.replace(TRAILERS, "").trim(), at: Number(at), added, deleted });
    }
  }
  return shas.flatMap((sha) => known.get(sha) ?? []);
}

type Entry = { mode: string; blob: string };

async function withIndex<T>(fn: (env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "desk-index-"));
  try {
    return await fn({ ...process.env, GIT_INDEX_FILE: join(dir, "index") });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function ran(argv: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; input?: string }): Promise<string | null> {
  const got = await run(argv, opts).catch(() => null);
  return got?.code === 0 ? got.stdout.trim() : null;
}

const treeOf = (cwd: string, entries: Map<string, Entry>) => withIndex(async (env) => {
  const input = [...entries].map(([path, e]) => `${e.mode} ${e.blob}\t${path}\0`).join("");
  if ((await ran(["git", "update-index", "-z", "--index-info"], { cwd, env, input })) === null) return null;
  return ran(["git", "write-tree", "--missing-ok"], { cwd, env });
});

export async function treeWith(top: string, tree: string, dirty: Dirty[]): Promise<string | null> {
  if (!dirty.length) return tree;
  return withIndex(async (env) => {
    const input = dirty.flatMap((d) => [...(d.was ? [d.was] : []), d.rel]).map((p) => `${p}\0`).join("");
    if ((await ran(["git", "read-tree", tree], { cwd: top, env })) === null) return null;
    if ((await ran(["git", "update-index", "--add", "--remove", "-z", "--stdin"], { cwd: top, env, input })) === null) return null;
    return ran(["git", "write-tree", "--missing-ok"], { cwd: top, env });
  });
}

const NONE = /^0+$/;

export async function treesOf(cwd: string, shas: string[], dirty: Dirty[] = []): Promise<{ from: string; to: string } | null> {
  const before = new Map<string, Entry | null>(), after = new Map<string, Entry | null>();
  if (shas.length) {
    const raw = await run(["git", "log", "--no-walk=unsorted", "--raw", "--no-renames", "--no-abbrev", "-z", "--format=", ...shas], { cwd }).catch(() => null);
    if (raw?.code !== 0) return null;
    const parts = raw.stdout.split("\0");
    for (let n = 0; n < parts.length; n++) {
      const m = /^\s*:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) [A-Z]/.exec(parts[n]);
      if (!m) continue;
      const path = parts[++n];
      if (!before.has(path)) before.set(path, NONE.test(m[3]) ? null : { mode: m[1], blob: m[3] });
      after.set(path, NONE.test(m[4]) ? null : { mode: m[2], blob: m[4] });
    }
  }
  if (dirty.length) {
    const paths = [...new Set(dirty.flatMap((d) => [d.rel, ...(d.was ? [d.was] : [])]))].filter((p) => !before.has(p));
    const listed = paths.length ? await run(["git", "ls-tree", "-z", "HEAD", "--", ...paths], { cwd: dirty[0].top }).catch(() => null) : null;
    for (const p of paths) before.set(p, null);
    for (const line of (listed?.stdout ?? "").split("\0").filter(Boolean)) {
      const m = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(line);
      if (m) { before.set(m[3], { mode: m[1], blob: m[2] }); after.set(m[3], { mode: m[1], blob: m[2] }); }
    }
  }
  const held = (entries: Map<string, Entry | null>) => new Map([...entries].filter((e): e is [string, Entry] => e[1] !== null));
  const from = await treeOf(cwd, held(before)), to = await treeOf(cwd, held(after));
  const left = to && (await treeWith(dirty[0]?.top ?? cwd, to, dirty));
  return from && left ? { from, to: left } : null;
}

// What a working tree has not committed: all of it in a worktree, which is the session's own, and elsewhere only the
// files its edit tools changed, since other sessions and the user work in a main checkout too.
export async function dirtyIn(repo: Repo, edited: string[]): Promise<Dirty[]> {
  if (!repo.linked && !edited.length) return [];
  const got = await run(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--",
    ...(repo.linked ? [] : edited.map((rel) => `:(literal)${rel}`))], { cwd: repo.top }).catch(() => null);
  if (!got || got.code !== 0) return [];
  const parts = got.stdout.split("\0"), out: Dirty[] = [];
  for (let n = 0; n < parts.length; n++) {
    const state = parts[n].slice(0, 2), rel = parts[n].slice(3);
    if (!rel) continue;
    const was = /[RC]/.test(state) ? parts[++n] : undefined; // a rename's old path follows it
    if (!rel.endsWith("/")) out.push({ top: repo.top, rel, ...(was && state.includes("R") ? { was } : {}) });
  }
  return out;
}

const matches = (c: Made, call: Call, here: boolean) =>
  c.at >= Math.floor(call.from) - SLACK && c.at <= call.to + SLACK
  && ((here && call.to - call.from <= LONG_CALL) || call.said.includes(c.subject) || call.said.includes(c.sha.slice(0, 7)));

const logs = new Map<string, { refs: string; since: string; made: Promise<Made[]> }>();

// The commits the session's commands made in one repository. Found by author time, which a rebase and an amend keep: a
// commit landed after a rebase is found as main now holds it, the copy it replaced left out.
export async function madeIn(repo: Repo, calls: Call[], here: (call: Call) => boolean): Promise<Made[]> {
  if (!calls.length) return [];
  const since = `--since=@${Math.floor(Math.min(...calls.map((c) => c.from))) - 60}`;
  const refs = createHash("sha1").update((await git(repo.top, "for-each-ref", "--format=%(objectname)")) ?? "").digest("hex"), kept = logs.get(repo.common);
  if (kept?.refs !== refs || kept.since !== since) logs.set(repo.common, { refs, since, made: git(repo.top, "log", "--all", "--max-parents=1", since, `--format=${FIELDS}`).then(madeFrom) });
  const logged = await logs.get(repo.common)!.made;
  const copies = new Map<string, Made>();
  for (const c of logged.filter((c) => calls.some((call) => matches(c, call, here(call)))).sort((a, b) => a.made - b.made)) copies.set(sameAs(c), c);
  return [...copies.values()];
}

export async function onTrunk(cwd: string, shas: string[]): Promise<Set<string>> {
  const trunks = await trunksOf(cwd);
  if (!trunks.length || !shas.length) return new Set();
  const off = new Set(((await always(cwd, "rev-list", "--no-walk=unsorted", ...shas, "--not", ...trunks.map((t) => t.sha))) ?? "").split("\n"));
  return new Set(shas.filter((sha) => !off.has(sha)));
}

export async function holding(cwd: string, sha: string): Promise<string | null> {
  const refs = ((await git(cwd, "for-each-ref", `--contains=${sha}`, "--format=%(refname) %(objectname)", "refs/heads", "refs/remotes/origin")) ?? "").split("\n").filter(Boolean);
  let best: { name: string; past: number } | null = null;
  for (const [ref, at] of refs.map((l) => l.split(" "))) {
    const name = ref.replace(/^refs\/(?:heads|remotes\/origin)\//, "");
    const past = Number(await always(cwd, "rev-list", "--count", `${sha}..${at}`));
    if (name !== "HEAD" && (!best || past < best.past)) best = { name, past };
  }
  return best?.name ?? null;
}

export const remoteOf = async (cwd: string): Promise<string | null> =>
  /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec((await git(cwd, "remote", "get-url", "origin")) ?? "")?.[1].toLowerCase() ?? null;
