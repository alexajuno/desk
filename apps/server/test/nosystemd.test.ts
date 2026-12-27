import assert from "node:assert/strict";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo();
Object.assign(process.env, { HOME: r.root, REIN_DATA: r.root, REIN_ENV: "test", XDG_RUNTIME_DIR: r.root });
const { sessionEnv } = await import("../src/agents.ts");
after(() => r.drop());

test("a machine without systemd gives a chat rein's own environment", async () => {
  const path = process.env.PATH;
  process.env.PATH = r.root;
  try {
    assert.deepEqual(await sessionEnv({ HERE: "yes" }), { HERE: "yes" });
  } finally {
    process.env.PATH = path;
  }
});
