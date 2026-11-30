// A session's changes: a card for each commit it made, in a worktree or on main, and one for what it has not committed,
// all read from git (the user, 28 Oct: "we have diff show while coding, allowing user to catches the problem early",
// and "we might not even create pr in the first place", so no pull request is read). The session is what owns them; an
// issue is only something a session may have.
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import * as agents from "./agents.ts";
import { run } from "./proc.ts";
import { touchedBy, type Call, type Touched } from "./touched.ts";

// One line of a hunk: what it is (" " kept, "+" added, "-" deleted), its numbers in the old and the new file, its text.
export type Line = [kind: " " | "+" | "-", old: number | null, now: number | null, text: string];
export type Hunk = { header: string; lines: Line[] };
// A file's at names what its lines are of, which a thread on them holds: a commit, or, for lines not committed, the blob.
// A file's length is how many lines it has at the step's commit, which the page needs to open the lines its hunks leave
// out (fileAt): none for a binary file, an empty one or one the step deleted.
// Its blob is git's id for the file as the diff leaves it, which changes whenever its text does, so a file the user ticked
// Reviewed unticks once a later step changes it again; a deleted file has none, and is gone.
export type FileDiff = { path: string; at?: string; was?: string; blob?: string; gone?: true; added: number; deleted: number; binary?: true; cut?: true; length?: number; hunks: Hunk[] };
export type StepDiff = { place: string; title: string; commit: string; added: number; deleted: number; files: FileDiff[] };
// Everything the session changed, as Linear's Diff view and GitHub's Files changed show a pull request: each file once
// with what it ends up as, however many steps touched it. "between steps, the same file can be changed... in the end,
// it's still require to read the whole code change" (the user, 11 Nov). base is the commit it starts after, for Since you
// last looked, "" for the whole.
export type WholeDiff = { base: string; commit: string; added: number; deleted: number; files: FileDiff[] };
// Where a drawn file's lines are read: a file on disk, or a path at a commit.
export type Source = { cwd: string; rel: string; commit: string | null };
export type Changes = { steps: StepDiff[]; whole: WholeDiff | null; since: WholeDiff | null; sources: Map<string, Source> };

// The Uncommitted card's commit and place.
export const UNCOMMITTED = "uncommitted";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
// A commit counts as a command's when its author time is within the command's run, this much either side, and, for a
// command that ran longer than LONG_CALL, when the command or its output names it: another session may commit in the same
// repository meanwhile.
const SLACK = 2, LONG_CALL = 10;

// A file's hunks stop past this many lines, marked cut, so one generated file can't swamp the page.
const MOST_LINES = 3000;

// Two commits never change, so neither does the diff between them: each is read from git once.
const read = new Map<string, Promise<FileDiff[]>>();

type Repo = { common: string; top: string; name: string; linked: boolean };
type Commit = { sha: string; parent: string; at: number; made: number; subject: string; repo: Repo };
// A file of a working tree that differs from its HEAD.
type Dirty = { repo: Repo; rel: string; was?: string; untracked: boolean };

// The repository a folder is in, by the folder's nearest parent still there, as a removed worktree's files lead to the
// checkout that held it.
async function repoOf(dir: string): Promise<Repo | null> {
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir);
  const got = await agents.git(dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--git-dir");
  if (!got) return null;
  const [top, common, own] = got.split("\n");
  return { top, common, name: basename(basename(common) === ".git" ? dirname(common) : common), linked: own !== common };
}

const matches = (c: { sha: string; at: number; subject: string }, call: Call) =>
  c.at >= Math.floor(call.from) - SLACK && c.at <= call.to + SLACK
  && (call.to - call.from <= LONG_CALL || call.said.includes(c.subject) || call.said.includes(c.sha.slice(0, 7)));

