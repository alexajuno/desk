import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { TestRepo } from "./repo.ts";

const port = await new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => done(port));
  });
});
const r = new TestRepo(), home = r.root, url = `http://127.0.0.1:${port}`;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", PORT: String(port) });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), sudo = await import("../src/sudo.ts"), turns = await import("../src/turns.ts");
const rootruns = await import("../src/rootruns.ts");
await db.open();
await chats.readIn();
const app = await (await import("../src/app.ts")).create();
await app.listen({ port, host: "127.0.0.1" });
after(async () => {
  await app.close();
  await db.close();
  for (const dir of readdirSync(sudo.RUN).filter((name) => sudo.NAME.test(name)).map((name) => join(sudo.RUN, name)))
    if (existsSync(join(dir, "ask")) && readFileSync(join(dir, "ask"), "utf8").includes(JSON.stringify(home))) rmSync(dir, { recursive: true });
  r.drop();
});

const bin = join(home, "bin"), deaf = join(home, "deaf");
mkdirSync(bin);
writeFileSync(join(bin, "systemctl"), `#!/usr/bin/bash
[ ! -e "${deaf}" ] || { echo "Failed to connect to user scope bus via local transport: Connection refused" >&2; exit 1; }
exec /usr/bin/systemctl "$@"
`);
chmodSync(join(bin, "systemctl"), 0o755);

const { session } = await chats.newChat();
const until = async <T>(what: () => T | undefined | false): Promise<T> => {
  for (let i = 0; i < 500; i++) {
    const got = what();
    if (got) return got;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error("It never came.");
};

function desk(words: string[], as = session) {
  const child = spawn(join(import.meta.dirname, "../../../bin/sudo"), words, { cwd: home, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_CODE_SESSION_ID: as, DESK_URL: url } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { err += d; });
  return { child, ended: new Promise<{ code: number | null; out: string; err: string }>((done) => child.on("close", (code) => done({ code, out, err }))) };
}
const waits = (on = session) => sudo.asksOf(on).filter((a) => !a.input.ran);
const asked = (on = session) => until(() => waits(on).find((a) => !a.input.looking));
const looking = (on = session) => until(() => waits(on).find((a) => a.input.looking));
const data = (name: string) => join(home, "data", name);
const face = (look?: number, seen: "seen" | "away" | "survives" = "away", patience = "") => {
  rmSync(data("face"), { force: true });
  rmSync(data("looks"), { force: true });
  if (look !== undefined) writeFileSync(data("face"), `${look} ${seen} ${patience}\n`);
};
const looks = () => (existsSync(data("looks")) ? readFileSync(data("looks"), "utf8").trim().split("\n") : []);
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));
const settled = () => until(() => { const a = waits()[0]; return a && !a.input.checking && a.input.said ? a : undefined; });
const ranOf = (id: string) => sudo.asksOf(session).find((a) => a.id === id)?.input.ran;
const type = (id: string, password: string, origin = url) =>
  fetch(`${url}/api/live/${session}/sudo/${id}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ password }) });
const refuse = (id: string) => fetch(`${url}/api/live/${session}/sudo/${id}`, { method: "DELETE", headers: { Origin: url } });

test("the right password runs the exact command shown, and its output and exit code come back", async () => {
  const run = desk(["--why", "to test", "--", "bash", "-c", 'printf "<%s>" "$@"; pwd; echo err >&2; exit 3', "x", "a b", "-n", "it's", "two\nlines", ""]);
  const a = await asked();
  assert.equal(a.input.command, `bash -c 'printf "<%s>" "$@"; pwd; echo err >&2; exit 3' x 'a b' -n 'it'"'"'s' 'two\nlines' ''`);
  assert.equal(a.input.why, "to test");
  assert.equal(a.input.folder, "~");
  assert.ok((await turns.asking()).has(session));
  assert.equal((await type(a.id, "desk")).status, 200);
  const { code, out, err } = await run.ended;
  assert.equal(code, 3);
  assert.equal(out, `<a b><-n><it's><two\nlines><>${home}\nerr\n`);
  assert.equal(err, "desk sudo: ran as root, exit 3.\n");
  assert.deepEqual(waits(), []);
  assert.ok(!(await turns.asking()).has(session));
});

