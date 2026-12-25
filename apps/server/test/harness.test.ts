import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "desk-harness-"));
delete process.env.CLAUDE_CONFIG_DIR;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home });
const { REPO } = await import("../src/config.ts"), settings = await import("../src/settings.ts"), harness = await import("../src/harness.ts");
const { OVER } = await import("../src/agents.ts");
const skills = join(home, "data", "claude", "skills"), at = (name: string) => join(skills, name), shipped = (name: string) => join(REPO, "skills", name);
mkdirSync(skills, { recursive: true });
harness.start();
after(() => rmSync(home, { recursive: true }));

test("a desk that never gave Claude its skills links none", async () => {
  await settings.set({ harness_move: false });
  await settings.set({ harness_move: true });
  assert.equal(existsSync(at("move")), false);
});

test("switching Move and Root commands off takes their skills from Claude, and on gives them back", async () => {
  for (const name of ["desk", "move", "sudo"]) symlinkSync(shipped(name), at(name));
  await settings.set({ harness_move: false });
  assert.equal(existsSync(at("move")), false);
  assert.equal(existsSync(at("sudo")), true);
  assert.throws(() => harness.mustBeOn("harness_move"), /switched off/);
  await settings.set({ harness_move: true, harness_sudo: false });
  assert.equal(realpathSync(at("move")), realpathSync(shipped("move")));
  assert.equal(existsSync(at("sudo")), false);
  assert.throws(() => harness.mustBeOn("harness_sudo"), /switched off/);
  await settings.set({ harness_sudo: true });
  harness.mustBeOn("harness_sudo");
  assert.equal(realpathSync(at("sudo")), realpathSync(shipped("sudo")));
});

test("a skill of the user's own under the same name stays", async () => {
  rmSync(at("move"));
  mkdirSync(at("move"));
  await settings.set({ harness_move: false });
  assert.equal(lstatSync(at("move")).isDirectory(), true);
  await settings.set({ harness_move: true });
  assert.equal(lstatSync(at("move")).isDirectory(), true);
});

test("a step's end asks for a compaction only with steps left and a long context", async () => {
  const session = crypto.randomUUID(), dir = join(home, ".claude", "tasks", session);
  assert.deepEqual(harness.openTasks(session), []);
  mkdirSync(dir, { recursive: true });
  const task = (n: number, status: string) => writeFileSync(join(dir, `${n}.json`), JSON.stringify({ id: String(n), subject: `step ${n}`, status }));
  task(1, "completed");
  task(2, "in_progress");
  task(10, "pending");
  writeFileSync(join(dir, "11.json"), "{");
  assert.deepEqual(harness.openTasks(session), ["step 2", "step 10"]);
  assert.equal(harness.noteFor(["step 2"], OVER), null);
  assert.equal(harness.noteFor([], OVER + 1), null);
  assert.match(harness.noteFor(["step 2", "step 10"], 153_400)!, /about 153k tokens, with 2 task\(s\) left \(next: step 2\)\. Compact now/);
  await settings.set({ harness_compact_steps: false });
  assert.equal(await harness.afterStep(session), null);
});
