import assert from "node:assert/strict";
import { test } from "node:test";
import { itemsOf } from "../src/transcript.ts";

const ended = (summary: string, status = "completed", more = "") => itemsOf({
  type: "user",
  uuid: "u1",
  message: { content: `<task-notification>\n<task-id>b1</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n${more}</task-notification>` },
});

test("a background command that ended well is marked done and still opens its turn", () => {
  for (const said of ["completed (exit code 0)", "completed (exit code 1: No matches found)"]) {
    assert.partialDeepStrictEqual(ended(`Background command "Build the app" ${said}`), [{ t: "note", kind: "done", id: "toolu_1", opens: true }]);
  }
});

test("a background command that failed says what it was for", () => {
  const [note] = ended('Background command "Build the app" failed with exit code 2', "failed");
  assert.equal(note.text, 'Background command "Build the app" failed with exit code 2');
  assert.equal(note.kind, undefined);
});

test("a failed command with no description is its script's start on one line, without the entities or the way there", () => {
  const script = `cd ~/projects/rein &amp;&amp; sleep 20; python3 - &lt;&lt;'E'\ns = open("a&amp;lt;b").read()\n${"print(s)\n".repeat(40)}E`;
  const [note] = ended(`Background command "${script}" was stopped after reaching its background time limit`, "killed");
  assert.equal(note.text, `Background command "python3 - <<'E' s = open("a&lt;b").read() print(s) print(s) print(s) print(s) pr…" was stopped after reaching its background time limit`);
});

test("a subagent's end carries its report", () => {
  const [note] = ended('Agent "count files" finished', "completed", "<result>There are 3 files.\n\n- `a &lt; b`</result>\n<usage><tool_uses>4</tool_uses></usage>\n");
  assert.equal(note.text, 'Agent "count files" finished');
  assert.equal(note.report, "There are 3 files.\n\n- `a < b`");
});

test("a subagent's end keeps its note", () => {
  assert.partialDeepStrictEqual(ended('Agent "count files" finished'), [{ t: "note", text: 'Agent "count files" finished', id: "toolu_1" }]);
  assert.equal(ended('Agent "count files" finished')[0].kind, undefined);
});
