// A GitHub pull request whose link a chat holds, the thread github:<owner>:<repo>:<number> (threads.ts, idOf).
//
// The login is gh's, the user's own.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import type { Opening } from "./touched.ts";

const LONG = 3000; // characters of one message, as jira.ts's
const ID = /^github:([\w.-]+):([\w.-]+):(\d+)$/;
const LINK = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#]\S*)?$/;
const REF = /^([\w.-]+)\/([\w.-]+)#(\d+)$/; // qikify/genai-api#886, as GitHub writes one in text

const clip = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s);
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

async function ghIn(cwd: string | undefined, ...args: string[]): Promise<any> {
  const { stdout } = await promisify(execFile)("gh", args, { cwd, timeout: 60_000, maxBuffer: 32 << 20 });
  return JSON.parse(stdout);
}

const gh = (...args: string[]) => ghIn(undefined, ...args);

// ---- A pull request as a thread

const idFor = (owner: string, repo: string, number: number | string) => `github:${owner.toLowerCase()}:${repo.toLowerCase()}:${number}`;

// desk's id for a pull request given by its link, as owner/repo#N, or by the id itself; null for anything else.
export function idOf(text: string): string | null {
  const m = LINK.exec(text) ?? REF.exec(text) ?? ID.exec(text);
  return m ? idFor(m[1], m[2], m[3]) : null;
}

function partsOf(id: string) {
  const [, owner, repo, number] = ID.exec(id) ?? [];
  return { repo: `${owner}/${repo}`, number: Number(number) };
}

// The pull request as people write it, qikify/genai-api#886.
export const nameOf = (id: string) => `${partsOf(id).repo}#${partsOf(id).number}`;

export const linkOf = (id: string) => `https://github.com/${partsOf(id).repo}/pull/${partsOf(id).number}`;

// Whether the pull request exists and gh's login can read it, for attaching it to a chat (threads.ts, idOf).
export async function exists(id: string): Promise<boolean> {
  const { repo, number } = partsOf(id);
  try {
    await gh("api", `repos/${repo}/pulls/${number}`);
    return true;
  } catch (e) {
    if (/HTTP 404/.test((e as Error).message)) return false;
    throw e;
  }
}

export async function openedBy(call: Opening): Promise<string[]> {
  if (!existsSync(call.dir)) return [];
  try {
    if (call.stack) {
      const stack = await ghIn(call.dir, "stack", "view", "--json");
      return (stack.branches ?? []).flatMap((b: Record<string, any>) => (b.pr?.state === "OPEN" && typeof b.pr.url === "string" ? [b.pr.url] : []));
    }
    const pr = await ghIn(call.dir, "pr", "view", ...(call.head ? [call.head] : []), ...(call.repo ? ["-R", call.repo] : []), "--json", "url,state,createdAt");
    return pr.state === "OPEN" && seconds(pr.createdAt) >= call.from - 60 ? [pr.url] : [];
  } catch {
    return [];
  }
}

export interface Summary { title: string; state: "open" | "draft" | "merged" | "closed"; status: string }

const STATUS = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" } as const;

export async function summaryOf(id: string): Promise<Summary> {
  const { repo, number } = partsOf(id);
  const pr = await gh("pr", "view", String(number), "-R", repo, "--json", "title,state,isDraft");
  const state = pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open";
  return { title: String(pr.title ?? ""), state, status: STATUS[state] };
}

export interface Pull { repo: string; number: number; url: string; state: Summary["state"]; branch: string; base: string; head: string; merge: string | null }

const FRESH = 60_000;
const pulls = new Map<string, { at: number; got: Promise<Pull> }>();

export function pullOf(id: string): Promise<Pull> {
  const kept = pulls.get(id);
  if (kept && Date.now() - kept.at < FRESH) return kept.got;
  const { repo, number } = partsOf(id);
  const got = gh("pr", "view", String(number), "-R", repo, "--json", "url,state,isDraft,baseRefName,headRefName,headRefOid,mergeCommit").then((pr): Pull => ({
    repo: repo.toLowerCase(), number, url: pr.url, state: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open",
    branch: pr.headRefName, base: pr.baseRefName, head: pr.headRefOid, merge: pr.mergeCommit?.oid ?? null }));
  pulls.set(id, { at: Date.now(), got });
  got.catch(() => { if (pulls.get(id)?.got === got) pulls.delete(id); });
  if (!kept) return got;
  got.catch(() => {});
  return kept.got;
}

const REVIEWED: Record<string, string> = { APPROVED: "approved it", CHANGES_REQUESTED: "asked for changes", COMMENTED: "reviewed it", DISMISSED: "reviewed it, a review dismissed since" };

// Its checks in a line: how many passed, and the name of each that failed or still runs.
function checksOf(rollup: Record<string, any>[]): string {
  const name = (c: Record<string, any>) => c.name ?? c.context ?? "a check";
  const outcome = (c: Record<string, any>) => c.conclusion || c.state || c.status || "";
  const failed = rollup.filter((c) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"].includes(outcome(c)));
  const running = rollup.filter((c) => ["IN_PROGRESS", "QUEUED", "PENDING", "EXPECTED", "WAITING"].includes(outcome(c)));
  const passed = rollup.filter((c) => outcome(c) === "SUCCESS");
  return [passed.length && `${passed.length} passed`, failed.length && `failed: ${failed.map(name).join(", ")}`,
    running.length && `running: ${running.map(name).join(", ")}`].filter(Boolean).join("; ") || "none";
}

// The pull request as it stands, for a chat on it (threads.ts, whole): its title, state, review decision, checks and
// description as the first message, from its author, then each review and comment, oldest first.
export async function thread(id: string): Promise<{ who: string; at: number; text: string }[]> {
  const { repo, number } = partsOf(id);
  const pr = await gh("pr", "view", String(number), "-R", repo, "--json",
    "title,state,body,author,createdAt,reviewDecision,statusCheckRollup,reviews,comments,baseRefName,headRefName");
  const head = `${repo}#${number} ${pr.title} (${pr.state.toLowerCase()}${pr.reviewDecision ? `, ${pr.reviewDecision.toLowerCase().replaceAll("_", " ")}` : ""})`;
  const said = [
    ...(pr.reviews as Record<string, any>[]).map((r) => ({ who: r.author?.login ?? "someone", at: seconds(r.submittedAt),
      text: clip(`${REVIEWED[r.state] ?? r.state.toLowerCase()}${r.body?.trim() ? `\n${r.body.trim()}` : ""}`) })),
    ...(pr.comments as Record<string, any>[]).map((c) => ({ who: c.author?.login ?? "someone", at: seconds(c.createdAt), text: clip(String(c.body ?? "").trim()) })),
  ].sort((a, b) => a.at - b.at);
  return [{ who: pr.author?.login ?? "someone", at: seconds(pr.createdAt),
    text: `${head}\n${pr.headRefName} into ${pr.baseRefName}; checks: ${checksOf(pr.statusCheckRollup ?? [])}\n${clip(String(pr.body ?? "").trim() || "(no description)")}` }, ...said];
}
