import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import * as branches from "./branches.ts";
import type { Commit, Dirty, Repo, Span } from "./branches.ts";
import * as comments from "./comments.ts";
import * as db from "./db.ts";
import { between, linesOf, type FileDiff } from "./diff.ts";
import * as github from "./github.ts";
import { HttpError } from "./httperror.ts";
import { adopt, asRow, cwdOf, listed, ofSession, rowIn, rowsOf, type Owner, type Row } from "./owners.ts";
import { sleep } from "./proc.ts";
import * as reviews from "./reviews.ts";
import * as settings from "./settings.ts";
import { touchedBy } from "./touched.ts";
import * as turns from "./turns.ts";

export const UNCOMMITTED = "uncommitted";

export type Shown = { added: number; deleted: number; files: FileDiff[] };
export type Change = { id: string; name: string; branch: string | null; base: string; landed: boolean; pr: Pick<github.Pull, "number" | "url" | "state"> | null; commits: Commit[]; reviewed: Record<string, string> } & Shown;

const spanIn = (r: Row): Span | null => (r.fork && r.trunk && r.tip ? { base: r.base, fork: r.fork, trunk: r.trunk, tip: r.tip } : null);
const sum = (files: FileDiff[]): Shown => ({ added: files.reduce((n, f) => n + f.added, 0), deleted: files.reduce((n, f) => n + f.deleted, 0), files });

async function add(owner: string, at: Pick<Row, "repo" | "name" | "branch" | "base" | "by">): Promise<Row> {
  return db.write(async (tx) => {
    const had = (await rowsOf(owner, tx)).find((r) => r.repo === at.repo && r.branch === at.branch);
    if (had) return had;
    return asRow((await tx.query<Record<string, unknown>>(
      "insert into changes (id, owner, repo, name, branch, base, by) values ($1, $2, $3, $4, $5, $6, $7) returning *",
      [`ch-${randomUUID().slice(0, 6)}`, owner, at.repo, at.name, at.branch, at.base, at.by])).rows[0]);
  });
}

async function keep(was: Row, now: Row) {
  const same = JSON.stringify([was.base, was.fork, was.trunk, was.tip, was.commits, was.pr, was.landed]) === JSON.stringify([now.base, now.fork, now.trunk, now.tip, now.commits, now.pr, now.landed]);
  if (!same) await db.write((tx) => tx.query("update changes set base = $2, fork = $3, trunk = $4, tip = $5, commits = $6, pr = $7, landed = $8 where id = $1",
    [now.id, now.base, now.fork, now.trunk, now.tip, now.commits, now.pr, now.landed]));
}

function topOf(dir: string): string | null {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return at;
    if (at === dirname(at)) return null;
  }
}

async function repoAt(dir: string, known: Map<string, Repo | null>): Promise<Repo | null> {
  const top = topOf(dir);
  if (!top) return null;
  if (!known.has(top)) known.set(top, await branches.repoOf(top));
  return known.get(top)!;
}

type Found = { repos: Map<string, Repo>; edits: Map<string, string[]>; calls: Awaited<ReturnType<typeof touchedBy>>["calls"]; known: Map<string, Repo | null> };

async function lookAt(o: Owner): Promise<Found> {
  const facts = await Promise.all(o.sessions.map(touchedBy)), known = new Map<string, Repo | null>(), edits = new Map<string, string[]>();
  const repos = new Map<string, Repo>();
  for (const dir of new Set([...facts.flatMap((f) => f.dirs), ...o.folders])) {
    const repo = await repoAt(dir, known);
    if (repo && !repos.has(repo.common)) repos.set(repo.common, repo);
  }
  for (const file of new Set(facts.flatMap((f) => f.edited))) {
    const repo = await repoAt(dirname(file), known);
    if (repo) edits.set(repo.top, [...(edits.get(repo.top) ?? []), relative(repo.top, file)]);
  }
  return { repos, edits, calls: facts.flatMap((f) => f.calls), known };
}

const under = (folder: string, repo: Repo) => `${cwdOf(repo.common)}/`.startsWith(`${folder}/`);