// The commits the session's commands made in one repository. Found by author time, which a rebase and an amend keep: a
// commit landed after a rebase is found as main now holds it, the copy it replaced left out.
async function madeIn(repo: Repo, calls: Call[]): Promise<Commit[]> {
  if (!calls.length) return [];
  const since = `--since=@${Math.floor(Math.min(...calls.map((c) => c.from))) - 60}`;
  const format = "--format=%H%x1f%P%x1f%at%x1f%ct%x1f%s";
  const [reached, logged] = await Promise.all([
    agents.git(repo.top, "log", "--all", "--max-parents=1", since, format),
    agents.git(repo.top, "log", "--all", "--reflog", "--max-parents=1", since, format),
  ]);
  const reachable = new Set((reached ?? "").split("\n").map((l) => l.split("\x1f")[0]));
  const times = new Map<number, Commit[]>();
  for (const line of (logged ?? "").split("\n").filter(Boolean)) {
    const [sha, parent, at, made, subject] = line.split("\x1f");
    const c = { sha, parent, at: Number(at), made: Number(made), subject, repo };
    if (calls.some((call) => matches(c, call))) times.set(c.at, [...(times.get(c.at) ?? []), c]);
  }
  return [...times.values()].flatMap((same) => {
    const kept = same.some((c) => reachable.has(c.sha)) ? same.filter((c) => reachable.has(c.sha)) : same;
    return [...new Map(kept.sort((a, b) => a.made - b.made).map((c) => [c.subject, c])).values()];
  });
}

// The commits on a worktree's branch since it left main, which holds what a script committed there too.
async function onBranch(repo: Repo): Promise<Commit[]> {
  const fork = await forkOf(repo.top, "HEAD");
  if (!fork) return [];
  const log = await agents.git(repo.top, "log", "--first-parent", "--max-parents=1", "--format=%H%x1f%P%x1f%at%x1f%ct%x1f%s", `${fork}..HEAD`);
  return (log ?? "").split("\n").filter(Boolean).map((line) => {
    const [sha, parent, at, made, subject] = line.split("\x1f");
    return { sha, parent, at: Number(at), made: Number(made), subject, repo };
  });
}

// What a working tree has not committed: all of it in a worktree, which is the session's own, and elsewhere only the
// files its edit tools changed, since other sessions and the user work in a main checkout too.
async function dirtyIn(repo: Repo, edited: string[]): Promise<Dirty[]> {
  if (!repo.linked && !edited.length) return [];
  const got = await run(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--",
    ...(repo.linked ? [] : edited.map((rel) => `:(literal)${rel}`))], { cwd: repo.top }).catch(() => null);
  if (!got || got.code !== 0) return [];
  const parts = got.stdout.split("\0"), out: Dirty[] = [];
  for (let n = 0; n < parts.length; n++) {
    const state = parts[n].slice(0, 2), rel = parts[n].slice(3);
    if (!rel) continue;
    const was = /[RC]/.test(state) ? parts[++n] : undefined; // a rename's old path follows it
    if (!rel.endsWith("/")) out.push({ repo, rel, was, untracked: state === "??" });
  }
  return out;
}

// What the session committed and what it left uncommitted, in every repository it worked in.
async function foundIn(touched: Touched): Promise<{ commits: Commit[]; dirty: Dirty[] }> {
  const folders = new Map<string, Repo | null>();
  for (const dir of touched.dirs) folders.set(dir, await repoOf(dir));
  const tops = new Map<string, Repo>(), commons = new Map<string, Repo>();
  for (const repo of folders.values()) {
    if (!repo) continue;
    tops.set(repo.top, repo);
    if (!commons.has(repo.common) || !repo.linked) commons.set(repo.common, repo);
  }
  const edits = new Map<string, string[]>(); // by working tree, the files edited there
  for (const file of touched.edited) {
    const repo = folders.get(dirname(file));
    if (repo) edits.set(repo.top, [...(edits.get(repo.top) ?? []), relative(repo.top, file)].filter((rel) => !rel.startsWith("..")));
  }
  const commits = new Map<string, Commit>();
  for (const repo of commons.values()) for (const c of await madeIn(repo, touched.calls)) commits.set(c.sha, c);
  const dirty: Dirty[] = [];
  for (const repo of tops.values()) {
    const edited = edits.get(repo.top) ?? [];
    // A worktree counts as the session's once it edited a file there or committed on its branch.
    const branch = repo.linked ? await onBranch(repo) : [];
    if (repo.linked && !edited.length && !branch.some((c) => commits.has(c.sha))) continue;
    for (const c of branch) commits.set(c.sha, c);
    dirty.push(...(await dirtyIn(repo, edited)));
  }
  return { commits: [...commits.values()].sort((a, b) => a.at - b.at || a.made - b.made), dirty };
}