test("the card shows the output as it comes, then the exit code, and goes", async () => {
  const run = desk(["--", "bash", "-c", 'printf "one\\n\\e[31m1%%\\r2%%\\e[0m\\n"; sleep 1; echo three; exit 4']);
  const { id } = await asked();
  await type(id, "nope");
  await settled();
  await type(id, "desk");
  assert.equal((await until(() => { const ran = ranOf(id); return ran?.out ? ran : undefined; })).out, "one\n2%");
  assert.equal(ranOf(id)!.exit, null);
  assert.ok(!(await turns.asking()).has(session));
  assert.equal((await refuse(id)).status, 404);
  assert.equal((await type(id, "desk")).status, 404);
  assert.equal((await run.ended).code, 4);
  const { out, exit } = await until(() => { const ran = ranOf(id); return ran && ran.exit !== null ? ran : undefined; });
  assert.deepEqual({ out, exit }, { out: "one\n2%\nthree", exit: 4 });
  await until(() => !ranOf(id));
});

test("a long output shows its end", async () => {
  const run = desk(["--", "seq", "30000"]);
  const { id } = await asked();
  await type(id, "desk");
  await run.ended;
  const { out } = await until(() => { const ran = ranOf(id); return ran && ran.exit !== null ? ran : undefined; });
  assert.equal(out, Array.from({ length: 100 }, (_, i) => 29901 + i).join("\n"));
});

test("refusing runs nothing", async () => {
  face();
  const run = desk(["--", "echo", "ran"]);
  await refuse((await asked()).id);
  const { code, out, err } = await run.ended;
  assert.equal(code, 77);
  assert.equal(out, "");
  assert.match(err, /the user refused/);
});

test("a face runs the command with no password, and the row keeps its exit code", async () => {
  face(0.3, "seen");
  const run = desk(["--", "sh", "-c", "echo ran; exit 6"]);
  const { code, out, err } = await run.ended;
  assert.equal(code, 6);
  assert.equal(out, "ran\n");
  assert.equal(err, "desk sudo: ran as root, exit 6.\n");
  assert.deepEqual(waits(), []);
  const row = await (async () => {
    for (let i = 0; i < 100; i++) {
      const found = (await rootruns.of(session)).find((r) => r.command === "sh -c 'echo ran; exit 6'");
      if (found && found.exit !== null) return found;
      await later(20);
    }
  })();
  assert.deepEqual([row?.user, row?.exit], ["root", 6]);
});

test("the block says it looks, and finding nobody leaves the password, with no error", async () => {
  face(0.6);
  const run = desk(["--", "echo", "ran"]);
  const first = await looking();
  assert.equal(first.input.said, "");
  assert.ok(!(await turns.asking()).has(session));
  const { id, input } = await asked();
  assert.deepEqual([input.checking, input.said], [false, ""]);
  assert.ok((await turns.asking()).has(session));
  await type(id, "nope");
  assert.equal((await settled()).input.said, "Sorry, try again.");
  await type(id, "desk");
  assert.equal((await run.ended).out, "ran\n");
});

test("a password typed while it looks is held until sudo asks", async () => {
  face(0.8);
  const run = desk(["--", "echo", "ran"]);
  const { id } = await looking();
  assert.equal((await type(id, "desk")).status, 200);
  assert.deepEqual([waits()[0].input.looking, waits()[0].input.checking], [true, true]);
  assert.equal((await type(id, "desk")).status, 409);
  assert.equal((await run.ended).out, "ran\n");
});

test("refusing while it looks runs nothing, however late the face is seen", async () => {
  for (const seen of ["seen", "survives"] as const) {
    face(1, seen);
    const run = desk(["--", "touch", data(seen)]);
    const { id } = await looking();
    await later(500);
    assert.equal((await refuse(id)).status, 200);
    assert.equal((await run.ended).code, 77);
    await later(1500);
    assert.ok(!existsSync(data(seen)));
    if (seen === "survives") assert.deepEqual(looks(), ["saw"]);
  }
});

