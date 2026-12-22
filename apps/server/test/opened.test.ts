import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), opened = await import("../src/opened.ts");
type Opening = import("../src/touched.ts").Opening;
const transcripts = join(home, ".claude", "projects", "chat");
mkdirSync(transcripts, { recursive: true });
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const NOW = Math.floor(Date.now() / 1000) - 30, BEFORE = NOW - 60;
const nothing = async () => [];

async function chat(more: Partial<import("../src/chats.ts").Chat> = {}) {
  const c = await chats.newChat();
  Object.assign(c, more);
  await chats.save(c);
  writeFileSync(join(transcripts, `${c.session}.jsonl`), "");
  return c;
}

let n = 0;
function ran(path: string, calls: { command: string; out: string; at?: number; cwd?: string }[]) {
  mkdirSync(join(path, ".."), { recursive: true });
  const lines = calls.flatMap(({ command, out, at = NOW, cwd = home }) => {
    const id = `toolu_${++n}`, timestamp = new Date(at * 1000).toISOString();
    return [
      { type: "assistant", timestamp, cwd, message: { content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } },
      { type: "user", timestamp, cwd, message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: out }] }] } },
    ];
  });
  writeFileSync(path, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
}
const main = (session: string) => join(transcripts, `${session}.jsonl`);
const subagent = (session: string, agent: string) => join(transcripts, session, "subagents", `agent-${agent}.jsonl`);
const threadsOf = (id: string) => chats.found(id)!.threads ?? [];

test("a pull request a subagent opened is followed by the chat that started it", async () => {
  const lead = await chat();
  ran(main(lead.session), [{ command: "git log -1", out: "abc" }]);
  ran(subagent(lead.session, "a1"), [{ command: "cd ~/projects/api && gh pr create --draft --fill", out: "https://github.com/Qikify/genai-api/pull/901\n" }]);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, nothing), ["github:qikify:genai-api:901"]);
  assert.deepEqual(threadsOf(lead.id), ["github:qikify:genai-api:901"]);
});

test("one a teammate opened is followed by its lead, not by the teammate", async () => {
  const lead = await chat(), mate = await chat({ lead: lead.id, teammate: "mate" });
  ran(main(mate.session), [{ command: "gh pr create --title x --body y", out: "Creating pull request for feat/x into dev in qikify/genai-web\n\nhttps://github.com/qikify/genai-web/pull/77\n" }]);
  await opened.followOpened(mate.session, BEFORE, nothing);
  assert.deepEqual(threadsOf(lead.id), ["github:qikify:genai-web:77"]);
  assert.deepEqual(threadsOf(mate.id), []);
});

test("one whose link the command cut off is asked of GitHub, by the folder the command went to and its flags", async () => {
  const lead = await chat(), mate = await chat({ lead: lead.id, teammate: "redis" }), asked: Opening[] = [];
  ran(main(mate.session), [{ command: "cd ~/projects/api/.claude/worktrees/redis && gh pr create --draft --head fix/redis -R qikify/genai-api --body-file /tmp/b.md 2>&1 | tail -2",
    out: "  - It misses changes made before it starts, so read the pull request once it is running.\n  - See `gh event listen --help` for other event types.", cwd: "/elsewhere" }]);
  const lookup = async (call: Opening) => (asked.push(call), ["https://github.com/qikify/genai-api/pull/1044"]);
  assert.deepEqual(await opened.followOpened(mate.session, BEFORE, lookup), ["github:qikify:genai-api:1044"]);
  assert.deepEqual(asked.map((c) => [c.dir, c.stack, c.head, c.repo]), [[join(home, "projects/api/.claude/worktrees/redis"), false, "fix/redis", "qikify/genai-api"]]);
  assert.deepEqual(threadsOf(lead.id), ["github:qikify:genai-api:1044"]);
});

test("a stack sent to the background follows every pull request of the stack", async () => {
  const lead = await chat();
  ran(main(lead.session), [{ command: "gh stack submit --auto 2>&1 | tail -15", out: "Command was moved to the background (ID: bisracbcc) after running for 10s.", cwd: "/w/stack" }]);
  const lookup = async (call: Opening) => (call.stack && call.dir === "/w/stack" ? [1050, 1051, 1052].map((k) => `https://github.com/qikify/genai-api/pull/${k}`) : []);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, lookup), ["github:qikify:genai-api:1050", "github:qikify:genai-api:1051", "github:qikify:genai-api:1052"]);
});

test("one GitHub does not have yet is asked again when a later turn ends", async () => {
  const lead = await chat();
  ran(main(lead.session), [{ command: "git push -u origin feat/y && gh pr create --fill", out: "Command was moved to the background (ID: b1) after running for 10s." }]);
  let ready = false;
  const lookup = async () => (ready ? ["https://github.com/qikify/genai-api/pull/907"] : []);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, lookup), []);
  ready = true;
  assert.deepEqual(await opened.followOpened(lead.session, NOW + 60, lookup), ["github:qikify:genai-api:907"]);
});

test("one another chat follows stays with it", async () => {
  const other = await chat(), lead = await chat();
  await chats.follow(other.id, "github:qikify:genai-api:902");
  ran(subagent(lead.session, "b1"), [{ command: "gh pr create --fill", out: "https://github.com/qikify/genai-api/pull/902" }]);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, nothing), []);
  assert.deepEqual(threadsOf(other.id), ["github:qikify:genai-api:902"]);
  assert.deepEqual(threadsOf(lead.id), []);
});

test("one opened before the turns looked at, as one the chat let go of since, is left alone", async () => {
  const lead = await chat();
  ran(subagent(lead.session, "c1"), [
    { command: "gh pr create --fill", out: "https://github.com/qikify/genai-api/pull/903", at: NOW - 3600 },
    { command: "gh pr create --fill", out: "https://github.com/qikify/genai-api/pull/904" },
  ]);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, nothing), ["github:qikify:genai-api:904"]);
});

test("a command that only reads a pull request, or names gh pr create in quotes, opens none", async () => {
  const lead = await chat(), asked: Opening[] = [];
  ran(subagent(lead.session, "d1"), [
    { command: "gh pr view 905 --json url -q .url", out: "https://github.com/qikify/genai-api/pull/905" },
    { command: "grep -rl 'gh pr create' ~/.claude/projects", out: "https://github.com/qikify/genai-api/pull/908" },
    { command: "python3 -c \"print('gh stack submit')\"", out: "" },
  ]);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, async (call) => (asked.push(call), [])), []);
  assert.deepEqual(asked, []);
});

test("one whose branch had a pull request already, as gh says, is that one", async () => {
  const lead = await chat();
  ran(subagent(lead.session, "e1"), [{ command: "gh pr create --fill", out: "a pull request for branch \"feat/x\" into branch \"dev\" already exists:\nhttps://github.com/qikify/genai-api/pull/906" }]);
  assert.deepEqual(await opened.followOpened(lead.session, BEFORE, nothing), ["github:qikify:genai-api:906"]);
});
