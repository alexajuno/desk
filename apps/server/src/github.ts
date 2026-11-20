// A GitHub pull request a chat follows, as a thread, github:<owner>:<repo>:<number>, attached as a Jira ticket is
// (threads.ts, idOf). A repository's webhooks are its admins' alone, and desk runs on localhost, but GitHub mails the
// user about the pull requests they take part in: mailhook (~/projects/mailhook) reads that mail as it lands and posts
// its events to desk as JSON lines (app.ts, /api/mailhook), from its subscriber in its subscribers.toml.
//
// An event is a doorbell: it carries GitHub's ids, not the text. take() keeps the events on a pull request a chat
// follows, reads from GitHub's API what each names, and writes it as a notice for that chat, which wakes it (wakes.ts).
// Every other event is dropped, so a pull request no chat follows never reaches the Inbox. A notice's id holds the mail's,
// so mailhook's delivery, which is at least once, writes each once.
//
// The login is gh's, the user's own. A test desk, which connects to nothing (config.ts, CONNECT), writes the line the
// event alone gives, and drops a CI run, whose pull request only GitHub knows.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CONNECT } from "./config.ts";
import * as notices from "./notices.ts";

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

const clip = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s);
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

async function gh(...args: string[]): Promise<any> {
  const { stdout } = await promisify(execFile)("gh", args, { timeout: 60_000, maxBuffer: 32 << 20 });
  return JSON.parse(stdout);
}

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
};

// The line the event gives with nothing read, for a test desk and for when GitHub cannot be read.
function plainOf(e: Event): string {
  if (e.kind === "check_suite") return `the ${e.workflow} workflow ${e.conclusion} on ${e.sha}`;
  if (e.action === "review") return e.verdict === "approved" ? "approved it" : "reviewed it";
  return { opened: "opened it", comment: "commented", event: "acted on it", push: "pushed to it" }[e.action ?? "event"] ?? "acted on it";
}

// What the event says, read from GitHub by the ids it carries, with a link to it there.
async function readOf(e: Event): Promise<{ text: string; link?: string }> {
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
export async function take(events: Event[], followed: Set<string>): Promise<{ written: number; dropped: number }> {
  let written = 0, dropped = 0;
  for (const e of events) {
    if (e.source !== "github" || !e.repo?.includes("/")) {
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
