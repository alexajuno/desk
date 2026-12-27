import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as agents from "./agents.ts";
import { HOME } from "./config.ts";
import * as hosted from "./hosted.ts";

const TASKS = join(process.env.CLAUDE_CONFIG_DIR ?? join(HOME, ".claude"), "tasks");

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
  const left = openTasks(session);
  if (!left.length || !(await hosted.holds(session))) return null;
  return noteFor(left, (await hosted.context(session)).tokens);
}
