import assert from "node:assert/strict";
import { test } from "node:test";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { nothing, take, tasksOf } from "../src/streamed.ts";

const call = { task_id: "kh70urua2", task_type: "mcp_task", description: "slow/wait" };
const listed = { type: "system", subtype: "background_tasks_changed", tasks: [call] };
const started = { type: "system", subtype: "task_started", tool_use_id: "toolu_1", ...call };
const ended = { type: "result", subtype: "success" };
const after = (...messages: object[]) => {
  const s = nothing();
  for (const m of messages) take(s, m as SDKMessage, () => {});
  return tasksOf(s);
};

test("an MCP call moved to the background outlives its turn, whichever event tells of it first", () => {
  for (const events of [[listed, started], [started, listed]]) {
    const [task, ...others] = after(...events, ended);
    assert.equal(others.length, 0);
    assert.partialDeepStrictEqual(task, { id: "kh70urua2", tool: "toolu_1", kind: "mcp_task", description: "slow/wait", background: true });
  }
});

test("an MCP call moved to the background is gone once it ends", () => {
  assert.deepEqual(after(listed, started, ended, { type: "system", subtype: "task_notification", task_id: call.task_id, status: "completed" }), []);
  assert.deepEqual(after(listed, started, ended, { ...listed, tasks: [] }), []);
});

test("a subagent the turn waited on ends with it", () => {
  const agent = { type: "system", subtype: "task_started", task_id: "a1", task_type: "local_agent", description: "Count", is_backgrounded: false };
  assert.equal(after(agent).length, 1);
  assert.deepEqual(after(agent, ended), []);
});