async function look(o: Owner) {
  await adopt(o);
  const had = await rowsOf(o.id);
  const { repos, edits, calls, known } = await lookAt(o);
  const rows = new Map(had.map((r) => [`${r.repo}\0${r.branch ?? ""}`, r]));
  const row = async (repo: Repo, branch: string | null, base = "") => {
    const key = `${repo.common}\0${branch ?? ""}`;
    if (!rows.has(key)) rows.set(key, await add(o.id, { repo: repo.common, name: repo.name, branch, base, by: "rein" }));
    return rows.get(key)!;
  };

  const pulls = new Map<string, github.Pull>();
  const threads = [...new Set(o.chats.flatMap((c) => c.threads ?? []).filter((t) => t.startsWith("github:")))];
  const asked = await Promise.all(threads.map((thread) => {
    const stored = had.find((r) => r.pr && github.linkOf(thread) === r.pr.url.toLowerCase())?.pr, asking = github.pullOf(thread).catch(() => null);
    return stored ? Promise.race([asking, sleep(20).then(() => stored)]) : asking;
  }));
  for (const pr of asked) {
    if (!pr) continue;
    for (const repo of repos.values()) {
      if ((await branches.remoteOf(cwdOf(repo.common))) !== pr.repo) continue;
      pulls.set((await row(repo, pr.branch, pr.base)).id, pr);
      break;
    }
  }

  for (const [top, files] of edits) {
    const repo = known.get(top);
    if (!files.length || !repo?.linked) continue;
    const branch = await branches.branchAt(top);
    if (branch && !(await trunkNames(repo.common)).has(branch)) await row(repo, branch);
  }

  const went = new Map<string, string | undefined>();
  for (const dir of new Set(calls.flatMap((c) => c.dirs))) went.set(dir, (await repoAt(dir, known))?.common);
  const homes = await Promise.all(o.folders.map((f) => repoAt(f, known)));
  const straight: { repo: Repo; direct: Row | undefined; counts: boolean; commits: string[] }[] = [];
  for (const repo of repos.values()) {
    const cwd = cwdOf(repo.common), made = await branches.madeIn(repo, calls, (call) => call.dirs.some((d) => went.get(d) === repo.common));
    const landed = await branches.onTrunk(cwd, made.map((c) => c.sha));
    const held = new Set<string>();
    const hold = async (r: Row) => {
      const tip = r.branch && (await branches.tipOf(cwd, r.branch));
      if (tip) for (const c of made) if (!held.has(c.sha) && (await branches.isAncestor(cwd, c.sha, tip))) held.add(c.sha);
    };
    for (const r of rows.values()) if (r.repo === repo.common) await hold(r);
    for (const c of made.filter((c) => !landed.has(c.sha)).reverse()) {
      const branch = held.has(c.sha) ? null : await branches.holding(cwd, c.sha);
      if (branch) await hold(await row(repo, branch));
    }

    const mine = [...rows.values()].filter((r) => r.repo === repo.common);
    await follow(cwd, mine.filter((r) => r.branch && !r.removed), pulls);

    const direct = rows.get(`${repo.common}\0`);
    if (direct?.removed) continue;
    const theirs = new Set<string>();
    for (const r of await rowsOf(o.id)) {
      const span = r.repo === repo.common && r.branch ? spanIn(r) : null;
      if (span) for (const c of await branches.madeBy(cwd, await branches.ownOf(cwd, span))) theirs.add(branches.sameAs(c));
    }
    const kept = await branches.madeBy(cwd, direct?.commits ?? []);
    const commits = [...new Map([...kept, ...made.filter((c) => landed.has(c.sha))].map((c) => [branches.sameAs(c), c])).values()]
      .filter((c) => !theirs.has(branches.sameAs(c))).sort((a, b) => a.made - b.made || a.at - b.at).map((c) => c.sha);
    const counts = homes.some((h) => h?.common === repo.common) || [...o.folders, ...settings.roots()].some((f) => under(f, repo));
    straight.push({ repo, direct, counts, commits });
  }

  const inside = (await rowsOf(o.id)).some((r) => r.branch && r.tip && !r.removed) || straight.some((s) => s.counts && s.commits.length);
  for (const { repo, direct, counts, commits } of straight) {
    if (!direct && !counts && inside) continue;
    const cwd = cwdOf(repo.common);
    if (!direct && !commits.length && !(await loose(cwd, edits.get(cwd) ?? [], rows)).length) continue;
    const base = (await branches.branchAt(cwd)) ?? "main", at = direct ?? (await row(repo, null, base));
    await keep(at, { ...at, base, commits });
  }
  for (const r of rows.values()) if (!repos.has(r.repo) && r.branch && !r.removed && existsSync(r.repo)) await follow(cwdOf(r.repo), [r], pulls);
}

