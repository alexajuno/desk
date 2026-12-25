import assert from "node:assert/strict";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo();
Object.assign(process.env, { HOME: r.root, DESK_DATA: r.root, DESK_ENV: "test", XDG_RUNTIME_DIR: r.root });
const { sessionEnv } = await import("../src/agents.ts");
after(() => r.drop());

test("a machine without systemd gives a chat desk's own environment", async () => {
  const path = process.env.PATH;
  process.env.PATH = r.root;
  try {
    assert.deepEqual(await sessionEnv({ HERE: "yes" }), { HERE: "yes" });
  } finally {
    process.env.PATH = path;
  }
});

test("a machine without systemd has no journal to follow, and desk goes on", { timeout: 5000 }, async () => {
  const db = await import("../src/db.ts"), journal = await import("../src/journal.ts");
  await db.open();
  const path = process.env.PATH;
  process.env.PATH = r.root;
  try {
    await journal.start();
  } finally {
    process.env.PATH = path;
    await db.close();
  }
});
