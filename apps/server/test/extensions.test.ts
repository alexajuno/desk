import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, bin = join(home, "bin"), log = join(home, "claude.log");
mkdirSync(bin);
writeFileSync(join(bin, "claude"), `#!/bin/sh\necho "$@" >>${log}\n`);
chmodSync(join(bin, "claude"), 0o755);
Object.assign(process.env, { HOME: home, REIN_DATA: join(home, "data"), REIN_ENV: "test", XDG_RUNTIME_DIR: home, PATH: `${bin}:/usr/bin:/bin` });
const db = await import("../src/db.ts"), extensions = await import("../src/extensions.ts"), editors = await import("../src/customeditors.ts");
await db.open();
after(async () => {
  await db.close();
  r.drop();
});

test("draw.io runs with nothing to switch it on", { timeout: 10_000 }, async () => {
  await extensions.start();
  assert.ok(editors.editorFor("plan.drawio.svg"));
  const kept = async () => (await db.sql().query<{ value: string }>("select value from meta where name = 'mcp drawio'")).rows[0]?.value;
  while (!(await kept())) await sleep(50);
  assert.match(readFileSync(log, "utf8"), /^mcp add-json drawio - -s user$/m);
  assert.equal(existsSync(join(home, ".config", "systemd")), false);
});
