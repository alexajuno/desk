import { createContext } from "react";
import { answersIn, commandIn, refused } from "../lib/answer";
import type { DiffComment, DiffThread } from "../store/issues";
import type { LiveSession } from "./live";

export const Answerer = createContext<LiveSession | null>(null);

export type Answering = { mood: "busy" | "still"; words: string; body: string };

const SLACK = 5000;

function askedAt(s: LiveSession, names: (text: string | undefined) => boolean): number {
  if (s.pending.some((p) => !p.lost && names(p.text))) return s.items.length;
  let newest = true;
  for (let n = s.items.length - 1; n >= 0; n--) {
    const item = s.items[n];
    if (item.t !== "you") continue;
    if (!newest && (item.at ?? 0) < s.since - SLACK) return -1;
    if (names(item.text)) return n;
    newest = false;
  }
  return -1;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function step(name: string | undefined, what: string, command?: string): string {
  switch (name) {
    case "Read": return `Reading ${nameOf(what)}`.trim();
    case "Edit": case "Write": case "NotebookEdit": return `Editing ${nameOf(what)}`.trim();
    case "Grep": case "Glob": return "Searching the code";
    case "WebSearch": case "WebFetch": return "Looking on the web";
    case "Agent": case "Task": return "Running an agent";
    case "Bash": return what && !command?.startsWith(what.replace(/…$/, "")) ? what : "Running a command";
    default: return "Working";
  }
}

function doing(s: LiveSession): string {
  if (s.status) return { compacting: "Compacting the conversation", limit: "Usage limit reached", retry: "Retrying" }[s.status.kind];
  const now = s.partial.at(-1);
  if (now?.kind === "text") return "Replying in the chat";
  if (now?.name === "Bash" && /^(?:\w+=|curl|$)/.test(commandIn(now.text))) return "Thinking";
  if (now?.kind === "tool_use") return step(now.name, /"(?:file|notebook)_path"\s*:\s*"([^"]+)"/.exec(now.text)?.[1] ?? "");
  let n = s.items.length - 1;
  while (n >= 0 && s.items[n].t !== "tool") n--;
  const tool = now ? undefined : s.items[n];
  return tool && !s.results.has(tool.id!) ? step(tool.name, tool.summary ?? "", tool.command) : "Thinking";
}

export function answeringOf(s: LiveSession | null, t: DiffThread, last: DiffComment | undefined): Answering | null {
  if (!s?.working || t.resolved != null || last?.author !== "you") return null;
  const names = (text: string | undefined) => Boolean(text?.includes(`hread ${t.id}`));
  if (s.pending.some((p) => p.mid && !p.lost && names(p.text))) return { mood: "still", words: "Queued", body: "" };
  const from = askedAt(s, names);
  if (from < 0) return null;
  let mine: string | undefined, other = false;
  const heard = (command: string, over: boolean) => {
    const answers = answersIn(command);
    if (answers.has(t.id)) mine = answers.get(t.id);
    else if (answers.size && !over) other = true;
  };
  for (const i of s.items.slice(from)) {
    const result = i.t === "tool" && i.command ? s.results.get(i.id!) : undefined;
    if (i.t === "tool" && i.command && !refused(result)) heard(i.command, Boolean(result));
  }
  for (const b of s.partial) if (b.kind === "tool_use" && b.name === "Bash") heard(commandIn(b.text), false);
  if (mine !== undefined) return { mood: "busy", words: "Writing", body: mine };
  if (other) return { mood: "still", words: "Answering another comment", body: "" };
  return { mood: "busy", words: doing(s), body: "" };
}