test("refusing while sudo checks the password runs nothing", async () => {
  face();
  const run = desk(["--", "touch", data("checked")]);
  const { id } = await asked();
  await type(id, "desk");
  assert.equal((await refuse(id)).status, 200);
  assert.equal((await run.ended).code, 77);
  await later(500);
  assert.ok(!existsSync(data("checked")));
});

test("an empty password line looks for the face again, and sends sudo nothing", async () => {
  face();
  const run = desk(["--", "echo", "ran"]);
  const { id } = await asked();
  face(0.2, "seen");
  assert.equal((await type(id, "")).status, 200);
  assert.equal((await run.ended).out, "ran\n");
});

test("sudo giving up on the password leaves the block up, and the next answer starts it again", async () => {
  for (const [patience, desks] of [["0.5", 60_000], ["", 500]] as const) {
    face(0, "away", patience);
    sudo.patience.prompt = desks;
    const run = desk(["--", "echo", "ran"]);
    const { id } = await asked();
    await later(1200);
    const [a] = waits();
    assert.deepEqual([a.id, a.input.looking, a.input.checking, a.input.said], [id, false, false, ""]);
    face();
    assert.equal((await type(id, "desk")).status, 200);
    assert.equal((await run.ended).out, "ran\n");
  }
  sudo.patience.prompt = 240_000;
});

test("only one command looks for the face at a time", async () => {
  face(0.6);
  const other = (await chats.newChat()).session!;
  const runs = [desk(["--", "echo", "one"]), desk(["--", "echo", "two"], other)];
  const [first, second] = [await asked(session), await asked(other)];
  const marks = looks().map((l) => l.split(" ")).sort((a, b) => Number(a[1]) - Number(b[1])).map(([what]) => what);
  assert.deepEqual(marks, ["look", "done", "look", "done"]);
  face();
  await type(first.id, "desk");
  await fetch(`${url}/api/live/${other}/sudo/${second.id}`, { method: "DELETE", headers: { Origin: url } });
  assert.deepEqual((await Promise.all(runs.map((r) => r.ended))).map((r) => r.code), [0, 77]);
});

test("a bus that does not answer for a while does not cut the command off", async () => {
  face();
  const run = desk(["--", "sh", "-c", "sleep 8; echo done"]);
  await type((await asked()).id, "desk");
  await later(1000);
  writeFileSync(deaf, "");
  await later(6000);
  rmSync(deaf);
  const { code, out } = await run.ended;
  assert.deepEqual([code, out], [0, "done\n"]);
});

test("a command whose scope is gone says it was cut off", async () => {
  face();
  const run = desk(["--", "sleep", "30"]);
  await type((await asked()).id, "desk");
  const unit = await (async () => {
    for (let i = 0; i < 100; i++) {
      for (const dir of readdirSync(sudo.RUN).filter((n) => sudo.NAME.test(n))) {
        const ask = join(sudo.RUN, dir, "ask");
        if (existsSync(ask) && readFileSync(ask, "utf8").includes(JSON.stringify(home)) && readFileSync(join(sudo.RUN, dir, "out"), "utf8").includes("desk-sudo:started")) return `${dir}_*.scope`;
      }
      await later(50);
    }
    throw new Error("It never started.");
  })();
  execFileSync("/usr/bin/systemctl", ["--user", "kill", "--signal=SIGKILL", unit]);
  const { code, err } = await run.ended;
  assert.equal(code, 1);
  assert.match(err, /cut off while it ran/);
});

test("a wrong password leaves the card up for another try, and so do three", async () => {
  const run = desk(["--", "echo", "ran"]);
  const { id } = await asked();
  for (const words of ["Sorry, try again.", "Sorry, try again.", "sudo: 3 incorrect password attempts"]) {
    assert.equal((await type(id, "nope")).status, 200);
    assert.equal((await type(id, "nope")).status, 409);
    assert.equal((await settled()).input.said, words);
  }
  await type(id, "desk");
  const { code, out, err } = await run.ended;
  assert.equal(code, 0);
  assert.equal(out, "ran\n");
  assert.ok(!err.includes("nope"));
});

