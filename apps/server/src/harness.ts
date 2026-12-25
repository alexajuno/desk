import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import * as agents from "./agents.ts";
import { DATA_DIR, HOME, REPO, TEST } from "./config.ts";
import * as hosted from "./hosted.ts";
import { HttpError } from "./httperror.ts";
import * as settings from "./settings.ts";

const CLAUDE = process.env.CLAUDE_CONFIG_DIR ?? join(HOME, ".claude");
const SKILLS = join(TEST ? join(DATA_DIR, "claude") : CLAUDE, "skills");
const TASKS = join(CLAUDE, "tasks");
const OFF = {
  harness_move: "Move is switched off on desk's Extensions page.",
  harness_sudo: "Root commands are switched off on desk's Extensions page. Give the user the command to run themselves.",
} as const;
const SKILL = { harness_move: "move", harness_sudo: "sudo" } as const;
type Piece = keyof typeof SKILL;

const found = (path: string) => lstatSync(path, { throwIfNoEntry: false });

function ours(skill: string): boolean {
  const path = join(SKILLS, skill);
  if (!found(path)?.isSymbolicLink()) return false;
  try {
    return realpathSync(path) === realpathSync(join(REPO, "skills", skill));
  } catch {
    return false;
  }
}

export function link() {
  const on = settings.load();
  for (const [piece, skill] of Object.entries(SKILL) as [Piece, string][]) {
    const path = join(SKILLS, skill);
    if (!on[piece]) {
      if (ours(skill)) unlinkSync(path);
    } else if (ours("desk") && !found(path)) {
      mkdirSync(SKILLS, { recursive: true });
      symlinkSync(join(REPO, "skills", skill), path);
    }
  }
}

function quietly() {
  try {
    link();
  } catch (error) {
    console.error(`harness: ${(error as Error).message}`);
  }
}

export function start() {
  quietly();
  settings.onChange((names) => { if (names.some((n) => n.startsWith("harness."))) quietly(); });
}

export function mustBeOn(piece: Piece) {
  if (!settings.load()[piece]) throw new HttpError(409, OFF[piece]);
}

interface Task {
  subject?: string;
  status?: string;
}

export function openTasks(session: string): string[] {
  const dir = join(TASKS, session);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  return names.sort((a, b) => parseInt(a) - parseInt(b)).flatMap((n) => {
    try {
      const task = JSON.parse(readFileSync(join(dir, n), "utf8")) as Task;
      return task.status === "pending" || task.status === "in_progress" ? [task.subject ?? ""] : [];
    } catch {
      return [];
    }
  });
}

export function noteFor(left: string[], tokens: number): string | null {
  if (!left.length || tokens <= agents.OVER) return null;
  return `A task is done and the context holds about ${Math.floor(tokens / 1000)}k tokens, with ${left.length} task(s) left (next: ${left[0]}). `
    + "Compact now with the self-compact skill, keeping what the next task needs, unless it needs the details of the one just finished or the user is still discussing it.";
}

export async function afterStep(session: string): Promise<string | null> {
  if (!settings.load().harness_compact_steps) return null;
  const left = openTasks(session);
  if (!left.length || !(await hosted.holds(session))) return null;
  return noteFor(left, (await hosted.context(session)).tokens);
}
