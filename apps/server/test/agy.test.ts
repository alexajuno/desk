import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket, WebSocketServer } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, dataDir = join(home, "data"), fakeBin = join(home, "bin");
mkdirSync(fakeBin, { recursive: true });

const fakeAgy = join(fakeBin, "agy");
writeFileSync(fakeAgy, `#!/usr/bin/env node
const { createInterface } = require("node:readline");
const args = process.argv.slice(2);
if (args[0] === "models") {
  process.stdout.write("\\r\\x1b[2K⠋ Fetching...\\rgemini-helium-high        Gemini Helium (High)\\ngemini-helium-xhigh       Gemini Helium (XHigh)\\ngemini-helium-medium      Gemini Helium (Medium)\\ngemini-helium-low         Gemini Helium (Low)\\ngemini-4-hydrogen-high    Gemini Hydrogen (High)\\n");
  process.exit(0);
}
const convIdx = args.indexOf("--conversation");
const modelIdx = args.indexOf("--model");
const cid = convIdx >= 0 ? args[convIdx + 1] : "11111111-2222-3333-4444-555555555555";
const model = modelIdx >= 0 ? args[modelIdx + 1] : "gemini-helium-high";
const emit = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
emit({ event: "init", conversation_id: cid, init: { model, cwd: process.cwd() } });
const fs = require("node:fs"), path = require("node:path");
let turns = 0;
const step = (o) => emit({ event: "step_update", step_update: { conversation_id: cid, ...o } });
const tool = (step_index, name, parameters, rest) => {
  step({ step_index, state: "ACTIVE", step_type: "tool", tool_name: name, tool_info: { name, parameters } });
  step({ step_index, state: "DONE", step_type: "tool", tool_name: name, tool_info: { name, parameters, ...rest } });
};
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.event !== "user") {
    emit({ event: "result", result: { conversation_id: cid, status: "ERROR", error: "bad event" } });
    return;
  }
  const text = String(msg.message?.content ?? "");
  turns++;
  step({ step_index: 0, state: "DONE", step_type: "user_input" });
  if (text === "hang") return;
  if (text === "slow") return void setTimeout(() => emit({ event: "result", result: { conversation_id: cid, status: "SUCCESS", response: "ok", usage: {} } }), 300);
  if (text === "die") {
    process.stderr.write("out of memory\\n");
    process.exit(7);
  }
  if (text === "quota") {
    emit({ event: "result", result: { conversation_id: cid, status: "ERROR", error: "Individual quota reached. Resets in 1h30m0s." } });
    setTimeout(() => process.exit(3), 100);
    return;
  }
  if (text === "edit") {
    const file = path.join(process.cwd(), "edited.txt");
    fs.writeFileSync(file, "one\\ntwo\\nTHREE\\nfour\\n");
    tool(10, "replace_file_content", { TargetFile: file, TargetContent: "two\\nthree\\n", ReplacementContent: "two\\nTHREE\\n" }, { output: "done" });
    tool(11, "view_file", { AbsolutePath: "/missing" }, { error: { type: "not_found", message: "no such file" } });
  }
  if (text.includes("use tool")) {
    emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 1, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "echo hi" } } } });
    emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "echo hi" }, output: "Command exited with code 0.\\n\\nCommand output:\\nhi\\n" } } });
  }
  emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 2, state: "ACTIVE", step_type: "agent_response", text_delta: "Echo(" + model + "): " } });
  emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 2, state: "DONE", step_type: "agent_response", text_delta: text, usage: { input_tokens: 1000, output_tokens: 20, cache_read_tokens: 500 } } });
  emit({ event: "result", result: { conversation_id: cid, status: "SUCCESS", response: "ok", usage: { input_tokens: 1000 * turns, output_tokens: 20 * turns, cache_read_tokens: 500 * turns } } });
});
`, "utf8");
chmodSync(fakeAgy, 0o755);

Object.assign(process.env, { HOME: home, REIN_DATA: dataDir, REIN_ENV: "test", XDG_RUNTIME_DIR: home, PATH: `${fakeBin}:${process.env.PATH}` });
const agy = await import("../src/agy.ts");
const transcript = await import("../src/transcript.ts");
const { endOf } = await import("../src/conversation.ts");

after(() => r.drop());

