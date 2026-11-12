// The user's own Claude Code agents (~/.claude/agents/*.md, such as psychiatrist and coach), whom desk's chats talk to.
// @name at the start of a new chat makes the chat that agent's, and a script starts one with a message for the user
// (POST /api/agents/<name>/say). "psy = any agent" (the user, 18 Oct): desk treats none of them specially.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME } from "./config.ts";
import { split } from "./frontmatter.ts";
import { EFFORTS, type Effort } from "./settings.ts";

const DIR = join(HOME, ".claude", "agents");

export interface Agent {
  name: string;
  description: string; // its first sentence, for the composer's list
  model?: string; // none for "inherit"
  effort?: Effort; // which `claude --agent` leaves out, so desk passes it, as bin/coach does
  // How a turn the user did not ask for reaches the Inbox, by `desk-inbox` in its front matter: none, never, as a PO's
  // or a team lead's, whose news goes up the chain; needs, only when the turn says it needs the user, as the chief of
  // staff's; all of them otherwise. "as a founder, i could only sometimes get down and see a small part of it" (12 Nov).
  inbox?: "none" | "needs";
}

// Each file as last read, by when it last changed: the Inbox asks for the agent of each of hundreds of chats on every
// write, and reading and parsing all of them each time held the main thread for 3 s a pass, reading 60 MB/s (12 Nov).
const read = new Map<string, { stamp: string; agent: Agent | null }>();
let last: { at: number; agents: Agent[] } | null = null;
const FRESH_MS = 1000; // how long a list stands before the folder is looked at again, so an edited agent shows within a second

export function list(): Agent[] {
  if (last && Date.now() - last.at < FRESH_MS) return last.agents;
  const files = existsSync(DIR) ? readdirSync(DIR).filter((file) => file.endsWith(".md")) : [];
  for (const file of read.keys()) if (!files.includes(file)) read.delete(file);
  const agents = files.flatMap((file): Agent[] => {
    const path = join(DIR, file);
    let stamp: string;
    try {
      const st = statSync(path);
      stamp = `${st.mtimeMs}:${st.size}`;
    } catch {
      return []; // gone since the folder was listed
    }
    const known = read.get(file);
    if (known?.stamp === stamp) return known.agent ? [known.agent] : [];
    const agent = parse(file, path);
    read.set(file, { stamp, agent });
    return agent ? [agent] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
  last = { at: Date.now(), agents };
  return agents;
}

function parse(file: string, path: string): Agent | null {
  let meta: Record<string, unknown>;
  try {
    meta = split(readFileSync(path, "utf8")).meta;
  } catch {
    return null; // front matter broken by hand: Claude Code would not load it either
  }
  const name = typeof meta.name === "string" ? meta.name : file.slice(0, -3);
  const description = String(meta.description ?? "").split(/(?<=\.)\s/)[0];
  const model = typeof meta.model === "string" && meta.model !== "inherit" ? meta.model : undefined;
  const effort = EFFORTS.find((e) => e === meta.effort);
  const inbox = meta["desk-inbox"] === "none" || meta["desk-inbox"] === "needs" ? meta["desk-inbox"] : undefined;
  return { name, description, ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(inbox ? { inbox } : {}) };
}

export const find = (name: string): Agent | null => list().find((a) => a.name === name) ?? null;