const parentOf = (c: Commit) => c.parent || EMPTY_TREE;

// A working tree's files against a commit, as they stand; an untracked one, which git diff leaves out, against nothing.
async function working(base: string, files: Dirty[]): Promise<FileDiff[]> {
  const top = files[0].repo.top;
  const tracked = files.filter((f) => !f.untracked);
  const out: FileDiff[] = [];
  if (tracked.length)
    out.push(...parse((await agents.git(top, "diff", ...DIFF, base, "--", ...tracked.flatMap((f) => [f.rel, ...(f.was ? [f.was] : [])]).map((p) => `:(literal)${p}`))) ?? ""));
  for (const f of files.filter((f) => f.untracked)) {
    const got = await run(["git", "diff", ...DIFF, "--no-index", "--", "/dev/null", f.rel], { cwd: top }).catch(() => null);
    const parsed = got && parse(got.stdout)[0]; // git diff --no-index exits 1 when they differ
    if (parsed) out.push(parsed);
  }
  for (const f of out) {
    f.at = f.blob ?? "gone";
    if (f.gone || f.binary) continue;
    const held = onDisk(join(top, f.path));
    if (held?.length) f.length = held.length;
  }
  return out;
}

// A file's lines as the disk holds them; null for one gone, or too big to be code.
export function onDisk(path: string): string[] | null {
  try {
    return statSync(path).size > 5 << 20 ? null : lines(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// What a file went through: the commits that touched it, by its newest path, and whether it differs on disk.
type History = { repo: Repo; rel: string; was: string; first?: Commit; last?: Commit; dirty?: Dirty };

// Each file once, with what the commits and the working tree made of it.
async function wholeOf(commits: Commit[], perCommit: FileDiff[][], dirty: Dirty[]): Promise<{ file: FileDiff; source: Source; repo: Repo }[]> {
  const files = new Map<string, History>();
  const key = (repo: Repo, rel: string) => `${repo.common}\0${rel}`;
  const at = (repo: Repo, rel: string, was?: string): History => {
    const old = was ? files.get(key(repo, was)) : undefined;
    if (old) files.delete(key(repo, was!));
    const h = old ?? files.get(key(repo, rel)) ?? { repo, rel, was: was ?? rel };
    h.rel = rel;
    files.set(key(repo, rel), h);
    return h;
  };
  commits.forEach((c, n) => {
    for (const f of perCommit[n]) {
      const h = at(c.repo, f.path, f.was);
      h.first ??= c;
      h.last = c;
    }
  });
  for (const d of dirty) at(d.repo, d.rel, d.was).dirty = d;

  // One git run for the files that share both ends.
  const runs = new Map<string, History[]>();
  for (const h of files.values()) {
    const base = h.first ? parentOf(h.first) : "HEAD";
    const k = h.dirty ? `${h.dirty.repo.top}\0${base}\0` : `${h.repo.common}\0${base}\0${h.last!.sha}`;
    runs.set(k, [...(runs.get(k) ?? []), h]);
  }
  const out: { file: FileDiff; source: Source; repo: Repo }[] = [];
  for (const [k, group] of runs) {
    const [, base, to] = k.split("\0"), repo = group[0].dirty?.repo ?? group[0].repo;
    const diffs = group[0].dirty
      ? await working(base, group.map((h) => ({ repo, rel: h.rel, was: h.was === h.rel ? undefined : h.was, untracked: h.dirty!.untracked && !h.first })))
      : await between(repo.top, base, to, [...new Set(group.flatMap((h) => [h.rel, h.was]))]);
    for (const f of diffs) {
      const h = group.find((h) => h.rel === f.path) ?? group.find((h) => h.was === f.path);
      if (!h) continue;
      out.push({ file: group[0].dirty ? f : { ...f, at: to }, source: { cwd: repo.top, rel: f.path, commit: group[0].dirty ? null : to }, repo: h.repo });
    }
  }
  return out;
}

// The session's changes; with since, a commit of it, also what came after that commit, as Since you last looked shows
// it (reviews.ts): none when that is the newest, or none of the session's.
export async function ofSession(session: string, since?: string): Promise<Changes> {
  const { commits, dirty } = await foundIn(touchedBy(session));
  const perCommit = await Promise.all(commits.map((c) => between(c.repo.top, parentOf(c), c.sha)));
  const sources = new Map<string, Source>();
  // Paths name their repository once the session changed more than one.
  const many = new Set([...commits, ...dirty].map((c) => c.repo.common)).size > 1;
  const named = (repo: Repo, f: FileDiff, source: Source): FileDiff => {
    const out = many ? { ...f, path: `${repo.name}/${f.path}`, was: f.was && `${repo.name}/${f.was}` } : f;
    sources.set(`${out.at}\0${out.path}`, source);
    return out;
  };
  const step = (place: string, title: string, commit: string, files: FileDiff[]): StepDiff =>
    ({ place, title, commit, added: sum(files, "added"), deleted: sum(files, "deleted"), files });
  const steps = commits.map((c, n) => step(`${n + 1}`, c.subject || c.sha.slice(0, 7), c.sha,
    perCommit[n].map((f) => named(c.repo, { ...f, at: c.sha }, { cwd: c.repo.top, rel: f.path, commit: c.sha }))));
  const left: FileDiff[] = [];
  for (const top of new Set(dirty.map((d) => d.repo.top))) {
    const group = dirty.filter((d) => d.repo.top === top);
    for (const f of await working("HEAD", group)) left.push(named(group[0].repo, f, { cwd: top, rel: f.path, commit: null }));
  }
  if (left.length) steps.push(step(UNCOMMITTED, "Uncommitted", UNCOMMITTED, left));

  const over = async (from: number, base: string): Promise<WholeDiff> => {
    const files = (await wholeOf(commits.slice(from), perCommit.slice(from), dirty)).map((w) => named(w.repo, w.file, w.source));
    return { base, commit: commits.at(-1)?.sha ?? UNCOMMITTED, added: sum(files, "added"), deleted: sum(files, "deleted"), files };
  };
  const after = since ? commits.findIndex((c) => c.sha === since) + 1 : 0;
  return {
    steps,
    whole: steps.length ? await over(0, "") : null,
    since: after && after < commits.length ? await over(after, since!) : null,
    sources,
  };
}

// Where the commit's branch left main: with main and origin's main, the newer of the two, as git merge-base finds against
// both at once.
async function forkOf(cwd: string, commit: string): Promise<string | null> {
  const mains = [];
  for (const ref of ["main", "master", "origin/HEAD", "origin/main", "origin/master"])
    if (await agents.git(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`)) mains.push(ref);
  return mains.length ? agents.git(cwd, "merge-base", commit, ...mains) : null;
}

const sum = (files: FileDiff[], key: "added" | "deleted") => files.reduce((n, f) => n + f[key], 0);

const DIFF = ["--no-color", "--no-ext-diff", "--find-renames", "--full-index", "-U3"];

// The diff between two commits, of all their files or of paths alone.
function between(cwd: string, from: string, to: string, paths: string[] = []): Promise<FileDiff[]> {
  const key = [cwd, from, to, ...paths].join("\0");
  if (!read.has(key)) {
    if (read.size > 500) read.delete(read.keys().next().value!);
    const got = agents.git(cwd, "diff", ...DIFF, from, to, "--", ...paths.map((p) => `:(literal)${p}`))
      .then((text) => measured(cwd, to, parse(text ?? "")));
    got.then((files) => { if (!files.length) read.delete(key); }); // git may have failed: try again next time
    read.set(key, got);
  }
  return read.get(key)!;
}

// How long each file is at the step's commit, all in one git run: git grep counts the lines that match "", which is
// every line, a last one with no line break too, and leaves out a binary file (-I), an empty one and one not there.
async function measured(cwd: string, commit: string, files: FileDiff[]): Promise<FileDiff[]> {
  const text = files.some((f) => !f.binary)
    ? await agents.git(cwd, "grep", "-I", "-c", "", commit, "--", ...files.filter((f) => !f.binary).map((f) => `:(literal)${f.path}`))
    : null;
  const lengths = new Map<string, number>();
  for (const line of (text ?? "").split("\n")) { // <commit>:<path>:<count>, the path perhaps holding a colon of its own
    const end = line.lastIndexOf(":");
    if (line.startsWith(`${commit}:`) && end > commit.length) lengths.set(line.slice(commit.length + 1, end), Number(line.slice(end + 1)));
  }
  for (const f of files) if (lengths.has(f.path)) f.length = lengths.get(f.path);
  return files;
}

// A file's lines at a commit, for the lines its diff leaves out (pages.ts, changedFilePage), read from git as they are: not
// through agents.git, whose trim would take a first line's indent and the empty lines at the end. A commit never
// changes, so each file is read once, and the 50 read last are kept.
const held = new Map<string, Promise<string[] | null>>();

export function fileAt(cwd: string, commit: string, path: string): Promise<string[] | null> {
  const key = `${cwd}\0${commit}:${path}`;
  const got = held.get(key) ?? run(["git", "cat-file", "blob", `${commit}:${path}`], { cwd })
    .then((r) => (r.code === 0 ? lines(r.stdout) : null), () => null);
  held.delete(key); // so it counts as read last
  held.set(key, got);
  if (held.size > 50) held.delete(held.keys().next().value!);
  got.then((read) => { if (!read) held.delete(key); }); // git may have failed: try again next time
  return got;
}

const lines = (text: string) => {
  const all = text.split("\n");
  if (text.endsWith("\n")) all.pop();
  return all;
};

// git's unified diff, file by file.
export function parse(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | null = null, hunk: Hunk | null = null, old = 0, now = 0, count = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = / b\/(.*)$/.exec(line);
      file = { path: m ? m[1] : line.slice(11), added: 0, deleted: 0, hunks: [] };
      files.push(file);
      hunk = null; count = 0;
    } else if (!file) continue;
    else if (!hunk && line.startsWith("rename from ")) file.was = line.slice(12);
    else if (!hunk && line.startsWith("rename to ")) file.path = line.slice(10);
    else if (!hunk && line.startsWith("+++ ") && line !== "+++ /dev/null") file.path = line.slice(6);
    else if (!hunk && line.startsWith("Binary files ")) file.binary = true;
    else if (!hunk && line.startsWith("deleted file mode ")) file.gone = true;
    else if (!hunk && line.startsWith("index ")) {
      const blob = /^index [0-9a-f]+\.\.([0-9a-f]+)/.exec(line)?.[1];
      if (blob && !/^0+$/.test(blob)) file.blob = blob;
    }
    else if (line.startsWith("@@ ")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
      if (!m) continue;
      [old, now] = [Number(m[1]), Number(m[2])];
      hunk = { header: m[3], lines: [] };
      if (count < MOST_LINES) file.hunks.push(hunk);
    } else if (hunk && (line[0] === " " || line[0] === "+" || line[0] === "-")) {
      const kind = line[0] as Line[0];
      if (kind === "+") file.added++;
      if (kind === "-") file.deleted++;
      if (count++ >= MOST_LINES) { file.cut = true; continue; }
      hunk.lines.push([kind, kind === "+" ? null : old++, kind === "-" ? null : now++, line.slice(1)]);
    }
  }
  return files;
}
