// The one Claude Code session bound to an issue, from its plan to its landing (ported from desk/agents.py, which said
// how each step works and what was checked on Claude Code 2.1.285 and 2.1.300).
//
//   Start      a session in the session host (host.ts), in the issue's folder, on the issue's text.
//   "go"       said in its panel, or by a call to /start once it has a chat.
//   Report     its last report hands the work over, with the steps that land it.
//   Approve    desk runs those steps; one that fails goes to the session, as its output.
import { existsSync, readFileSync, renameSync, statSync, chmodSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as agy from "./agy.ts";
import { HOME, PORT } from "./config.ts";
import { idOf, type Issue } from "./issues.ts";
import * as hosted from "./hosted.ts";
import { urlOf } from "./links.ts";
import { run, which } from "./proc.ts";
import { fill, ON_ISSUE, STEPS_FAILED } from "./prompts.ts";
import * as settings from "./settings.ts";

export async function git(cwd: string, ...args: string[]): Promise<string | null> {
  try {
    const r = await run(["git", ...args], { cwd });
    return r.code === 0 ? r.stdout.trim() : null;
  } catch {
    return null; // no folder, or no git
  }
}

// Hyprland's start hook imports these into the user manager at login; desk.service starts at boot, before that, and
// the signature changes with each Hyprland start, so desk asks the manager each time it spawns something for the session.
const SESSION_VARS = ["HYPRLAND_INSTANCE_SIGNATURE", "WAYLAND_DISPLAY", "DISPLAY"];

export async function sessionEnv(env: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  if (!which("systemctl")) return { ...env };
  const out = (await run(["systemctl", "--user", "show-environment"], { timeout: 10 })).stdout;
  const nowVars: Record<string, string> = {};
  for (const line of out.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) nowVars[line.slice(0, at)] = line.slice(at + 1);
  }
  const merged = { ...env };
  for (const name of SESSION_VARS) if (name in nowVars) merged[name] = nowVars[name];
  return merged;
}

export const workdir = (i: Issue) => (i.folder ? (i.folder.startsWith("~") ? join(HOME, i.folder.slice(1)) : i.folder) : HOME);

export interface Row {
  id?: string;
  sessionId?: string;
  pid?: number;
  status?: string;
  state?: string;
  kind?: string;
  cwd?: string;
  name?: string;
  [key: string]: unknown;
}

let seen: [number, Map<string, Row>] = [0, new Map()];
let listed: Row[] = []; // what `claude agents` last answered

// Every session Claude Code knows, keyed by short id and by full session id. A page asks several times, so an answer
// under a second old is reused (`claude agents` takes about 0.15 s); fresh asks again, as right after starting one.
// When `claude agents` fails, its last answer stands: read as no session at all, every working one would land in the
// Inbox as your turn.
export async function live(fresh = false): Promise<Map<string, Row>> {
  if (!fresh && performance.now() / 1000 - seen[0] < 1) return seen[1];
  try {
    const r = await run(["claude", "agents", "--json", "--all"], { timeout: 15 });
    listed = JSON.parse(r.stdout || "[]");
  } catch {
    // keep the last answer
  }
  const rows = listed;
  const byKey = new Map<string, Row>();
  for (const row of rows) for (const key of [row.id, row.sessionId]) if (key) byKey.set(key, row);
  // The host's sessions list as interactive, the way Claude Code lists any process it was not started in the
  // background as: say whose they are.
  for (const h of await hosted.sessions(fresh)) {
    const listed = byKey.get(h.id);
    const row: Row = { ...listed, sessionId: h.id, kind: "host", cwd: listed?.cwd ?? h.cwd,
      pid: listed?.pid ?? -1, status: h.working ? "busy" : "idle" };
    delete row.id; // no short id: `claude stop` and `claude attach` are for the daemon's sessions
    byKey.set(h.id, row);
  }
  seen = [performance.now() / 1000, byKey];
  return byKey;
}

export const liveRow = async (session: string | null | undefined, fresh = false): Promise<Row> =>
  (session ? (await live(fresh)).get(session) : undefined) ?? {};

