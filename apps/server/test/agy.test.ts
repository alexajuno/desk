import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root, dataDir = join(home, "data"), fakeBin = join(home, "bin");
mkdirSync(fakeBin, { recursive: true });

// Fake `agy` binary emitting the exact stream-json NDJSON protocol observed from agy CLI.
const fakeAgy = join(fakeBin, "agy");
writeFileSync(fakeAgy, `#!/usr/bin/env node
const { createInterface } = require("node:readline");
const args = process.argv.slice(2);
if (args[0] === "models") {
  process.stdout.write("\\r\\x1b[2K⠋ Fetching...\\rgemini-helium-high        Gemini Helium (High)\\ngemini-helium-xhigh       Gemini Helium (XHigh)\\ngemini-helium-medium      Gemini Helium (Medium)\\ngemini-helium-low         Gemini Helium (Low)\\ngemini-4-hydrogen-high    Gemini Hydrogen (High)\\n");
  process.exit(0);
}
if (args[0] === "usage") {
  process.stdout.write("Quota:\\nGemini Models  Weekly Limit Remaining  94%  2026-12-27 19:35 +07\\n");
  process.exit(0);
}
const convIdx = args.indexOf("--conversation");
const modelIdx = args.indexOf("--model");
const cid = convIdx >= 0 ? args[convIdx + 1] : "11111111-2222-3333-4444-555555555555";
const model = modelIdx >= 0 ? args[modelIdx + 1] : "gemini-helium-high";
const emit = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
emit({ event: "init", conversation_id: cid, init: { model, cwd: process.cwd() } });
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.event !== "user") {
    emit({ event: "result", result: { conversation_id: cid, status: "ERROR", error: "bad event" } });
    return;
  }
  const text = String(msg.message?.content ?? "");
  emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 0, state: "DONE", step_type: "user_input" } });
  if (text.includes("use tool")) {
    emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 1, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "echo hi" } } } });
    emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "echo hi" }, output: "Command exited with code 0.\\n\\nCommand output:\\nhi\\n" } } });
  }
  emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 2, state: "ACTIVE", step_type: "agent_response", text_delta: "Echo(" + model + "): " } });
  emit({ event: "step_update", step_update: { conversation_id: cid, step_index: 2, state: "DONE", step_type: "agent_response", text_delta: text, usage: { input_tokens: 1000, output_tokens: 20, cache_read_tokens: 500 } } });
  emit({ event: "result", result: { conversation_id: cid, status: "SUCCESS", response: "ok", usage: { input_tokens: 1000, output_tokens: 20, cache_read_tokens: 500 } } });
});
`, "utf8");
chmodSync(fakeAgy, 0o755);

Object.assign(process.env, { HOME: home, DESK_DATA: dataDir, DESK_ENV: "test", XDG_RUNTIME_DIR: home, PATH: `${fakeBin}:${process.env.PATH}` });
const agy = await import("../src/agy.ts");
const transcript = await import("../src/transcript.ts");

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

  // Non-TTY (piped) output separates columns with a single tab.
  const piped = agy.parseAgyModels("gemini-helium-high\tGemini Helium (High)\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)\n");
  assert.equal(piped.length, 2);
  assert.equal(piped[0].value, "agy:gemini-helium");
  assert.equal(piped[1].value, "agy:gemini-4-hydrogen");
});

test("parseAgyUsage converts remaining percent to used percent", () => {
  const quotas = agy.parseAgyUsage("\r⠋ Fetching usage...\rQuota:\nGemini Models  Weekly Limit Remaining  94%  2026-12-27 19:35 +07\n");
  assert.deepEqual(quotas, [
    { group: "Gemini Models", label: "Weekly Limit", remaining: 94, used: 6, resets: "2026-12-27 19:35 +07" },
  ]);
  const piped = agy.parseAgyUsage("Gemini Models\tWeekly Limit Remaining\t94%\t2026-12-27T12:35:27Z\n");
  assert.deepEqual(piped, [
    { group: "Gemini Models", label: "Weekly Limit", remaining: 94, used: 6, resets: "2026-12-27T12:35:27Z" },
  ]);
});

test("mapToolCall maps agy tools to desk-compatible tool names", () => {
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
    const [items] = transcript.items(sessionId);
    assert.ok(items.some((i) => i.t === "you" && i.text === "please use tool"));
    assert.ok(items.some((i) => i.t === "tool" && i.name === "Bash" && i.command === "echo hi"));
    assert.ok(items.some((i) => i.t === "result" && !i.error && i.text?.includes("hi")));
    assert.ok(items.some((i) => i.t === "text" && i.text?.includes("Echo(gemini-helium-low): please use tool")));
    assert.equal(transcript.isAgy(sessionId), true);
    assert.equal(transcript.agyConversationOf(sessionId), "11111111-2222-3333-4444-555555555555");

    const ctx = await callSocket<{ tokens: number }>(socket, "GET", `/sessions/${sessionId}/context`);
    assert.equal(ctx.tokens, 1500);

    // Switch model + effort and send a second turn.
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
