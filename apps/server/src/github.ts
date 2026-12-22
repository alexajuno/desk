// A GitHub pull request a chat follows, as a thread, github:<owner>:<repo>:<number>, attached as a Jira ticket is
// (threads.ts, idOf). desk runs on localhost, where GitHub cannot post, so its events come two ways: from a stream of
// the repositories' webhooks that desk holds open when github.events.url is set (githubstream.ts), each event its
// payload (takeHook), and from GitHub's notification mail, which mailhook (~/projects/mailhook) reads as it lands and
// posts to desk as JSON lines (app.ts, /api/mailhook), from its subscriber in its subscribers.toml (take). The mail
// covers the repositories the stream does not, and all of them once the stream has been down past its replay. Only the
// stream brings the user's own actions, since GitHub mails no one theirs; their own pushes and openings wake nothing.
// It also carries what genai-delivery did with the pull requests: one notice for each
// chat that follows any of them.
//
// A mail's event is a doorbell: it carries GitHub's ids, not the text. Only the events on a pull request a chat follows
// are kept, what they name is read from GitHub's API where the event does not hold it, and each is written as a notice
// for that chat, which wakes it (wakes.ts). Every other event is dropped, so a pull request no chat follows never
// reaches the Inbox. A notice's id holds the mail's or the webhook delivery's, so one delivered twice is written once.
//
// The login is gh's, the user's own. A test desk, which connects to nothing (config.ts, CONNECT), writes the line the
// event alone gives, and drops a mailed CI run, whose pull request only GitHub knows.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { CONNECT } from "./config.ts";
import * as notices from "./notices.ts";
import type { Opening } from "./touched.ts";

const LONG = 3000; // characters of one message a chat gets, as jira.ts's
const ID = /^github:([\w.-]+):([\w.-]+):(\d+)$/;
const LINK = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#]\S*)?$/;
const REF = /^([\w.-]+)\/([\w.-]+)#(\d+)$/; // qikify/genai-api#886, as GitHub writes one in text

// One of mailhook's events, as its parsers/github.py makes it.
export interface Event {
  source: string;
  mail: string; // the Gmail message it came in
  at: string; // when Gmail received it
  repo: string; // owner/name
  sender: string;
  subject: string;
  kind: "pull" | "check_suite";
  action?: "opened" | "review" | "comment" | "event" | "push";
  number?: number;
  url?: string;
  review_id?: number;
  verdict?: string;
  comment_id?: number;
  event_id?: number;
  before?: string;
  after?: string;
  check_suite?: string; // its GraphQL node id
  conclusion?: string;
  workflow?: string;
  sha?: string;
}

export interface Hook {
  event: string;
  delivery: string;
  payload: Record<string, any>;
}

type Read = Pick<Event, "kind" | "repo" | "action" | "number" | "review_id" | "verdict" | "comment_id" | "event_id" | "before" | "after" | "workflow" | "conclusion" | "sha">;

const clip = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s);
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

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

// ---- An event

// What an issue event did, by its name in GitHub's API; any other reads as its name.
const DID: Record<string, (x: Record<string, any>) => string> = {
  merged: () => "merged it",
  closed: () => "closed it",
  reopened: () => "reopened it",
  ready_for_review: () => "marked it ready for review",
  convert_to_draft: () => "made it a draft",
  review_requested: (x) => `asked ${x.requested_reviewer?.login ?? x.requested_team?.name ?? "someone"} for a review`,
  review_request_removed: (x) => `no longer asks ${x.requested_reviewer?.login ?? x.requested_team?.name ?? "someone"} for a review`,
  review_dismissed: () => "dismissed a review",
  head_ref_force_pushed: () => "force-pushed its branch",
  auto_merge_enabled: (x) => `turned on auto-merge${x.pull_request?.auto_merge?.merge_method ? ` (${x.pull_request.auto_merge.merge_method})` : ""}`,
  auto_merge_disabled: (x) => `turned off auto-merge${x.reason ? `: ${x.reason}` : ""}`,
};

