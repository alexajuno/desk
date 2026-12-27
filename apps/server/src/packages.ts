// A package added, changed or removed in a worktree of a repo with a stack, whose main checkout holds
// .claude/desk-stack.json: composer runs in the stack's container (bin/stack-composer).
import { dirname, join, resolve } from "node:path";
import { REPO } from "./config.ts";
import { run } from "./proc.ts";

// A request that cannot go on; the message says why.
export class Refused extends Error {}

const COMPOSER = join(REPO, "bin", "stack-composer");
const COMPOSER_SECONDS = 600; // a resolve that cannot finish in 10 minutes is not coming back

// The main checkout of the worktree's repo, which holds its stack's file.
async function mainOf(worktree: string): Promise<string> {
  const r = await run(["git", "-C", worktree, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"]);
  const [common, top] = r.stdout.trim().split("\n");
  if (r.code || !common || !top) throw new Refused(`${worktree} is not a git worktree.`);
  const main = dirname(common);
  if (resolve(top) !== resolve(worktree)) throw new Refused(`Give the worktree's own folder, ${top}, not a folder inside it.`);
  if (resolve(top) === resolve(main)) throw new Refused(`${main} is the main checkout: ask from the worktree you code in.`);
  return main;
}

// composer runs on the worktree's path in the stack's container and writes only composer.json and composer.lock there,
// no vendor ("it should be able to add packages", "don't install the vendor dir in worktree", the user, 11 Nov).
export async function change(worktree: string, command: unknown, names: unknown): Promise<string> {
  worktree = resolve(worktree);
  if (typeof command !== "string" || !Array.isArray(names) || !names.length || names.some((n) => typeof n !== "string")) {
    throw new Refused('Send {"worktree": "<its folder>", "command": "require", "packages": ["vendor/name:^1.0"]}: command is require, remove or update.');
  }
  const main = await mainOf(worktree);
  let r;
  try {
    r = await run([COMPOSER, main, worktree, command, ...names], { timeout: COMPOSER_SECONDS });
  } catch (error) {
    throw new Refused(error instanceof Error ? error.message : String(error));
  }
  const output = `${r.stdout}${r.stderr}`.trim();
  if (r.code) throw new Refused(output || `bin/stack-composer exited ${r.code}.`);
  return output;
}