test("what PAM prints before the command stays out of its output", async () => {
  const run = desk(["--", "sh", "-c", "echo ran; exit 5"]);
  const { id } = await asked();
  await type(id, "nope");
  await settled();
  await type(id, "desk");
  const { code, out } = await run.ended;
  assert.equal(code, 5);
  assert.equal(out, "ran\n");
});

test("a locked account is told from a wrong password", () => {
  const at = (...times: string[]) => `ajuno:\nWhen                Type  Source                                           Valid\n${times.map((t) => `2026-12-21 ${t} TTY   /dev/pts/2                                           V\n`).join("")}`;
  const until = (failures: string, now: string, conf = "# deny = 5\n") => sudo.lockedUntil(failures, conf, Date.parse(`2026-12-21T${now}`))?.until;
  assert.equal(until(at("23:26:45", "23:26:47", "23:27:17"), "23:30:00"), "23:37");
  assert.equal(until(at("23:26:45", "23:26:47", "23:27:17"), "23:38:00"), undefined);
  assert.equal(until(at("23:26:45", "23:26:47"), "23:27:00"), undefined);
  assert.equal(until(at("23:00:00", "23:01:00", "23:27:17"), "23:28:00"), undefined);
  assert.equal(until(at("23:26:45", "23:26:47", "23:27:17"), "23:28:00", "deny = 5\n"), undefined);
  assert.equal(until(at("23:26:45", "23:26:47", "23:27:17"), "23:38:00", "unlock_time = 900\n"), "23:42");
  assert.equal(until("ajuno:\n", "23:30:00"), undefined);
});

test("a command that is not installed says so", async () => {
  const run = desk(["--", "no-such-program"]);
  await type((await asked()).id, "desk");
  const { code, out } = await run.ended;
  assert.equal(code, 127);
  assert.match(out, /no-such-program: not found/);
});

test("the ask goes with the agent's command, however it ended", async () => {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    const run = desk(["--", "echo", "ran"]);
    await asked();
    run.child.kill(signal);
    await run.ended;
    await until(() => !waits().length);
  }
});

test("desk letting go, as it does to restart, has the ask come back as another", async () => {
  const run = desk(["--", "echo", "ran"]);
  const { id } = await asked();
  sudo.letGo();
  const next = await until(() => waits().find((a) => a.id !== id));
  assert.equal((await type(id, "desk")).status, 404);
  await type(next.id, "desk");
  assert.equal((await run.ended).out, "ran\n");
});

test("only desk's page on this laptop gives the password", async () => {
  const run = desk(["--", "echo", "ran"]);
  const { id } = await asked();
  assert.equal((await type(id, "desk", "http://evil.example")).status, 403);
  assert.equal((await fetch(`${url}/api/live/${session}/sudo/${id}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: "{}" })).status, 422);
  assert.equal((await type(id, "desk\nmore")).status, 422);
  assert.equal(waits()[0].input.checking, false);
  await refuse(id);
  await run.ended;
});

test("a teammate asks in its lead's chat", async () => {
  const lead = chats.agentChatOf(session)!, mate = await chats.newChat();
  Object.assign(mate, { lead: lead.id, teammate: "alpha" });
  await chats.save(mate);
  const run = desk(["--", "echo", "ran"], mate.session);
  const a = await asked();
  assert.equal(a.input.who, "alpha");
  await type(a.id, "desk");
  assert.equal((await run.ended).code, 0);
});

test("a session desk does not run is told to give the user the command", async () => {
  const { code, err } = await desk(["--", "echo", "ran"], "00000000-0000-0000-0000-000000000000").ended;
  assert.equal(code, 77);
  assert.match(err, /Give the user the command/);
});

test("what the eye would miss in a command is written out", () => {
  assert.equal(sudo.shown(["pacman", "-S", "sqlc"]), "pacman -S sqlc");
  assert.equal(sudo.shown(["rm", "a\u202eb", "x\u00a0y", "\u001b[2K", "it's\u200b"]), "rm $'a\\u202eb' $'x\\u00a0y' $'\\x1b[2K' $'it\\'s\\u200b'");
});
