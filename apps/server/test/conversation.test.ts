import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "rein-conversation-"));
process.env.HOME = home;
process.env.REIN_DATA = join(home, "data");
const folder = join(home, ".claude", "projects", "-home");
mkdirSync(folder, { recursive: true });
const { endOf, olderThan, pageOf, wholeOf } = await import("../src/conversation.ts");
const transcript = await import("../src/transcript.ts");
after(() => rmSync(home, { recursive: true, force: true }));

type Line = Record<string, unknown>;
let made = 0, last: string | null = null;
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const file = (session: string) => join(folder, `${session}.jsonl`);
const write = (session: string, lines: Line[]) => writeFileSync(file(session), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
const entry = (rest: Line): Line => {
  const uuid = id(++made), line = { parentUuid: last, uuid, timestamp: "2026-12-25T05:00:00.000Z", ...rest };
  last = uuid;
  return line;
};
const you = (text: string, rest: Line = {}) => entry({ type: "user", message: { content: text }, ...rest });
const says = (text: string) => entry({ type: "assistant", message: { id: `m${made}`, content: [{ type: "text", text }] } });
const runs = (tool: string, output: string) => [
  entry({ type: "assistant", message: { id: `m${made}`, content: [{ type: "tool_use", id: tool, name: "Bash", input: { command: "ls" } }] } }),
  entry({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: tool, content: output }] } }),
];
const turn = (n: number, size: number) => [you(`ask ${n}`), ...runs(`toolu_${n}`, "x".repeat(size)), says(`answer ${n}`)];
const long = (turns: number, size: number) => {
  made = 0;
  last = null;
  return Array.from({ length: turns }, (_, n) => turn(n, size)).flat();
};

test("a short chat comes whole", async () => {
  write(id(1), long(3, 10));
  const end = endOf(id(1));
  assert.equal(end.whole, true);
  assert.deepEqual(end.items, await wholeOf(id(1)));
});

test("a long chat opens on its last messages, and the rest joins on to them", async () => {
  write(id(2), long(400, 5000));
  const end = endOf(id(2)), whole = await wholeOf(id(2));
  assert.equal(end.whole, false);
  assert.ok(end.items.length < 100);
  assert.equal(end.items[0].opens, true);
  assert.equal(end.items.at(-1)!.text, "answer 399");
  const older = olderThan(end.items, whole)!;
  assert.equal(older.pages.length, 3);
  const pages = await Promise.all(older.pages.map((name, n) => pageOf(id(2), n, name)));
  assert.deepEqual([...pages.flat(), ...older.items, ...end.items], whole);
  assert.equal(await pageOf(id(2), 0, "another name"), null);
});

test("what a chat gains is read on from where it was, and leaves the pages before it their names", async () => {
  const lines = long(400, 5000);
  write(id(3), lines);
  const before = olderThan(endOf(id(3)).items, await wholeOf(id(3)))!;
  appendFileSync(file(id(3)), turn(400, 10).map((l) => `${JSON.stringify(l)}\n`).join("") + '{"type":"user","uu');
  const whole = await wholeOf(id(3)), end = endOf(id(3));
  assert.equal(whole.at(-1)!.text, "answer 400");
  assert.equal(end.items.at(-1)!.text, "answer 400");
  assert.deepEqual(olderThan(end.items, whole)!.pages, before.pages);
});

test("a message sent again in new words takes the ones it replaced out, however far back they are", async () => {
  const lines = long(400, 5000), from = lines.findIndex((l) => (l.message as { content: unknown }).content === "ask 200");
  last = String(lines[from].parentUuid);
  lines.push(you("ask 200 again"), says("answer 200 again"));
  write(id(4), lines);
  const whole = await wholeOf(id(4)), end = endOf(id(4));
  assert.equal(whole.some((i) => i.text === "ask 200" || i.text === "answer 399"), false);
  assert.deepEqual(whole.slice(-3).map((i) => i.text), ["answer 199", "ask 200 again", "answer 200 again"]);
  assert.deepEqual(end.items, whole.slice(-end.items.length));
});

test("a picture and a long output are found by their call, wherever they are", async () => {
  const lines = long(1500, 5000), at = (n: number) => lines.findIndex((l) => JSON.stringify(l).includes(`"tool_use_id":"toolu_${n}"`));
  const shot = { type: "tool_result", tool_use_id: "toolu_2", content: [{ type: "image", source: { media_type: "image/png", data: "aGk=" } }] };
  (lines[at(2)].message as { content: unknown }).content = [shot];
  lines.splice(5, 0, { type: "api-request-blob", tools: "toolu_2 toolu_7" });
  write(id(5), lines);
  transcript.pathOf(id(5));
  assert.deepEqual(await transcript.shotOf(id(5), "toolu_2", 0), { media_type: "image/png", data: "aGk=" });
  assert.equal(await transcript.shotOf(id(5), "toolu_3", 0), null);
  for (const n of [0, 7, 700, 1499]) assert.equal((await transcript.resultOf(id(5), `toolu_${n}`))?.length, 5000);
  assert.equal(await transcript.resultOf(id(5), "toolu_none"), null);
});
