import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { TestRepo } from "./repo.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", PORT: "8799", XDG_RUNTIME_DIR: home });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), turns = await import("../src/turns.ts");
const journal = await import("../src/journal.ts"), rootruns = await import("../src/rootruns.ts");
await db.open();
await chats.readIn();
after(async () => {
  await db.close();
  r.drop();
});

const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
const say = async (o: object) => {
  ws.emit("message", JSON.stringify(o));
  await sleep(50);
};
turns.connect(ws as unknown as WebSocket);
await say({ type: "hello", version: "v", sessions: [] });

const chat = async (working = true) => {
  const c = await chats.newChat();
  Object.assign(c, { bare: true });
  await chats.save(c);
  await say({ type: "session", id: c.session, open: true, working, prompted: Date.now(), replied: null, ended: null, tasks: 0 });
  return c.session!;
};

const HOST = "/user.slice/user@1000.service/agents.slice/desk-host-8799-1.scope";
let cursor = 0;
const record = (message: string, more: object = {}) =>
  JSON.stringify({ __CURSOR: `c${++cursor}`, __REALTIME_TIMESTAMP: String(Date.now() * 1000), _PID: "2000000000", _SYSTEMD_CGROUP: HOST, MESSAGE: message, ...more });
const ran = (command: string, more: object = {}) => record(`    ann : PWD=/srv/app ; USER=root ; COMMAND=${command}`, more);
const commands = async (session: string) => (await rootruns.of(session)).map((row) => row.command);

async function running<T>(session: string | null, inside: (pid: number) => Promise<T>): Promise<T> {
  const script = join(home, "sudo");
  writeFileSync(script, "#!/usr/bin/bash\necho $$\nread -r _\n");
  chmodSync(script, 0o755);
  const shell = spawn("/usr/bin/bash", ["-c", '"$0"; :', script], { env: { PATH: process.env.PATH, ...(session ? { CLAUDE_CODE_SESSION_ID: session } : {}) } });
  const pid = await new Promise<number>((done) => shell.stdout.once("data", (d) => done(Number(d))));
  try {
    return await inside(pid);
  } finally {
    shell.stdin.end();
  }
}

function transcribed(session: string, from: number, to: number | null) {
  const dir = join(home, ".claude", "projects", "-srv-app");
  mkdirSync(dir, { recursive: true });
  const at = (ms: number) => new Date(ms).toISOString();
  writeFileSync(join(dir, `${session}.jsonl`), [
    { type: "assistant", uuid: "u1", timestamp: at(from), message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "make" } }] } },
    ...(to === null ? [] : [{ type: "user", uuid: "u2", timestamp: at(to), message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "" }] } }]),
  ].map((e) => `${JSON.stringify(e)}\n`).join(""));
}

test("a plain sudo goes to the chat whose process started it", async () => {
  const session = await chat();
  await running(session, async (pid) => journal.read([ran("/usr/bin/pacman -S --needed sqlc", { _PID: String(pid) })]));
  const [row, ...more] = await rootruns.of(session);
  assert.equal(more.length, 0);
  assert.deepEqual([row.user, row.command, row.exit], ["root", "/usr/bin/pacman -S --needed sqlc", null]);
});

test("once the process is gone, it goes to the one chat whose command ran then", async () => {
  const one = await chat(), two = await chat(), now = Date.now();
  transcribed(one, now - 2000, now + 2000);
  transcribed(two, now - 9000, now - 8000);
  await journal.read([ran("/usr/bin/true")]);
  assert.deepEqual([await commands(one), await commands(two)], [["/usr/bin/true"], []]);
  transcribed(two, now - 2000, null);
  await journal.read([ran("/usr/bin/false")]);
  assert.deepEqual([await commands(one), await commands(two)], [["/usr/bin/true"], []]);
  transcribed(one, now - 9000, now - 8000);
  await journal.read([ran("/usr/bin/id")]);
  assert.deepEqual(await commands(two), ["/usr/bin/id"]);
});

test("a sudo that ran nothing, or is not this desk's agents', makes no row", async () => {
  const session = await chat();
  await running(session, async (pid) => {
    const by = { _PID: String(pid) };
    await journal.read([
      record("    ann : a password is required ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/true", by),
      record("    ann : 3 incorrect password attempts ; TTY=pts/1 ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/true", by),
      record("    ann : user NOT in sudoers ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/true", by),
      record("    ann : command not allowed ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/true", by),
      record("pam_unix(sudo:session): session opened for user root(uid=0) by ann(uid=1000)", by),
      record("    ann : PWD=/srv ; USER=root ; COMMAND=validate", by),
      ran("/usr/bin/true", { ...by, _SYSTEMD_CGROUP: "/user.slice/app.slice/desk-sudo-abcdefghij_1.scope" }),
      ran("/usr/bin/true", { ...by, _SYSTEMD_CGROUP: "/user.slice/app.slice/desk-host-8790-1.scope" }),
      ran("/usr/bin/true", { ...by, _SYSTEMD_CGROUP: "/user.slice/app.slice/kitty-1-1.scope" }),
      "not json",
    ]);
  });
  assert.deepEqual(await commands(session), []);
});

test("a long command sudo split comes back whole", async () => {
  const session = await chat();
  await running(session, async (pid) => {
    const by = { _PID: String(pid) };
    await journal.read([
      record("    ann : TTY=pts/1 ; PWD=/srv/app ; USER=postgres ; COMMAND=/usr/bin/psql -c", by),
      record("    ann : (command continued) 'select 1'", by),
    ]);
  });
  const [row] = await rootruns.of(session);
  assert.deepEqual([row.user, row.command], ["postgres", "/usr/bin/psql -c 'select 1'"]);
});

test("a teammate's sudo goes to the teammate's chat", async () => {
  const lead = await chat(), mate = await chat();
  await running(mate, async (pid) => journal.read([ran("/usr/bin/true", { _PID: String(pid) })]));
  assert.deepEqual([await commands(lead), await commands(mate)], [[], ["/usr/bin/true"]]);
});

test("desk keeps its place in the journal", async () => {
  await journal.read([record("pam_unix(sudo:session): session closed for user root")]);
  assert.equal((await db.sql().query<{ value: string }>("select value from meta where name = 'journal cursor'")).rows[0].value, `c${cursor}`);
});

test("a command no chat can be told for is left out", async () => {
  const session = await chat(false);
  transcribed(session, Date.now() - 60_000, Date.now() - 50_000);
  await running(null, async (pid) => journal.read([ran("/usr/bin/true", { _PID: String(pid) })]));
  assert.deepEqual(await commands(session), []);
});
