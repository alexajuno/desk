import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TestRepo } from "./repo.ts";
import { fakeHost } from "./fakehost.ts";

const r = new TestRepo(), home = r.root;
Object.assign(process.env, { HOME: home, DESK_DATA: join(home, "data"), DESK_ENV: "test", XDG_RUNTIME_DIR: home, PORT: "8996", PATH: join(home, "bin") });
const db = await import("../src/db.ts"), chats = await import("../src/chats.ts"), { itemsOf } = await import("../src/transcript.ts");
let host: Awaited<ReturnType<typeof fakeHost>>;
let app: Awaited<ReturnType<typeof import("../src/app.ts").create>>;

const NEWS = '<usher from="slack thread of bo: it&#x27;s &quot;stuck&quot; &amp; slow">\nbo: &lt;hi&gt;\n</usher>';

before(async () => {
  await db.open();
  await chats.readIn();
  host = await fakeHost(home, "8996");
  app = await (await import("../src/app.ts")).create();
  await app.ready();
});
after(async () => {
  await app.close();
  host.close();
  await db.close();
  r.drop();
});

const has = (session: string) => app.inject({ url: `/api/sessions/${session}` });
const say = (session: string, payload: object) => app.inject({ method: "POST", url: `/api/sessions/${session}/say`, payload });

const chat = async (running: boolean) => {
  const made = await chats.newChat();
  const folder = join(home, ".claude", "projects", "p");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${made.session}.jsonl`), JSON.stringify({ type: "user", cwd: home, message: { role: "user", content: "hello" } }) + "\n");
  if (running) host.say(made.session, false);
  return made;
};

test("a session desk has no chat for is not there", async () => {
  const unknown = crypto.randomUUID();
  assert.equal((await has(unknown)).statusCode, 404);
  assert.equal((await say(unknown, { message: NEWS })).statusCode, 404);
});

test("a terminal's session that desk went on with takes a message while desk holds it", async () => {
  const session = crypto.randomUUID();
  host.say(session, false);
  assert.deepEqual((await say(session, { message: NEWS, news: true })).json(), { delivered: true });
  assert.deepEqual(host.sent.at(-1), { id: session, content: NEWS });
});

test("a message reaches a running chat as it came", async () => {
  const { id, session } = await chat(true);
  assert.deepEqual((await has(session)).json(), { chat: id });
  assert.equal((await say(session, { message: NEWS })).statusCode, 200);
  assert.deepEqual(host.sent.at(-1), { id: session, content: NEWS });
});

test("a message starts a resting chat again, on the same session", async () => {
  const { session } = await chat(false);
  assert.equal((await say(session, { message: NEWS })).statusCode, 200);
  const started = host.started.at(-1)! as unknown as { id: string; message: string; resume?: boolean; env: object };
  assert.deepEqual([started.id, started.message, started.resume, started.env], [session, NEWS, true, {}]);
});

test("a message with no tag is given one, and an empty one is refused", async () => {
  const { session } = await chat(true);
  assert.equal((await say(session, { message: "look", from: "a \"script\"" })).statusCode, 200);
  assert.equal(host.sent.at(-1)!.content, '<desk-push from="a  script">\nlook\n</desk-push>');
  assert.equal((await say(session, { message: "  " })).statusCode, 422);
});

test("a deleted chat is still desk's, and takes no message", async () => {
  const { session } = await chat(false);
  await chats.remove(session, true);
  const sent = host.sent.length, started = host.started.length;
  assert.equal((await has(session)).statusCode, 200);
  assert.equal((await say(session, { message: NEWS })).statusCode, 410);
  assert.deepEqual([host.sent.length, host.started.length], [sent, started]);
});

test("the chat shows a script's message as who sent it, never as the user's words", () => {
  const entry = { type: "user", uuid: "u1", message: { role: "user", content: NEWS } };
  const note = ["note", "u1", "Sent by slack thread of bo: it's \"stuck\" & slow"];
  const drawn = (e: Parameters<typeof itemsOf>[0]) => itemsOf(e).map((i) => [i.t, i.key, "text" in i ? i.text : null]);
  assert.deepEqual(drawn(entry), [note]);
  const queued = { type: "attachment", uuid: "u1", attachment: { type: "queued_command", prompt: NEWS } };
  assert.deepEqual(drawn(queued), [note]);
});

test("the follow and later skills' tags are handed on as they came, and drawn as who sent them", async () => {
  const { session } = await chat(true);
  const drawn = (e: Parameters<typeof itemsOf>[0]) => itemsOf(e).map((i) => [i.t, "text" in i ? i.text : null]);
  for (const [content, who] of [
    ['<follow from="github acme/widgets#12">\nada commented\n</follow>', "github acme/widgets#12"],
    ['<later job="deploy-check" written="2027-01-01 08:00">\nlook again\n</later>', "later (deploy-check)"],
  ]) {
    assert.equal((await say(session, { message: content })).statusCode, 200);
    assert.equal(host.sent.at(-1)!.content, content);
    const note = [["note", `Sent by ${who}`]];
    assert.deepEqual(drawn({ type: "user", uuid: "u2", message: { role: "user", content } }), note);
    assert.deepEqual(drawn({ type: "attachment", uuid: "u2", attachment: { type: "queued_command", prompt: content } }), note);
    const terminal = `Another Claude session sent a message:\n${content}\n\nThis came from another Claude session.`;
    assert.deepEqual(drawn({ type: "user", uuid: "u2", isMeta: true, origin: { kind: "peer" }, message: { role: "user", content: terminal } }), note);
  }
});

test("news passes a done or dropped chat by, and its lead's teammate, while any other message still wakes it", async () => {
  const news = { message: '<follow from="github acme/widgets#12">\nada commented\n</follow>', news: true };
  const open = await chat(true);
  assert.deepEqual((await say(open.session, news)).json(), { delivered: true });
  const done = await chat(false), dropped = await chat(false), lead = await chat(false);
  const mate = await chats.addTeammate((await chats.found(lead.id))!, "mate", "look", {}, home);
  await chats.setState(done.id, "done");
  await chats.setState(dropped.id, "dropped");
  await chats.setState(lead.id, "done");
  const sent = host.sent.length, started = host.started.length;
  for (const { session } of [done, dropped, mate]) assert.deepEqual((await say(session, news)).json(), { delivered: false, closed: true });
  assert.deepEqual([host.sent.length, host.started.length], [sent, started]);
  assert.deepEqual((await say(done.session, { message: '<later job="x" written="2027-01-01 08:00">\ny\n</later>' })).json(), { delivered: true });
  assert.equal(host.started.length, started + 1);
});