const trunkNames = async (repo: string) => new Set((await branches.trunksOf(cwdOf(repo))).map((t) => t.name));

async function follow(cwd: string, rows: Row[], pulls: Map<string, github.Pull>) {
  const order = rows.length < 2 ? rows : (await Promise.all(rows.map(async (r) => {
    const span = await branches.spanOf(cwd, r.branch!);
    return { r, n: span ? (await branches.ownOf(cwd, span)).length : 0 };
  }))).sort((a, b) => a.n - b.n).map(({ r }) => r);
  for (const [n, r] of order.entries()) {
    const pr = pulls.get(r.id) ?? r.pr ?? undefined;
    const now = await branches.follow(cwd, r.branch!, { span: spanIn(r), landed: r.landed != null },
      { pr: pr && { base: pr.base, head: pr.head, merge: pr.merge, merged: pr.state === "merged" }, others: order.slice(0, n).map((o) => o.branch!) });
    await keep(r, { ...r, ...(now.span ?? {}), pr: pr ?? null, landed: now.landed ? r.landed ?? Date.now() / 1000 : null });
  }
}

async function loose(top: string, edited: string[], rows: Map<string, Row> | Row[]): Promise<Dirty[]> {
  const repo = existsSync(top) && statSync(top).isDirectory() ? await branches.repoOf(top) : null;
  if (!repo) return [];
  const branch = await branches.branchAt(top);
  if (branch && [...rows.values()].some((r) => r.repo === repo.common && r.branch === branch && !r.removed)) return [];
  return branches.dirtyIn({ ...repo, linked: false }, edited);
}

const tails = new Map<string, Promise<void>>();

function scan(o: Owner): Promise<void> {
  const tail = (tails.get(o.id) ?? Promise.resolve()).catch(() => {}).then(() => branches.atOnce(() => look(o)));
  tails.set(o.id, tail);
  void tail.catch(() => {}).then(() => { if (tails.get(o.id) === tail) tails.delete(o.id); });
  return tail;
}

type Held = { row: Row; cwd: string; commits: string[]; dirty: Dirty[]; from: string; to: string };

async function dirtyOf(o: Owner, r: Row, rows: Row[]): Promise<Dirty[]> {
  const cwd = cwdOf(r.repo), facts = await Promise.all(o.sessions.map(touchedBy)), edited = (top: string) => facts.flatMap((f) => f.edited).filter((f) => f.startsWith(`${top}/`)).map((f) => relative(top, f));
  if (!r.branch) return loose(cwd, edited(cwd), rows);
  const top = (await branches.worktreesOf(cwd)).get(r.branch), repo = top && (await branches.repoOf(top));
  return repo ? branches.dirtyIn(repo, repo.linked ? [] : edited(top)) : [];
}

async function hold(o: Owner, r: Row, rows: Row[]): Promise<Held | null> {
  const cwd = cwdOf(r.repo), dirty = await dirtyOf(o, r, rows);
  if (!r.branch) {
    const commits = r.commits ?? [], trees = commits.length || dirty.length ? await branches.treesOf(cwd, commits, dirty) : null;
    return trees && { row: r, cwd, commits, dirty, ...trees };
  }
  const span = spanIn(r);
  if (!span) return null;
  const commits = await branches.ownOf(cwd, span);
  if (!commits.length && !dirty.length) return null;
  const to = await branches.treeWith(dirty[0]?.top ?? cwd, span.tip, dirty);
  return to ? { row: r, cwd, commits, dirty, from: await branches.startOf(cwd, span), to } : null;
}

async function changeOf(h: Held): Promise<Change> {
  const commits = await branches.commitsOf(h.cwd, h.commits);
  if (h.dirty.length) {
    const left = await branches.treesOf(h.cwd, [], h.dirty), { added, deleted } = sum(left ? await between(h.cwd, left.from, left.to) : []);
    commits.push({ sha: UNCOMMITTED, title: "Uncommitted", body: "", at: Date.now() / 1000, added, deleted });
  }
  const { id, name, branch, base, pr, landed } = h.row;
  const files = await between(h.cwd, h.from, h.to), weighed = await reviews.weigh(h.cwd, await reviews.ticksOf(id), files);
  return { id, name, branch, base, landed: landed != null, pr: pr && { number: pr.number, url: pr.url, state: pr.state }, commits,
    ...sum(files), reviewed: weighed.reviewed, files: await comments.sit(h.cwd, await comments.threadsOn(id), weighed.files, true) };
}