// The line the event gives with nothing read, for a test desk and for when GitHub cannot be read.
function plainOf(e: Read): string {
  if (e.kind === "check_suite") return `the ${e.workflow} workflow ${e.conclusion} on ${e.sha}`;
  if (e.action === "review") return e.verdict === "approved" ? "approved it" : "reviewed it";
  return { opened: "opened it", comment: "commented", event: "acted on it", push: "pushed to it" }[e.action ?? "event"] ?? "acted on it";
}

// What the event says, read from GitHub by the ids it carries, with a link to it there.
async function readOf(e: Read): Promise<{ text: string; link?: string }> {
  const at = `repos/${e.repo}`;
  if (e.action === "opened") {
    const pr = await gh("api", `${at}/pulls/${e.number}`);
    return { text: `opened it: ${pr.title}\n${String(pr.body ?? "").trim()}`, link: pr.html_url };
  }
  if (e.action === "review") {
    const review = await gh("api", `${at}/pulls/${e.number}/reviews/${e.review_id}`);
    const comments = (await gh("api", `${at}/pulls/${e.number}/reviews/${e.review_id}/comments`)) as Record<string, any>[];
    const body = String(review.body ?? "").trim();
    return { text: [REVIEWED[review.state] ?? review.state.toLowerCase(), body, ...comments.map((c) => `${c.path}:\n${String(c.body).trim()}`)].filter(Boolean).join("\n\n"),
      link: review.html_url };
  }
  if (e.action === "comment") {
    const comment = await gh("api", `${at}/issues/comments/${e.comment_id}`);
    return { text: `commented\n${String(comment.body ?? "").trim()}`, link: comment.html_url };
  }
  if (e.action === "event") {
    const x = await gh("api", `${at}/issues/events/${e.event_id}`);
    return { text: DID[x.event]?.(x) ?? String(x.event).replaceAll("_", " ") };
  }
  if (e.action === "push") {
    const range = await gh("api", `${at}/compare/${e.before}...${e.after}`);
    const commits = (range.commits as Record<string, any>[]).map((c) => `- ${String(c.commit.message).split("\n")[0]}`);
    return { text: [`pushed ${many(range.total_commits, "commit")}`, ...commits].join("\n"), link: range.html_url };
  }
  return { text: plainOf(e) };
}

// The open pull requests a CI run was for, and the run's page: its mail names the check suite and a commit only.
async function suiteOf(e: Event): Promise<{ numbers: number[]; link: string }> {
  const r = await gh("api", "graphql", "-f", "query=query($id: ID!) { node(id: $id) { ... on CheckSuite { matchingPullRequests(first: 10, states: OPEN) { nodes { number } } workflowRun { url } } } }",
    "-f", `id=${e.check_suite}`);
  const suite = r.data?.node ?? {};
  return { numbers: (suite.matchingPullRequests?.nodes ?? []).map((n: { number: number }) => n.number), link: suite.workflowRun?.url ?? "" };
}

// mailhook's events written as notices, each on the pull request it is about when a chat follows that one (followed,
// thread ids). Returns how many notices were written, and how many events no followed pull request took.
export async function take(events: Event[], followed: Set<string>, streamed: (repo: string) => boolean): Promise<{ written: number; dropped: number }> {
  let written = 0, dropped = 0;
  for (const e of events) {
    if (e.source !== "github" || !e.repo?.includes("/") || streamed(e.repo)) {
      dropped++;
      continue;
    }
    const [owner, repo] = e.repo.split("/");
    const watched = [...followed].some((t) => t.startsWith(idFor(owner, repo, "")));
    let ids: string[] = [], link = e.url ?? "";
    if (watched && e.kind === "pull" && e.number) ids = [idFor(owner, repo, e.number)];
    else if (watched && e.kind === "check_suite" && CONNECT) {
      try {
        const suite = await suiteOf(e);
        [ids, link] = [suite.numbers.map((n) => idFor(owner, repo, n)), suite.link];
      } catch (error) {
        console.error(`github: reading a check suite of ${e.repo}, ${(error as Error).message.split("\n")[0]}`);
      }
    }
    ids = ids.filter((id) => followed.has(id));
    if (!ids.length) {
      dropped++;
      continue;
    }
    let text = plainOf(e);
    if (CONNECT && e.kind === "pull") {
      try {
        const read = await readOf(e);
        [text, link] = [read.text, read.link ?? link];
      } catch (error) {
        console.error(`github: reading a ${e.action} on ${e.repo}#${e.number}, ${(error as Error).message.split("\n")[0]}`);
        text += "\n(desk could not read it from GitHub: read the pull request whole)";
      }
    }
    const who = e.kind === "check_suite" ? "GitHub Actions" : e.sender;
    for (const id of ids) {
      if (await notices.add({ id: `${id}:${e.mail}`, source: "github", thread: id, place: nameOf(id), who, text: clip(text), link, at: seconds(e.at) })) written++;
    }
  }
  return { written, dropped };
}

