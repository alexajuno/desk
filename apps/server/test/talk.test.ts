import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";
import { edit } from "./settingsfile.ts";

const r = new TestRepo(), home = r.root, bin = join(home, "bin");
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), XDG_RUNTIME_DIR: home, PORT: "8991", PATH: `${bin}:/usr/bin:/bin` });
delete process.env.DESK_ENV;
delete process.env.DESK_CONNECT;
process.env.DESK_SETTINGS = join(home, "settings.json");
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), follows = await import("../src/follows.ts");
const DESK = resolve(fileURLToPath(new URL("../../../bin/desk", import.meta.url)));
const PR = "https://github.com/acme/widgets/pull/7";
let host: Awaited<ReturnType<typeof fakeHost>>, app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;
let url = "", session = "";

before(async () => {
  mkdirSync(bin);
  mkdirSync(join(home, "work"));
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho '{"state":"OPEN","headRefName":"b","author":{"login":"ada"}}'\n`);
  chmodSync(join(bin, "gh"), 0o755);
  await edit("github.login", "octocat");
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8991");
  app = await (await import("../src/app.ts")).create();
  url = await app.listen({ port: 0, host: "127.0.0.1" });
  await follows.open();
  const chat = await chats.newChat();
  session = chat.session;
  host.say(session, false);
});
after(async () => {
  follows.close();
  await app.close();
  host.close();
  await db.close();
  r.drop();
});

const desk = (args: string[], { as = session, input = "", at = url, cwd = home } = {}) => new Promise<{ code: number; out: string; err: string }>((done) => {
  const child = execFile(DESK, args, { cwd, env: { ...process.env, DESK_URL: at, CLAUDE_CODE_SESSION_ID: as } },
    (error, out, err) => done({ code: error ? Number(error.code) : 0, out, err }));
  child.stdin!.end(input);
});

test("follow, list, list all and unfollow", async () => {
  assert.deepEqual(await desk(["follow"]), { code: 0, out: "This chat follows nothing.\n", err: "" });
  assert.equal((await desk(["follow", "--all"])).out, "Nothing is followed.\n");
  assert.deepEqual(await desk(["follow", PR]), { code: 0, out: `This chat now follows ${PR}.\n`, err: "" });
  assert.equal((await desk(["follow"])).out, `${PR}\n`);
  assert.equal((await desk(["follow", "--all"])).out, `${PR}  chat ${session}\n`);
  assert.equal((await desk(["unfollow", PR], { as: "" })).out, `Stopped following ${PR}.\n`);
});

test("news hands the event on stdin to desk", async () => {
  await desk(["follow", PR]);
  const event = { id: "n1", type: "github.pull.comment", data: { repo: "acme/widgets", number: 7, sender: "bo", comment_id: 1 } };
  assert.deepEqual(await desk(["news"], { as: "", input: JSON.stringify(event) }), { code: 0, out: "", err: "" });
  for (let n = 0; n < 100 && !host.sent.length; n++) await new Promise((r) => setTimeout(r, 20));
  assert.match(host.sent.at(-1)!.content, /bo commented/);
});

test("say gives a chat the message, from an argument or stdin", async () => {
  assert.deepEqual(await desk(["say", "--from", "a timer", session, "look again"], { as: "" }), { code: 0, out: `${session}\n`, err: "" });
  assert.equal(host.sent.at(-1)!.content, '<desk-push from="a timer">\nlook again\n</desk-push>');
  await desk(["say", session, "-"], { input: "two\n\"lines\"\n" });
  assert.equal(host.sent.at(-1)!.content, '<desk-push from="a script">\ntwo\n"lines"\n</desk-push>');
});

test("chat starts one and prints its session, and check only asks", async () => {
  const out = await desk(["chat", "--in", "work", "--model", "haiku", "--title", "Look", "--from", "a timer", "-"], { input: "go" });
  assert.equal(out.code, 0, out.err);
  const started = host.started.at(-1) as unknown as { id: string; cwd: string; model: string; message: string };
  assert.deepEqual([`${started.id}\n`, started.cwd, started.model, started.message], [out.out, join(home, "work"), "haiku", '<desk-push from="a timer">\ngo\n</desk-push>']);
  const count = host.started.length;
  assert.deepEqual(await desk(["chat", "--check", "--in", "work"]), { code: 0, out: "", err: "" });
  assert.deepEqual(await desk(["chat", "--agent", "nobody", "--check"]), { code: 1, out: "", err: "No agent nobody.\n" });
  assert.equal(host.started.length, count);
});

test("the user's desk marks its chats' sessions for the follow skill, and no teammate's", async () => {
  const env = () => (host.started.at(-1) as unknown as { env: Record<string, string> }).env;
  await desk(["chat", "go"]);
  assert.equal(env().DESK_CHAT, "1");
  await chats.addTeammate((await chats.newChat()), "mate", "look", {}, home);
  assert.equal(env().DESK_CHAT, undefined);
});

test("what desk refuses, or a desk that does not answer, fails with why", async () => {
  const unknown = crypto.randomUUID();
  for (const args of [["say", unknown, "x"], ["follow", PR]]) assert.deepEqual(await desk(args, { as: unknown }), { code: 1, out: "", err: "desk runs no such session.\n" });
  for (const args of [["follow"], ["follow", "--all"], ["unfollow", PR], ["news"], ["say", session, "x"], ["chat", "x"]]) {
    const out = await desk(args, { at: "http://127.0.0.1:1", input: "{}" });
    assert.equal(out.code, 1, args.join(" "));
    assert.match(out.err, /desk does not answer at http:\/\/127\.0\.0\.1:1\./);
  }
  assert.equal((await desk(["follow"], { as: "" })).code, 1);
});