test("parseAgyModels strips spinner escapes and groups families by effort", () => {
  const models = agy.parseAgyModels(
    "\r\x1b[2K\u280b Fetching...\rgemini-helium-high        Gemini Helium (High)\n"
    + "gemini-helium-xhigh       Gemini Helium (XHigh)\n"
    + "gemini-helium-medium      Gemini Helium (Medium)\n"
    + "gemini-helium-low         Gemini Helium (Low)\n"
    + "gemini-4-hydrogen-high    Gemini Hydrogen (High)\n"
    + "custom-plain              Custom Plain\n",
  );
  assert.equal(models.length, 3);
  assert.equal(models[0].value, "agy:gemini-helium");
  assert.equal(models[0].name, "Gemini Helium");
  assert.deepEqual(models[0].efforts, ["low", "medium", "high", "xhigh"]);
  assert.equal(models[0].effort, "high");
  assert.equal(models[0].variants.xhigh, "gemini-helium-xhigh");
  assert.equal(models[2].value, "agy:custom-plain");
  assert.deepEqual(models[2].efforts, []);

  assert.equal(agy.resolveCliModel("agy:gemini-helium", "medium", models), "gemini-helium-medium");
  assert.equal(agy.resolveCliModel("agy:gemini-helium-low", undefined, models), "gemini-helium-low");
  assert.deepEqual(agy.splitCliModel("gemini-4-hydrogen-xhigh"), { model: "agy:gemini-4-hydrogen", effort: "xhigh" });

  const piped = agy.parseAgyModels("gemini-helium-high\tGemini Helium (High)\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)\n");
  assert.equal(piped.length, 2);
  assert.equal(piped[0].value, "agy:gemini-helium");
  assert.equal(piped[1].value, "agy:gemini-4-hydrogen");
});

test("mapToolCall maps agy tools to rein-compatible tool names", () => {
  assert.deepEqual(agy.mapToolCall("run_command", { CommandLine: "ls -la", toolSummary: "List files" }), {
    name: "Bash",
    input: { command: "ls -la", description: "List files" },
  });
  assert.deepEqual(agy.mapToolCall("view_file", { Path: "/tmp/a.ts" }), {
    name: "Read",
    input: { file_path: "/tmp/a.ts" },
  });
  assert.deepEqual(agy.mapToolCall("grep_search", { Query: "foo", SearchPath: "/tmp" }), {
    name: "Grep",
    input: { pattern: "foo", path: "/tmp" },
  });
  assert.deepEqual(agy.mapToolCall("custom_tool", { x: 1 }), { name: "custom_tool", input: { x: 1 } });
});

function callSocket<T>(socket: string, method: string, path: string, body?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest({ socketPath: socket, path, method, headers: data ? { "content-type": "application/json" } : {} }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        if ((res.statusCode ?? 500) >= 400) reject(new Error(`${res.statusCode}: ${text}`));
        else resolve(text ? JSON.parse(text) : (null as T));
      });
    });
    req.on("error", reject);
    req.end(data);
  });
}

