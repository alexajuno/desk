import assert from "node:assert/strict";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { TestRepo } from "./repo.ts";

const r = new TestRepo();
Object.assign(process.env, { HOME: r.root, DESK_DATA: join(r.root, "data"), DESK_ENV: "test" });
const db = await import("../src/db.ts"), store = await import("../src/issues.ts"), inbox = await import("../src/inbox.ts");
const pages = await import("../src/pages.ts"), push = await import("../src/push.ts"), periods = await import("../src/periods.ts");
const { alarms } = await import("../src/due.ts"), fields = await import("../src/fields.ts");
const copy = await import("../../web/src/lib/periods.ts");
await db.open();
await inbox.load();
await (await import("../src/chats.ts")).readIn();

after(async () => {
  await db.close();
  r.drop();
});

beforeEach(() => inbox.take([]));

const now = new Date(2026, 11, 17, 16, 0);
const seconds = (...at: [number, number, number, number, number]) => new Date(...at).getTime() / 1000;
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const issue = (due: string, state = "running") => new Map([["pay", { ...store.blank("pay", "Pay the rent"), state, due }]]);
const row = async (all: ReturnType<typeof issue>) => (await pages.notifications(all)).find((x) => x.id === "due:pay");

for (const [name, p] of [["server", periods], ["app", copy]] as const) {
  test(`a typed day takes a time, in the ${name}'s reader`, () => {
    for (const [typed, due] of [
      ["2026-12-25T20:00", "2026-12-25T20:00"], ["2026-12-25 20:00", "2026-12-25T20:00"], ["Dec 25 20:00", "2026-12-25T20:00"],
      ["Dec 25 at 8pm", "2026-12-25T20:00"], ["25 dec, 8:30 am", "2026-12-25T08:30"], ["20/05/2027 12am", "2027-05-20T00:00"],
      ["20/05/2027 12pm", "2027-05-20T12:00"], ["Nov 8", "2026-11-08"], ["Nov 8 2027", "2027-11-08"], ["2026-12-25", "2026-12-25"],
    ] as const) assert.equal(p.parse(typed, now), due, typed);
    for (const typed of ["Dec 25 25:00", "Dec 25 20:60", "Dec 25 13pm", "Q4 20:00", "Dec 2026 8pm", "2026-12-25T24:00", "2026-02-30T20:00", "20:00"])
      assert.equal(p.parse(typed, now), null, typed);
  });

  test(`a day with a time is a day that says its time, in the ${name}'s words`, () => {
    assert.equal(p.period("2026-12-25T20:00")!.kind, "day");
    assert.equal(p.period("2026-12-25T20:00")!.start.getTime(), new Date(2026, 11, 25).getTime());
    assert.equal(p.label("2026-12-25T20:00", now), "Dec 25th, 20:00");
    assert.equal(p.label("2027-01-02T07:05", now), "Jan 2nd, 2027, 07:05");
    assert.equal(p.label("2026-12-25", now), "Dec 25th");
    assert.equal(p.passed("2026-12-17T15:59", now), true);
    assert.equal(p.passed("2026-12-17T16:01", now), false);
    assert.equal(p.passed("2026-12-17", now), false);
  });
}

test("a day alone tells you the day before and the day after, at 09:00", () => {
  assert.deepEqual(alarms("2026-12-25").map((a) => [a.why, a.at]), [["due soon", seconds(2026, 11, 24, 9, 0)], ["overdue", seconds(2026, 11, 26, 9, 0)]]);
  assert.deepEqual(alarms(null), []);
});

test("a day with a time also tells you at that time", () => {
  assert.deepEqual(alarms("2026-12-25T20:00").map((a) => [a.why, a.at]),
    [["due soon", seconds(2026, 11, 24, 9, 0)], ["due now", seconds(2026, 11, 25, 20, 0)], ["overdue", seconds(2026, 11, 26, 9, 0)]]);
});

test("a thing to do at a time tells you then, not the day before too", () => {
  const todo = { kind: "todo" };
  assert.deepEqual(alarms("2026-12-25T20:00", todo).map((a) => a.why), ["due now", "overdue"]);
  assert.deepEqual(alarms("2026-12-25", todo).map((a) => a.why), ["due soon", "overdue"]);
  assert.deepEqual(alarms("2026-12-25T20:00", { kind: "ui" }).map((a) => a.why), ["due soon", "due now", "overdue"]);
});

test("what each alarm says", () => {
  const says = (due: string, at: Date) => alarms(due).map((a) => a.says(at));
  assert.deepEqual(says("2026-12-25", new Date(2026, 11, 24, 10)), ["Due tomorrow", "Overdue since Dec 25th"]);
  assert.deepEqual(says("2026-12-25T20:00", new Date(2026, 11, 24, 10))[0], "Due tomorrow at 20:00");
  assert.deepEqual(says("2026-12-25T20:00", new Date(2026, 11, 25, 10)).slice(0, 2), ["Due today at 20:00", "Due at 20:00"]);
});

test("the Inbox row turns unread again at the due time, and the phone shows its words alone", async () => {
  const past = new Date(Date.now() - 60_000), due = stamp(past), all = issue(due);
  const at = new Date(past.getFullYear(), past.getMonth(), past.getDate(), past.getHours(), past.getMinutes()).getTime() / 1000;
  const soon = { id: "due:pay", slug: "pay", issue: true, session: null, title: "Pay the rent", agent: null, why: "due soon", says: "Due today", kind: "needs" as const,
    waits: false, at: at - 3600, looked: 0, seed: null, source: null, who: null };
  await inbox.take([soon]);
  await inbox.mark("read", ["due:pay"]);
  const got = await row(all);
  assert.equal(got!.why, "due now");
  assert.equal(got!.says, `Due at ${due.slice(11)}`);
  assert.equal(got!.at, at);
  assert.equal(got!.read, null);
  assert.equal(JSON.parse(push.message(got!)).body, `Due at ${due.slice(11)}`);
});

test("a closed issue has no alarm", async () => {
  const due = stamp(new Date(Date.now() - 60_000));
  assert.equal(await row(issue(due, "done")), undefined);
  assert.equal(await pages.nextMove(issue(stamp(new Date(Date.now() + 3_600_000)), "dropped")), null);
});

test("desk wakes by itself at the due time", async () => {
  const at = new Date(Date.now() + 120_000), due = stamp(at), next = await pages.nextMove(issue(due));
  assert.ok(next !== null && next - periods.period(due)!.at!.getTime() <= 1 && next > Date.now());
});

test("a filter by day finds an issue due at a time that day", () => {
  const held = { due: "2026-12-17T20:00" } as unknown as Parameters<typeof fields.passes>[0];
  const passes = (q: string) => fields.passes(held, fields.read(q, "issues").filters, "issues", now);
  assert.equal(passes("due:today"), true);
  assert.equal(passes("due:<today"), false);
  assert.equal(passes("due:2026-12"), true);
});
