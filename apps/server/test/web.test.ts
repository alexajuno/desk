import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { takeBuild } from "../src/web.ts";

const app = mkdtempSync(join(tmpdir(), "rein-web-"));
after(() => rmSync(app, { recursive: true, force: true }));

function build(folder: string, text: string) {
  mkdirSync(join(app, folder), { recursive: true });
  writeFileSync(join(app, folder, "index.html"), text);
}
const served = () => readFileSync(join(app, "dist", "index.html"), "utf8");
const left = () => ["dist-next", "dist-last"].filter((f) => existsSync(join(app, f)));

test("a start takes the newest build, and keeps the one it has when there is none", () => {
  build("dist-next", "first");
  takeBuild(app);
  assert.equal(served(), "first");
  takeBuild(app);
  assert.equal(served(), "first");
  build("dist-next", "second");
  takeBuild(app);
  assert.equal(served(), "second");
  assert.deepEqual(left(), []);
});

test("a start cut short between the two moves is finished by the next", () => {
  rmSync(join(app, "dist"), { recursive: true });
  build("dist-last", "second");
  build("dist-next", "third");
  takeBuild(app);
  assert.equal(served(), "third");
  assert.deepEqual(left(), []);
});