test("agyhost streams turns, maps tools, records transcripts, and switches models", async () => {
  const socket = join(home, "agyhost-test.sock");
  const hostPath = join(import.meta.dirname, "../src/agyhost.ts");
  const proc = spawn(process.execPath, [hostPath, "--socket", socket, "--data", dataDir], {
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let hostErr = "";
  proc.stderr.on("data", (c) => (hostErr += c.toString("utf8")));
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try {
        await callSocket(socket, "GET", "/version");
        ready = true;
        break;
      } catch {
        await sleep(50);
      }
    }
    assert.equal(ready, true, "agyhost should listen on socket");

    const sessionId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    await callSocket(socket, "POST", "/sessions", {
      id: sessionId,
      cwd: home,
      model: "agy:gemini-helium",
      effort: "low",
      message: "please use tool",
    });

    const events: Record<string, any>[] = [];
    const ws = new WebSocket(`ws+unix://${socket}:/sessions/${sessionId}/events`);
    await new Promise<void>((resolve, reject) => {
      ws.on("error", reject);
      ws.on("message", (data) => {
        const e = JSON.parse(data.toString()) as Record<string, any>;
        events.push(e);
        if (e.type === "working" && e.working === false && events.some((x) => x.type === "message")) resolve();
      });
      setTimeout(() => reject(new Error(`timed out waiting for agyhost turn; events=${JSON.stringify(events)}; stderr=${hostErr}`)), 5000).unref();
    });
    ws.close();

    assert.ok(events.some((e) => e.type === "stream" && e.kind === "text" && e.text.includes("gemini-helium-low")));
    const { items } = endOf(sessionId);
    assert.ok(items.some((i) => i.t === "you" && i.text === "please use tool"));
    assert.ok(items.some((i) => i.t === "tool" && i.name === "Bash" && i.command === "echo hi"));
    assert.ok(items.some((i) => i.t === "result" && !i.error && i.text?.includes("hi")));
    assert.ok(items.some((i) => i.t === "text" && i.text?.includes("Echo(gemini-helium-low): please use tool")));
    assert.equal(transcript.isAgy(sessionId), true);
    assert.equal(transcript.agyConversationOf(sessionId), "11111111-2222-3333-4444-555555555555");

    const ctx = await callSocket<{ tokens: number }>(socket, "GET", `/sessions/${sessionId}/context`);
    assert.equal(ctx.tokens, 1500);

    await callSocket(socket, "POST", `/sessions/${sessionId}/settings`, { model: "agy:gemini-4-hydrogen", effort: "high" });
    const runs = await callSocket<{ runs: { model: string; effort: string } }>(socket, "GET", `/sessions/${sessionId}/runs`);
    assert.deepEqual(runs.runs, { model: "agy:gemini-4-hydrogen", effort: "high" });

    await callSocket(socket, "POST", `/sessions/${sessionId}/send`, { content: "second turn" });
    const events2: Record<string, any>[] = [];
    const ws2 = new WebSocket(`ws+unix://${socket}:/sessions/${sessionId}/events`);
    await new Promise<void>((resolve, reject) => {
      ws2.on("error", reject);
      ws2.on("message", (data) => {
        const e = JSON.parse(data.toString()) as Record<string, any>;
        events2.push(e);
        if (e.type === "working" && e.working === false && events2.some((x) => x.type === "message")) resolve();
      });
      setTimeout(() => reject(new Error(`timed out on second turn; events=${JSON.stringify(events2)}`)), 5000).unref();
    });
    ws2.close();

    assert.ok(events2.some((e) => e.type === "stream" && e.kind === "text" && e.text.includes("gemini-4-hydrogen-high")));
    await callSocket(socket, "POST", `/sessions/${sessionId}/close`, {});
  } finally {
    proc.kill("SIGTERM");
  }
});

test("fileChange places each replacement by the file as it now stands", () => {
  const now = "a\nB\nb2\nc\nd\nE\n";
  assert.deepEqual(agy.fileChange("multi_replace_file_content", {
    TargetFile: "/f",
    ReplacementChunks: [
      { TargetContent: "b\n", ReplacementContent: "B\nb2\n", StartLine: 2 },
      { TargetContent: "e\n", ReplacementContent: "E\n", StartLine: 5 },
    ],
  }, now), {
    filePath: "/f",
    structuredPatch: [
      { oldStart: 2, newStart: 2, lines: ["-b", "+B", "+b2"] },
      { oldStart: 5, newStart: 6, lines: ["-e", "+E"] },
    ],
  });
  assert.deepEqual(agy.fileChange("write_to_file", { TargetFile: "/f", CodeContent: "x\n" }, "x\n"), { filePath: "/f", type: "create", content: "x\n" });
  assert.equal(agy.fileChange("run_command", { CommandLine: "ls" }, null), null);
});

test("quotaReset reads how long the quota takes to come back", () => {
  assert.equal(agy.quotaReset("Resets in 1h2m3s.", 0), 3_723_000);
  assert.equal(agy.quotaReset("Resets in 45m", 0), 2_700_000);
  assert.equal(agy.quotaReset("Resets in a while", 0), null);
  assert.equal(agy.quotaReset("bad request", 0), null);
});