// The session's row as Claude Code last listed it, at once, for what a page only shows: an issue's "open in a terminal",
// a chat's folder. Waiting for a new listing held each issue page and each chat's first words up by 0.15 s (25 Oct), so a
// listing over a second old is asked for again behind, and the next look has it; only before the first one is it waited
// for.
let relisting: Promise<unknown> | null = null;
export async function shownRow(session: string | null | undefined): Promise<Row> {
  if (!seen[0]) return liveRow(session);
  if (performance.now() / 1000 - seen[0] >= 1) relisting ??= live().catch(() => {}).finally(() => { relisting = null; });
  return (session ? seen[1].get(session) : undefined) ?? {};
}

// Where the session stands, from its row in `claude agents --json`: working while a turn runs (status busy), idle while
// its process lives between turns, stopped with no process, whatever `state` says; none when it does not list.
export function status(row: Row): string {
  if (!row || !Object.keys(row).length) return "none";
  if (row.status === "busy") return "working";
  return row.pid ? "idle" : "stopped";
}

// Claude Code refused to start a session because nobody accepted its trust prompt in the folder. The host runs
// Claude Code headless, which asks no trust, so only a page's Trust folder press still meets it.
export class TrustError extends Error {}

const CLAUDE_JSON = join(HOME, ".claude.json");

// Mark the folder trusted in Claude Code's own state, as accepting its trust prompt does:
// projects[<path>].hasTrustDialogAccepted. Running sessions rewrite that file too, so it is read and replaced in one go,
// then read back to check it stuck.
export function trust(folder: string) {
  const path = resolve(folder.startsWith("~") ? join(HOME, folder.slice(1)) : folder);
  if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error(`${path} is not a folder.`);
  const state = JSON.parse(readFileSync(CLAUDE_JSON, "utf8"));
  state.projects ??= {};
  state.projects[path] ??= {};
  state.projects[path].hasTrustDialogAccepted = true;
  const temp = join(HOME, `.claude.json.desk-${process.pid}`);
  writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
  chmodSync(temp, statSync(CLAUDE_JSON).mode & 0o777);
  renameSync(temp, CLAUDE_JSON);
  if (!JSON.parse(readFileSync(CLAUDE_JSON, "utf8")).projects?.[path]?.hasTrustDialogAccepted)
    throw new Error("Claude Code rewrote its settings at the same moment and dropped the change. Press Trust folder again.");
}

// Start the issue's chat: a desk chat on it, in its folder, which works on the message at once (chats.ts, onIssue); its
// session id. Plan and Start started a session of their own until 29 Oct, which no chat held and only the issue pointed
// at.
async function newSession(i: Issue, message: string): Promise<string> {
  const chats = await import("./chats.ts");
  return (await chats.onIssue(i, message)).session;
}

// The issue as its chat's first message gives it.
export const issueText = (i: Issue) => fill(ON_ISSUE, { title: i.title, base: `http://127.0.0.1:${PORT}`, id: idOf(i), body: [i.body.trim(), i.links?.map((l) => `- ${urlOf(l) || l}`).join("\n")].filter(Boolean).join("\n\n") });

// Start: the issue's chat, on the issue; its session id.
export const start = (i: Issue) => newSession(i, issueText(i));
// The session of the issue's chat, which takes the issue's messages: an issue holds none of its own since 29 Oct.
async function chatOf(i: Issue): Promise<string> {
  const session = (await import("./chats.ts")).sessionOfIssue(i.slug);
  if (!session) throw new Error(`${i.title} has no chat to tell.`);
  return session;
}

// An issue that already has a chat starts again: its chat is told go, as the user would tell it.
export const go = async (i: Issue) => tell(await chatOf(i), "go");
// Approve ran the steps the chat gave, and one failed: the chat gets how each went.
export const landFailed = async (i: Issue, ran: string) => tell(await chatOf(i), fill(STEPS_FAILED, { ran }));
// Give the issue's chat one message, as the user would.
export const say = async (i: Issue, message: string) => tell(await chatOf(i), message);

// A chat idle a while compacts before your next message, so that your message and every reply after it re-read a short
// context rather than the whole conversation: "i still want auto compaction from desk. just that if the session is idle
// after a while. that's the simplified rule" (the user, 15 Nov); a session may also ask for its own (api.ts).
// After an hour away the prompt cache, which desk's sessions keep for an hour, has expired, and the whole context would be
// written to it again anyway. Until 30 Oct any message to a chat over 300k compacted it too, which put a
// compaction of about 76 s in front of a message just typed: "300k is kinda a hard cap without caring what's going on".
export const AWAY = 3600; // seconds since the chat's last turn ended
export const OVER = 100_000; // tokens a chat holds for compacting it to be worth it, coming back or when it asks