export async function read(o: Owner): Promise<Change[]> {
  await scan(o);
  const rows = listed(await rowsOf(o.id));
  const all = await Promise.all(rows.map(async (r) => {
    const held = existsSync(r.repo) ? await hold(o, r, rows) : null;
    return held && changeOf(held);
  }));
  return all.filter((c): c is Change => Boolean(c && (c.files.length || c.commits.length)));
}

export async function any(o: Owner): Promise<boolean> {
  await scan(o);
  const rows = listed(await rowsOf(o.id));
  return branches.atOnce(async () => {
    for (const r of rows) if (existsSync(r.repo) && await hold(o, r, rows)) return true;
    return false;
  });
}

export async function range(o: Owner, id: string, from: string, to: string): Promise<Shown> {
  const { row, rows } = await rowIn(o, id), held = await hold(o, row, rows);
  const all = held ? [...held.commits, ...(held.dirty.length ? [UNCOMMITTED] : [])] : [], a = all.indexOf(from), b = all.indexOf(to);
  if (!held || a < 0 || b < a) throw new HttpError(404, "The change holds no such commits.");
  const picked = all.slice(a, b + 1), trees = await branches.treesOf(held.cwd, picked.filter((c) => c !== UNCOMMITTED), picked.includes(UNCOMMITTED) ? held.dirty : []);
  if (!trees) throw new HttpError(404, "Those commits could not be read.");
  return sum(await comments.sit(held.cwd, await comments.threadsOn(id), await between(held.cwd, trees.from, trees.to), false));
}

export async function tick(session: string, id: string, t: reviews.Tick, on: boolean) {
  const { row } = await rowIn(await ofSession(session), id);
  await reviews.tick(row.id, t, on);
}

export async function file(o: Owner, id: string, blob: string): Promise<{ lines: string[] }> {
  const { row } = await rowIn(o, id), lines = /^[0-9a-f]{40,64}$/.test(blob) ? await linesOf(cwdOf(row.repo), blob) : null;
  if (!lines) throw new HttpError(404, "That file could not be read.");
  return { lines };
}

const brief = (c: Change) => ({ id: c.id, repo: c.name, branch: c.branch, base: c.base, pr: c.pr?.url ?? null, landed: c.landed,
  commits: c.commits.map((m) => `${m.sha.slice(0, 8)} ${m.title}`), files: c.files.map((f) => `${f.path} +${f.added} -${f.deleted}`) });

export const briefs = async (o: Owner) => (await read(o)).map(brief);

export async function put(o: Owner, folder: string, named?: string) {
  const repo = existsSync(folder) ? await branches.repoOf(folder) : null;
  if (!repo) throw new HttpError(422, `${folder} is in no git repository.`);
  const branch = named || (await branches.branchAt(repo.top)), cwd = cwdOf(repo.common);
  if (!branch) throw new HttpError(422, `${folder} is on no branch: name one as branch.`);
  const straight = (await trunkNames(repo.common)).has(branch);
  if (!straight && !(await branches.tipOf(cwd, branch))) throw new HttpError(422, `${repo.name} has no branch ${branch}.`);
  const r = await add(o.id, { repo: repo.common, name: repo.name, branch: straight ? null : branch, base: straight ? branch : "", by: "agent" });
  if (r.removed || r.by !== "agent") await db.write((tx) => tx.query("update changes set removed = null, by = 'agent' where id = $1", [r.id]));
  return briefs(o);
}

export async function take(o: Owner, id: string) {
  const { row } = await rowIn(o, id);
  await db.write((tx) => tx.query("update changes set removed = $2 where id = $1", [row.id, Date.now() / 1000]));
  return briefs(o);
}

export function start() {
  turns.onChange((_sessions, ended) => {
    for (const session of ended) void ofSession(session).then(scan).catch((error) => console.error(`rein: finding the changes of ${session}: ${error.message}`));
  });
}