const ACTED: Record<string, string> = {
  reopened: "reopened",
  ready_for_review: "ready_for_review",
  converted_to_draft: "convert_to_draft",
  review_requested: "review_requested",
  review_request_removed: "review_request_removed",
  auto_merge_enabled: "auto_merge_enabled",
  auto_merge_disabled: "auto_merge_disabled",
};

const FAILED: Record<string, string> = { failure: "failed", timed_out: "timed out", startup_failure: "failed to start", action_required: "needs action" };

interface Told {
  numbers: number[];
  who: string;
  at: string | undefined;
  link: string;
  text: string;
  read?: Read;
  unlessMine?: boolean;
}

function toldOf({ event, payload: p }: Hook): Told | null {
  const repo = String(p.repository?.full_name ?? "");
  const who = String(p.sender?.login ?? "someone");
  if (event === "workflow_run") {
    const run = p.workflow_run ?? {}, conclusion = FAILED[run.conclusion];
    if (p.action !== "completed" || !conclusion) return null;
    return { numbers: (run.pull_requests ?? []).map((x: { number: number }) => x.number), who: "GitHub Actions", at: run.updated_at, link: run.html_url ?? "",
      text: plainOf({ kind: "check_suite", repo, workflow: run.name, conclusion, sha: String(run.head_sha ?? "").slice(0, 7) }) };
  }
  if (event === "issue_comment") {
    if (p.action !== "created" || !p.issue?.pull_request) return null;
    return { numbers: [p.issue.number], who, at: p.comment?.created_at, link: p.comment?.html_url ?? "", text: `commented\n${String(p.comment?.body ?? "").trim()}` };
  }
  const pr = p.pull_request;
  if (!pr) return null;
  const on = { numbers: [pr.number], who, at: pr.updated_at, link: pr.html_url ?? "" };
  if (event === "pull_request_review") {
    const review = p.review ?? {}, link = review.html_url ?? on.link;
    if (p.action === "dismissed") return { ...on, link, text: DID.review_dismissed(p) };
    if (p.action !== "submitted") return null;
    const state = String(review.state).toUpperCase();
    return { ...on, at: review.submitted_at, link, text: [REVIEWED[state] ?? state.toLowerCase(), String(review.body ?? "").trim()].filter(Boolean).join("\n\n"),
      read: { kind: "pull", action: "review", repo, number: pr.number, review_id: review.id } };
  }
  if (event !== "pull_request") return null;
  if (p.action === "opened") return { ...on, at: pr.created_at, unlessMine: true, text: `opened it: ${pr.title}\n${String(pr.body ?? "").trim()}` };
  if (p.action === "synchronize") {
    const read: Read = { kind: "pull", action: "push", repo, number: pr.number, before: p.before, after: p.after };
    return { ...on, unlessMine: true, text: plainOf(read), read };
  }
  if (p.action === "closed") return { ...on, at: pr.closed_at, text: DID[pr.merged ? "merged" : "closed"](p) };
  const did = ACTED[p.action];
  return did ? { ...on, text: DID[did](p) } : null;
}