export interface Quiet {
  working: boolean;
  ended: number | null;
  tokens: number;
}

export function compactsFirst(content: hosted.Content, { working, ended, tokens }: Quiet, now = Date.now() / 1000): boolean {
  const text = typeof content === "string" ? content : content.map((b) => b.text ?? "").join("\n");
  return !working && ended !== null && now - ended > AWAY && tokens > OVER && !/^\/[\w:-]+(\s|$)/.test(text.trim());
}

export async function quiet(session: string): Promise<Quiet> {
  const [turns, models] = await Promise.all([import("./turns.ts"), import("./models.ts")]);
  return { working: turns.working(session), ended: turns.ended(session), tokens: models.context(session)?.tokens ?? 0 };
}

// Give a session its next message, as the user would in its panel. The host holds it, or takes it in, from the folder
// it runs in. A message to a session at work waits its turn, as Enter does in its terminal, or with now, goes in at
// once, as Ctrl+Enter does.
export async function tell(session: string, content: hosted.Content, uuid?: string, now = false) {
  const [models, transcript] = await Promise.all([import("./models.ts"), import("./transcript.ts")]);
  const onAgy = agy.isAgyModel(models.pickOf(session).model) || transcript.isAgy(session);
  const compact = !now && !onAgy && settings.load().harness_compact_quiet && compactsFirst(content, await quiet(session));
  if (await hosted.holds(session)) {
    try {
      await hosted.send(session, content, uuid, now, compact);
      return;
    } catch (error) {
      // Closed, as we asked, or moving to the newest host (hosted.ts, send): start it again.
      if (!(error instanceof hosted.HostError && error.status === 404)) throw error;
    }
  }
  const row = await liveRow(session, true);
  if (row.kind === "interactive" && row.pid) throw new Error("This session is open in a terminal. Close it there, then try again.");
  await hosted.start({ ...(await resumeOptions(session)), message: content, uuid, compact });
}

export async function compact(session: string): Promise<boolean> {
  const [models, transcript] = await Promise.all([import("./models.ts"), import("./transcript.ts")]);
  if (agy.isAgyModel(models.pickOf(session).model) || transcript.isAgy(session)) return false;
  if (await hosted.holds(session)) return false;
  const row = await liveRow(session, true);
  if (row.kind === "interactive" && row.pid) return false;
  await hosted.start({ ...(await resumeOptions(session)), compact: true });
  return true;
}

export const rewinding = new Set<string>();

// Take a session back to the entry `at` of its transcript and give it the message from there, as an edit of an earlier
// message does: its process ends, whatever turn it runs, and starts again. cut is called between the two, once the old
// process has written all it will.
export async function resumeFrom(session: string, at: string, message: hosted.Content, uuid: string, cut: () => void) {
  const [models, transcript] = await Promise.all([import("./models.ts"), import("./transcript.ts")]);
  if (agy.isAgyModel(models.pickOf(session).model) || transcript.isAgy(session)) {
    throw new Error("Editing an earlier message is not supported in agy sessions.");
  }
  rewinding.add(session);
  try {
    const held = await hosted.holds(session);
    if (held) {
      if (held.working) await hosted.interrupt(session);
      if ((await hosted.holds(session))?.tasks) throw new Error("It still runs something in the background, which an edit would end.");
      await hosted.close(session);
    } else {
      const row = await liveRow(session, true);
      if (row.kind === "interactive" && row.pid) throw new Error("This session is open in a terminal. Close it there, then try again.");
    }
    const options = await resumeOptions(session);
    cut();
    await hosted.start({ ...options, resumeAt: at, message, uuid });
  } finally {
    rewinding.delete(session);
  }
}

// How the host brings a session back: in the folder it runs in, and a desk agent chat with its own prompt and flags.
export async function resumeOptions(session: string): Promise<hosted.StartOptions> {
  const chats = await import("./chats.ts");
  const chat = chats.agentChatOf(session);
  if (chat) return chats.hostOptions(chat);
  const picked = (await import("./models.ts")).pickOf(session); // the model and effort picked in its panel, if any
  const { cwdOf } = await import("./transcript.ts");
  const cwd = cwdOf(session);
  if (!cwd || !existsSync(cwd)) throw new Error(`Its folder${cwd ? `, ${cwd},` : ""} is gone, and Claude Code resumes a session only from the folder it ran in.`);
  return { id: session, resume: true, cwd, ...picked };
}
