// Landing approved work (ported from desk/land.py, whose docstring, in git history, tells the whole story).
//
// Approve runs the steps the issue's session gave with its last report (runSteps); a step that fails hands the work to
// the session, which lands it as its repo's rules say. Until 15 Nov desk also merged for the sessions it started in a
// worktree of its own (`claude -w`, before 15 Oct), and woke a session that gave no steps to land it: Approve now shows
// only once the steps came (approvable). A branch is tested on a test desk of its own (pool.ts), never in the checkout
// desk runs from, so nothing here switches a checkout off main.
import { join, resolve } from "node:path";
import * as agents from "./agents.ts";
import { REPO } from "./config.ts";
import type { Issue } from "./issues.ts";
import { run } from "./proc.ts";

const git = agents.git;

// The git repo the issue's folder is in, if any.
const repo = (i: Issue) => git(agents.workdir(i), "rev-parse", "--show-toplevel");

// A JSON column's value; null for none, or one broken by hand.
function parsed(text: string | null): Record<string, unknown> | null {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// The checkout desk runs from, which a landing in it moves.
const isDesk = (top: string | null) => top !== null && resolve(top) === REPO;

// --- Approve's steps ---------------------------------------------------------------------------------------------

// How an issue's work lands, as its session says with its last report (issues.ts, lands): shell commands, which Approve runs
// in the issue's folder with no turn of the session's, and where the work will have landed, which Done shows. "we can ask
// the agent how the work is landed, having a script or sth like that. then approve just runs those steps" (the user,
// 22 Oct). No steps is nothing to land; no Lands at all, from a session that never said, leaves landing to the session.
export interface Lands { steps: string[]; landed?: string }

export function landsOf(i: Issue): Lands | null {
  const data = parsed(i.lands);
  return data && Array.isArray(data.steps) ? (data as unknown as Lands) : null;
}

// Whether Approve shows on the issue: it is In progress, its session said how the work lands, and no step is left undone.
// With In review gone (15 Nov), the steps say the work is finished, not a state the session set as its turn ended.
export function approvable(i: Issue): boolean {
  if (i.state !== "running" || !landsOf(i)) return false;
  return finished(JSON.parse(i.plan_steps ?? "null"));
}

// Whether no step is left undone, its sub-steps too. A session lists its steps with Claude Code's task tools only when the
// work has several, so an issue may have none.
export function finished(steps: unknown): boolean {
  if (!Array.isArray(steps) || !steps.length) return true;
  const done = (list: { state?: string; kids?: unknown[] }[]): boolean =>
    list.every((s) => s?.state === "done" && done(Array.isArray(s.kids) ? (s.kids as typeof list) : []));
  return done(steps);
}

// A step may push or call GitHub, but one that hangs must not hold Approve forever.
const STEP_TIMEOUT = 300;

export interface Step { step: string; skipped: boolean; code: number | null; output: string } // code null: not run

// Run the steps one after another in the issue's folder, but those the user unticked (skip, by their place), stopping
// at the first that fails. Returns what each did, and whether the commit desk runs moved, which restart then acts on:
// once the caller saved the issue, since desk exits on it.
export async function runSteps(i: Issue, steps: string[], skip: Set<number>): Promise<{ ran: Step[]; ok: boolean; restart: () => string }> {
  const top = await repo(i);
  const head = top && isDesk(top) ? await git(top, "rev-parse", "HEAD") : null;
  const ran: Step[] = steps.map((step, n) => ({ step, skipped: skip.has(n), code: null, output: "" }));
  for (const r of ran.filter((r) => !r.skipped)) {
    try {
      const out = await run(["bash", "-c", r.step], { cwd: agents.workdir(i), timeout: STEP_TIMEOUT });
      Object.assign(r, { code: out.code, output: `${out.stdout}${out.stderr}`.trim() });
    } catch (error) {
      Object.assign(r, { code: 1, output: (error as Error).message });
    }
    if (r.code) break;
  }
  const moved = top !== null && head !== null && (await git(top, "rev-parse", "HEAD")) !== head;
  // desk only starts, so the code a landing brought gets its packages and its app built first, and desk restarts on it
  // only when that passed: otherwise desk keeps running what it ran, and the failure goes to the session as a step's.
  let built = moved;
  if (moved) {
    const b: Step = { step: "bin/build", skipped: false, code: null, output: "" };
    try {
      const out = await run([join(top!, "bin", "build")], { cwd: top!, timeout: STEP_TIMEOUT });
      Object.assign(b, { code: out.code, output: `${out.stdout}${out.stderr}`.trim() });
    } catch (error) {
      Object.assign(b, { code: 1, output: (error as Error).message });
    }
    ran.push(b);
    built = b.code === 0;
  }
  return { ran, ok: ran.every((r) => r.skipped || r.code === 0), restart: () => (built ? restartIfDesk(top!) : "") };
}

// The steps as a session's message shows them: each with how it went, and the failed one's last lines.
export function told(ran: Step[]): string {
  return ran.map((r) => {
    if (r.skipped) return `- \`${r.step}\`: skipped, as the user unticked it`;
    if (r.code === null) return `- \`${r.step}\`: not run`;
    if (!r.code) return `- \`${r.step}\`: done`;
    const tail = r.output.split("\n").slice(-40).join("\n");
    return `- \`${r.step}\`: failed, exit ${r.code}${tail ? `:\n\n\`\`\`\n${tail}\n\`\`\`` : ""}`;
  }).join("\n");
}

// Merging desk's own repo changes the code this process runs. Under systemd (Restart=always) exit after the response and
// come back on it; otherwise say so.
export function restartIfDesk(top: string): string {
  if (!isDesk(top)) return "";
  if (process.env.INVOCATION_ID) {
    setTimeout(() => process.kill(process.pid, "SIGTERM"), 1500);
    return " desk restarts now.";
  }
  return " Restart desk on 8790 to run it.";
}