let login: Promise<string> | null = null;
const me = () =>
  (login ??= gh("api", "user").then(
    (user) => String(user.login).toLowerCase(),
    (error: Error) => {
      login = null;
      console.error(`github: reading gh’s login, ${error.message.split("\n")[0]}`);
      return "";
    },
  ));

interface Preview {
  key: string;
  state: "ready" | "failed" | "older" | "stuck" | "waiting";
  pulls: string[];
  why: string;
  url: string;
  log: string;
  at: string;
}

const PREVIEW: Partial<Record<Preview["state"], (p: Preview) => string>> = {
  ready: (p) => `the ${p.key} preview is ready: ${p.url}`,
  failed: (p) => `the ${p.key} preview could not start: ${p.why || "its build failed"}`,
  older: (p) => `the ${p.key} preview could not add the newest changes and still serves the version before them: ${p.why || "its build failed"}`,
  stuck: (p) => `the ${p.key} preview has been building for over 20 minutes`,
};

interface Merge {
  key: string;
  state: "held";
  pulls: string[];
  why: string;
  url: string;
  at: string;
}

const MERGE: Partial<Record<Merge["state"], (m: Merge) => string>> = {
  held: (m) => `${m.key} passed QA, and its pull requests are not merged into dev yet: ${m.why}`,
};

async function tellPulls(delivery: string, p: { pulls: string[]; at: string }, text: string | undefined, link: string, follower: (thread: string) => string | null, ticket = ""): Promise<number> {
  if (!text) return 0;
  const told = new Set<string>();
  let written = 0;
  for (const thread of p.pulls.flatMap((pull) => idOf(pull) ?? [])) {
    const chat = follower(thread);
    if (!chat || told.has(chat)) continue;
    told.add(chat);
    if (await notices.add({ id: `${thread}:${delivery}`, source: "github", thread, place: nameOf(thread), who: "genai-delivery", text: clip(text), link, at: seconds(p.at) })) written++;
  }
  const thread = `jira:${ticket}`;
  if (ticket && !told.size && follower(thread) &&
    await notices.add({ id: `${thread}:${delivery}`, source: "jira", thread, place: ticket, who: "genai-delivery", text: clip(text), link, at: seconds(p.at) })) written++;
  return written;
}

export async function takeHook(hook: Hook, followed: Set<string>, follower: (thread: string) => string | null): Promise<number> {
  if (hook.event === "preview") {
    const p = hook.payload as Preview;
    return tellPulls(hook.delivery, p, PREVIEW[p.state]?.(p), p.state === "ready" ? p.url : p.log, follower);
  }
  if (hook.event === "merge") {
    const m = hook.payload as Merge;
    return tellPulls(hook.delivery, m, MERGE[m.state]?.(m), m.url, follower, m.key);
  }
  const told = toldOf(hook);
  const [owner, repo] = String(hook.payload.repository?.full_name ?? "").split("/");
  if (!told || !repo) return 0;
  const ids = told.numbers.map((n) => idFor(owner, repo, n)).filter((id) => followed.has(id));
  if (!ids.length || (told.unlessMine && told.who.toLowerCase() === (await me()))) return 0;
  let { text, link } = told;
  if (CONNECT && told.read) {
    try {
      const read = await readOf(told.read);
      [text, link] = [read.text, read.link ?? link];
    } catch (error) {
      console.error(`github: reading a ${told.read.action} on ${owner}/${repo}#${told.read.number}, ${(error as Error).message.split("\n")[0]}`);
      text += "\n(desk could not read it from GitHub: read the pull request whole)";
    }
  }
  const at = told.at ? seconds(told.at) : Math.floor(Date.now() / 1000);
  let written = 0;
  for (const id of ids) {
    if (await notices.add({ id: `${id}:${hook.delivery}`, source: "github", thread: id, place: nameOf(id), who: told.who, text: clip(text.trim()), link, at })) written++;
  }
  return written;
}