async function until<T>(look: () => T | Promise<T>, what: string): Promise<NonNullable<T>> {
  for (let i = 0; i < 200; i++) {
    const found = await look();
    if (found) return found;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${what}`);
}

test("agyhost keeps a session whole through errors, deaths, moves and messages sent at once", async () => {
  const socket = join(home, "agyhost-faults.sock");
  const proc = spawn(process.execPath, [join(import.meta.dirname, "../src/agyhost.ts"), "--socket", socket, "--data", dataDir], { env: process.env, stdio: "ignore" });
  const id = "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", other = "cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee";
  const idle = async (session: string) => !(await callSocket<{ id: string; working: boolean }[]>(socket, "GET", "/sessions")).find((row) => row.id === session)?.working;
  const texts = (session: string) => endOf(session).items.filter((i) => i.t === "text").map((i) => i.text ?? "");
  const says = (session: string, part: string) => until(() => texts(session).find((text) => text.includes(part)), part);
  const say = (session: string, content: string, rest = {}) => callSocket(socket, "POST", `/sessions/${session}/send`, { content, ...rest });
  try {
    await until(() => callSocket(socket, "GET", "/version").catch(() => null), "the host");
    await callSocket(socket, "POST", "/sessions", { id, cwd: home, model: "agy:gemini-helium", effort: "low", message: "edit" });
    await says(id, ": edit");
    const { items } = endOf(id);
    const edited = items.find((i) => i.t === "result" && i.patch);
    assert.deepEqual(edited?.patch?.hunks[0].lines, [[" ", 2, 2, "two"], ["-", 3, null, "three"], ["+", null, 3, "THREE"]]);
    assert.ok(items.some((i) => i.t === "result" && i.error && i.text?.includes("no such file")));

    await until(() => idle(id), "the first turn's end");
    await say(id, "second");
    await says(id, ": second");
    assert.equal((await callSocket<{ tokens: number }>(socket, "GET", `/sessions/${id}/context`)).tokens, 1500);

    await until(() => idle(id), "the second turn's end");
    await say(id, "quota");
    await says(id, "Individual quota reached");
    await say(id, "after the quota");
    await says(id, ": after the quota");

    await until(() => idle(id), "the turn after the quota");
    const moved = join(home, "moved");
    mkdirSync(moved, { recursive: true });
    await callSocket(socket, "POST", `/sessions/${id}/move`, { cwd: moved });
    await say(id, "after the move");
    await says(id, ": after the move");
    assert.ok(texts(id).some((text) => text.includes(": second")));

    await until(() => idle(id), "the turn after the move");
    await say(id, "hang");
    await say(id, "waits its turn");
    await say(id, "goes first", { priority: "now" });
    await says(id, ": waits its turn");
    const said = texts(id);
    assert.ok(said.findIndex((text) => text.includes(": goes first")) < said.findIndex((text) => text.includes(": waits its turn")));
    assert.ok(said.some((text) => text.includes(": goes first")));

    await callSocket(socket, "POST", "/sessions", { id: other, cwd: home, model: "agy:gemini-helium", effort: "low", message: "die" });
    await says(other, "exit code 7");
    assert.equal(texts(other).filter((text) => text.includes("out of memory")).length, 1);
    await callSocket(socket, "GET", "/version");
  } finally {
    proc.kill("SIGTERM");
  }
});

test("a move an agy session asks for in its turn goes on in the new folder as one turn", async () => {
  const socket = join(home, "agyhost-moves.sock"), id = "dddddddd-bbbb-cccc-dddd-eeeeeeeeeeee", moved = join(home, "moved-on");
  const states: { id: string; open: boolean; working: boolean; replied: number | null }[] = [];
  const rein = new WebSocketServer({ port: 0 });
  rein.on("connection", (ws) => ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    if (m.type === "session") states.push(m);
  }));
  const proc = spawn(process.execPath, [join(import.meta.dirname, "../src/agyhost.ts"), "--socket", socket, "--data", dataDir, "--rein", `http://127.0.0.1:${(rein.address() as { port: number }).port}`],
    { env: process.env, stdio: "ignore" });
  try {
    await until(() => rein.clients.size, "the host");
    mkdirSync(moved);
    await callSocket(socket, "POST", "/sessions", { id, cwd: home, model: "agy:gemini-helium", effort: "low", message: "slow" });
    await callSocket(socket, "POST", `/sessions/${id}/move`, { cwd: moved });
    await callSocket(socket, "POST", `/sessions/${id}/send`, { content: "<rein-push>moved</rein-push>" });
    await until(() => states.at(-1)?.working === false && states.at(-1)?.replied, "the turn's end");
    const [row] = await callSocket<{ cwd: string }[]>(socket, "GET", "/sessions");
    assert.equal(row.cwd, moved);
    assert.deepEqual(states.map((s) => s.working).filter((w, i, all) => w !== (all[i - 1] ?? false)), [true, false]);
    assert.equal(states.some((s) => !s.open || (s.working && s.replied !== null)), false);
    const { items } = endOf(id);
    assert.ok(items.some((i) => i.t === "text" && i.text?.includes("moved</rein-push>")));
    assert.equal(items.some((i) => i.t === "text" && i.text?.includes("stopped before it finished")), false);
  } finally {
    proc.kill("SIGTERM");
    rein.close();
  }
});
