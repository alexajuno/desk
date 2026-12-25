import assert from "node:assert/strict";
import { test } from "node:test";
import { toHtml } from "../src/render.ts";

test("a d2 block of an old document reads as the text it is", () => {
  const html = toHtml("## Plan\n\n```d2\na -> b\n```\n\nafter");
  assert.match(html, /<pre><code[^>]*>a -&gt; b\n<\/code><\/pre>/);
  assert.match(html, /<p>after<\/p>/);
});
