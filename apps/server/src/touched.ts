// What a session did to code, read from its transcripts, its subagents' too: the files its edit tools changed, when it
// ran a command that commits, and where. changes.ts finds the commits in git by those times, since a commit made quietly
// prints nothing that names it.
import { statSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { HOME } from "./config.ts";
import * as transcript from "./transcript.ts";

// A command that commits: when it ran, in seconds, and its words and output, which may name the commit.
export interface Call { from: number; to: number; said: string; dirs: string[] }
export interface Opening { id: string; from: number; at: number; dir: string; stack: boolean; head: string | null; repo: string | null; links: string[] }
export interface Touched { edited: string[]; calls: Call[]; dirs: string[]; opened: Opening[] }

const COMMITS = /\bgit\b[^\n;|&]*?\s(commit|cherry-pick|revert)\b/;
const OPENS = /(?:^|[;&|(\n]|\$\()\s*(?:\w+=\S*\s+)*gh\s+(?:pr\s+create|stack\s+(submit))\b([^;&|\n]*)/;
const CD = /(?:^|[;&|(\n])\s*cd\s+("[^"\n]*"|'[^'\n]*'|[^\s;&|)]+)/g;
const HEAD = /\s(?:--head|-H)[=\s]+([^\s'"]+)/;
const REPO = /\s(?:--repo|-R)[=\s]+([^\s'"]+)/;
const PULL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;
const EDITS = new Set(["Edit", "Write", "NotebookEdit"]);
// Where a command goes before it commits: cd's folder and git -C's.
const GOES = /(?:(?:^|[;&|(\n])\s*cd|\bgit\s+-C)\s+("[^"\n]*"|'[^'\n]*'|[^\s;&|)]+)/g;

class Facts {
  to = 0;
  size = 0;
  edited = new Set<string>();
  dirs = new Set<string>();
  calls: Call[] = [];
  opened: Opening[] = [];
  opening = new Map<string, Opening>();
  editing = new Map<string, string>();
  committing = new Map<string, { from: number; said: string; dirs: string[] }>();
  reading: Promise<void> = Promise.resolve();
}

const held = new Map<string, Facts>();

export async function touchedBy(session: string): Promise<Touched> {
  const all = await Promise.all(transcript.allOf(session).map(factsOf));
  return {
    edited: [...new Set(all.flatMap((t) => t.edited))],
    calls: all.flatMap((t) => t.calls),
    dirs: [...new Set(all.flatMap((t) => t.dirs))],
    opened: all.flatMap((t) => t.opened),
  };
}

function placeOf(raw: string, cwd: string): string | null {
  const to = raw.replace(/^["']|["']$/g, "").replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, HOME);
  return to.includes("$") ? null : isAbsolute(to) ? to : resolve(cwd, to);
}

function openingOf(id: string, command: string, cwd: string, at: number): Opening | null {
  const m = OPENS.exec(command);
  if (!m) return null;
  let dir = cwd;
  for (const c of command.slice(0, m.index + 1).matchAll(CD)) dir = placeOf(c[1], dir) ?? dir;
  return { id, from: at, at, dir, stack: Boolean(m[1]), head: HEAD.exec(m[2])?.[1] ?? null, repo: REPO.exec(m[2])?.[1] ?? null, links: [] };
}

const textOf = (content: unknown): string => typeof content === "string" ? content
  : Array.isArray(content) ? content.map((c: transcript.Entry) => c.text ?? "").join("\n") : "";

const CALLS = ['"name":"Edit"', '"name":"Write"', '"name":"NotebookEdit"', '"name":"Bash"'];

async function factsOf(path: string): Promise<Touched> {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  if (size === undefined) return { edited: [], calls: [], dirs: [], opened: [] };
  let facts = held.get(path);
  if (!facts || facts.size > size) held.set(path, (facts = new Facts()));
  const known = facts;
  await (known.reading = known.reading.catch(() => {}).then(async () => {
    if (known.size >= size) return;
    known.to = await transcript.eachLineInTurns(path, known.to, size, (line) => learn(known, line));
    known.size = size;
  }));
  return { edited: [...known.edited], calls: known.calls, dirs: [...known.dirs], opened: known.opened };
}

function learn({ edited, dirs, calls, opened, opening, editing, committing }: Facts, line: Buffer) {
  if (transcript.isAside(line)) return;
  const waited = [opening, editing, committing].some((m) => m.size);
  if (line.includes('"tool_use_id"') ? !waited || ![opening, editing, committing].some((m) => [...m.keys()].some((id) => line.includes(id))) : !CALLS.some((name) => line.includes(name))) return;
  let e: transcript.Entry;
  try {
    e = JSON.parse(line.toString("utf8"));
  } catch {
    return; // a line cut short
  }
  const at = Date.parse(e.timestamp) / 1000;
  // Other kinds of line repeat a call with no time of its own.
  if ((e.type !== "assistant" && e.type !== "user") || !Number.isFinite(at) || !Array.isArray(e.message?.content)) return;
  const cwd = typeof e.cwd === "string" ? e.cwd : HOME;
  for (const b of e.message.content) {
    if (b.type === "tool_use") {
      const input = b.input ?? {};
      const file = input.file_path ?? input.notebook_path;
      const opens = b.name === "Bash" && typeof input.command === "string" ? openingOf(b.id, input.command, cwd, at) : null;
      if (opens) opening.set(b.id, opens);
      if (EDITS.has(b.name) && typeof file === "string") editing.set(b.id, file);
      else if (b.name === "Bash" && typeof input.command === "string" && COMMITS.test(input.command)) {
        const went = [cwd];
        for (const m of input.command.matchAll(GOES)) {
          const to = placeOf(m[1], cwd);
          if (to) went.push(to);
        }
        for (const dir of went) dirs.add(dir);
        committing.set(b.id, { from: at, said: input.command, dirs: went.length > 1 ? went.slice(1) : went });
      }
    } else if (b.type === "tool_result") {
      const file = editing.get(b.tool_use_id), call = committing.get(b.tool_use_id);
      editing.delete(b.tool_use_id);
      if (file && !b.is_error) {
        edited.add(file);
        dirs.add(dirname(file));
      }
      if (call) {
        calls.push({ from: call.from, to: at, said: `${call.said}\n${textOf(b.content)}`, dirs: call.dirs });
        committing.delete(b.tool_use_id);
      }
      const opens = opening.get(b.tool_use_id);
      if (opens) {
        opened.push({ ...opens, at, links: [...new Set(textOf(b.content).match(PULL) ?? [])] });
        opening.delete(b.tool_use_id);
      }
    }
  }
}
