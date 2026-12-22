// What a session did to code, read from its transcripts, its subagents' too: the files its edit tools changed, when it
// ran a command that commits, and where. changes.ts finds the commits in git by those times, since a commit made quietly
// prints nothing that names it.
import { readFileSync, statSync } from "node:fs";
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

// Each file's facts, read again once it grows.
const held = new Map<string, [number, Touched]>();

export function touchedBy(session: string): Touched {
  const all = transcript.allOf(session).map(factsOf);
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

function factsOf(path: string): Touched {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  if (size === undefined) return { edited: [], calls: [], dirs: [], opened: [] };
  const kept = held.get(path);
  if (kept?.[0] === size) return kept[1];
  const edited = new Set<string>(), dirs = new Set<string>(), calls: Call[] = [], opened: Opening[] = [], opening = new Map<string, Opening>();
  const editing = new Map<string, string>(), committing = new Map<string, { from: number; said: string; dirs: string[] }>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.includes('"tool_use')) continue; // a tool_use block, or a result naming its tool_use_id
    let e: transcript.Entry;
    try {
      e = JSON.parse(line);
    } catch {
      continue; // a line cut short
    }
    const at = Date.parse(e.timestamp) / 1000;
    // Other kinds of line repeat a call with no time of its own.
    if ((e.type !== "assistant" && e.type !== "user") || !Number.isFinite(at) || !Array.isArray(e.message?.content)) continue;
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
  const touched = { edited: [...edited], calls, dirs: [...dirs], opened };
  held.set(path, [size, touched]);
  return touched;
}
