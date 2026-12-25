import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { startingMode } from "../src/permission.ts";

const home = mkdtempSync(join(tmpdir(), "desk-permission-")), file = join(home, "settings.json");
after(() => rmSync(home, { recursive: true }));

test("a chat starts in auto mode, as claude in a terminal does, until its user picked a mode", () => {
  assert.equal(startingMode(file), "auto");
  writeFileSync(file, '{"model": "opus"}');
  assert.equal(startingMode(file), "auto");
  writeFileSync(file, '{"permissions": {"defaultMode": "bypassPermissions"}}');
  assert.equal(startingMode(file), undefined);
  writeFileSync(file, "{ broken");
  assert.equal(startingMode(file), undefined);
});
