import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), github = await import("../src/github.ts");
await db.open();
after(async () => {
  await db.close();
  r.drop();
});

const thread = "github:acme:api:7";
const followed = new Set([thread]);

function hook(delivery: string, action: string, more: Record<string, unknown> = {}, auto_merge: Record<string, unknown> | null = null) {
  return {
    event: "pull_request", delivery,
    payload: {
      action, number: 7, repository: { full_name: "acme/api" }, sender: { login: "octo" },
      pull_request: { number: 7, html_url: "https://github.com/acme/api/pull/7", updated_at: "2026-12-18T02:28:22Z", auto_merge },
      ...more,
    },
  };
}

async function said(delivery: string) {
  const rows = (await db.sql().query<{ who: string; text: string }>("select who, text from notices where id = $1", [`${thread}:${delivery}`])).rows;
  return rows[0] ?? null;
}

test("turning auto-merge on tells the chat, with the merge method", async () => {
  const written = await github.takeHook(hook("d-on", "auto_merge_enabled", { reason: null },
    { enabled_by: { login: "octo" }, merge_method: "squash", commit_title: "Merge pull request #7", commit_message: "" }), followed, () => null);
  assert.equal(written, 1);
  assert.deepEqual(await said("d-on"), { who: "octo", text: "turned on auto-merge (squash)" });
});

test("turning auto-merge off tells the chat, with GitHub's reason when it gives one", async () => {
  assert.equal(await github.takeHook(hook("d-off", "auto_merge_disabled", { reason: "" }), followed, () => null), 1);
  assert.deepEqual(await said("d-off"), { who: "octo", text: "turned off auto-merge" });
  assert.equal(await github.takeHook(hook("d-off-why", "auto_merge_disabled", { reason: "Base branch was modified" }), followed, () => null), 1);
  assert.deepEqual(await said("d-off-why"), { who: "octo", text: "turned off auto-merge: Base branch was modified" });
});

test("auto-merge on a pull request no chat follows is dropped", async () => {
  assert.equal(await github.takeHook(hook("d-else", "auto_merge_enabled", {}, { merge_method: "merge" }), new Set(["github:acme:api:8"]), () => null), 0);
});
