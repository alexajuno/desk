// What a session did to code, read from its transcripts, its subagents' too: the files its edit tools changed, when it
// ran a command that commits, and where. changes.ts finds the commits in git by those times, since a commit made quietly
// prints nothing that names it.
import { readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { HOME } from "./config.ts";
import * as transcript from "./transcript.ts";

// A command that commits: when it ran, in seconds, and its words and output, which may name the commit.
export interface Call { from: number; to: number; said: string; dirs: string[] }
export interface Touched { edited: string[]; calls: Call[]; dirs: string[] }

const COMMITS = /\bgit\b[^\n;|&]*?\s(commit|cherry-pick|revert)\b/;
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
  };
}

function factsOf(path: string): Touched {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  if (size === undefined) return { edited: [], calls: [], dirs: [] };
  const kept = held.get(path);
  if (kept?.[0] === size) return kept[1];
  const edited = new Set<string>(), dirs = new Set<string>(), calls: Call[] = [];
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
        if (EDITS.has(b.name) && typeof file === "string") editing.set(b.id, file);
        else if (b.name === "Bash" && typeof input.command === "string" && COMMITS.test(input.command)) {
          const went = [cwd];
          for (const m of input.command.matchAll(GOES)) {
            const to = m[1].replace(/^["']|["']$/g, "").replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, HOME);
            if (!to.includes("$")) went.push(isAbsolute(to) ? to : resolve(cwd, to));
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
          const out = typeof b.content === "string" ? b.content
            : Array.isArray(b.content) ? b.content.map((c: transcript.Entry) => c.text ?? "").join("\n") : "";
          calls.push({ from: call.from, to: at, said: `${call.said}\n${out}`, dirs: call.dirs });
          committing.delete(b.tool_use_id);
        }
      }
    }
  }
  const touched = { edited: [...edited], calls, dirs: [...dirs] };
  held.set(path, [size, touched]);
  return touched;
}
