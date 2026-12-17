import assert from "node:assert/strict";
import { test } from "node:test";
import { momentText, readTodo } from "../src/todos/words.ts";

const now = new Date(2026, 11, 17, 16, 0);
const read = (text: string, at = now) => readTodo(text, at);

test("a day word with a time", () => {
  assert.deepEqual(read("call the bank tomorrow 8pm"), { title: "call the bank", due: "2026-12-18T20:00", place: null });
  assert.deepEqual(read("pay rent today"), { title: "pay rent", due: "2026-12-17", place: null });
  assert.deepEqual(read("call mum tonight"), { title: "call mum", due: "2026-12-17T20:00", place: null });
  assert.deepEqual(read("call mum tonight 21:30"), { title: "call mum", due: "2026-12-17T21:30", place: null });
});

test("a weekday is the next one, never today", () => {
  assert.equal(read("gym on friday").due, "2026-12-18");
  assert.equal(read("sort the post monday").due, "2026-12-21");
  assert.equal(read("review thursday").due, "2026-12-24");
  assert.equal(read("gym by fri").due, "2026-12-18");
  assert.equal(read("gym next sat 7am").due, "2026-12-19T07:00");
  assert.equal(read("catch up with Tom on mon").title, "catch up with Tom");
});

test("in N days or weeks", () => {
  assert.deepEqual(read("renew the card in 3d"), { title: "renew the card", due: "2026-12-20", place: null });
  assert.equal(read("renew the card in 3 days").due, "2026-12-20");
  assert.equal(read("file taxes in 2 weeks").due, "2026-12-31");
  assert.equal(read("file taxes in 1w 9am").due, "2026-12-24T09:00");
});

test("a date written out", () => {
  assert.deepEqual(read("ring dad 18/12"), { title: "ring dad", due: "2026-12-18", place: null });
  assert.equal(read("ring dad 18/12 20:00").due, "2026-12-18T20:00");
  assert.equal(read("ring dad Dec 18").due, "2026-12-18");
  assert.equal(read("ring dad 18 dec 8pm").due, "2026-12-18T20:00");
  assert.equal(read("ring dad on December 25th").due, "2026-12-25");
  assert.equal(read("ring dad 1/1/2028").due, "2028-01-01");
});

test("the clock", () => {
  assert.equal(read("x tomorrow 8:15pm").due, "2026-12-18T20:15");
  assert.equal(read("x tomorrow 12am").due, "2026-12-18T00:00");
  assert.equal(read("x tomorrow 12pm").due, "2026-12-18T12:00");
  assert.equal(read("x tomorrow 07:05").due, "2026-12-18T07:05");
  assert.equal(read("x tomorrow at 9am").title, "x");
});

test("a time alone is today, or tomorrow once it has passed", () => {
  assert.deepEqual(read("stretch at 6pm"), { title: "stretch", due: "2026-12-17T18:00", place: null });
  assert.deepEqual(read("stretch at 9am"), { title: "stretch", due: "2026-12-18T09:00", place: null });
  assert.equal(read("stretch 16:00").due, "2026-12-18T16:00");
});

test("a day that has passed this year is next year's", () => {
  const later = new Date(2026, 11, 19, 10, 0);
  assert.equal(read("ring dad 18/12", later).due, "2027-12-18");
  assert.equal(read("ring dad Dec 18", later).due, "2027-12-18");
  assert.equal(read("ring dad 19/12", later).due, "2026-12-19");
});

test("when I get home is a place, with no due", () => {
  assert.deepEqual(read("open the TPBank account when I get home"), { title: "open the TPBank account", due: null, place: "home" });
  assert.deepEqual(read("water the plants at home"), { title: "water the plants", due: null, place: "home" });
  assert.deepEqual(read("fix the shelf when I'm home tomorrow"), { title: "fix the shelf tomorrow", due: null, place: "home" });
});

test("case does not matter", () => {
  assert.deepEqual(read("Call The Bank TOMORROW 8PM"), { title: "Call The Bank", due: "2026-12-18T20:00", place: null });
  assert.equal(read("WHEN I GET HOME").place, "home");
  assert.equal(read("gym ON FRIDAY").due, "2026-12-18");
});

test("words that only look like a moment stay in the title", () => {
  for (const text of ["buy a Mon Ami pen", "read 1984", "sit in the sun", "wed the couple", "meet at the may pole", "call 555 1234", "chapter 12 of the book", "the mat sat there"]) {
    assert.deepEqual(read(text), { title: text, due: null, place: null }, text);
  }
});

test("moments are written for the row and the chip", () => {
  assert.equal(momentText("2026-12-17T20:00", null, false, now), "Today 20:00");
  assert.equal(momentText("2026-12-17T20:00", null, false, now, true), "20:00");
  assert.equal(momentText("2026-12-18", null, false, now), "Tomorrow");
  assert.equal(momentText("2026-12-21", null, false, now), "Mon");
  assert.equal(momentText("2026-12-31T18:00", null, false, now), "Dec 31 18:00");
  assert.equal(momentText("2027-01-01T11:00", null, false, now), "Jan 1, 2027 11:00");
  assert.equal(momentText(null, "home", true, now), "When I get home");
  assert.equal(momentText(null, "home", false, now), "Home");
});

test("a word that starts like a month is not one", () => {
  const now = new Date(2026, 11, 17, 16, 30);
  for (const text of ["mark 5 tickets done", "buy 2 marbles", "maybe 3 chairs", "decide 2 options", "write 4 decisions down", "separate 3 boxes"])
    assert.deepEqual(readTodo(text, now), { title: text, due: null, place: null });
  assert.equal(readTodo("pay rent march 5", now).due, "2027-03-05");
  assert.equal(readTodo("pay rent 5 sept", now).due, "2027-09-05");
});

test("24/7 is not a day", () => {
  const now = new Date(2026, 11, 17, 16, 30);
  assert.deepEqual(readTodo("set up 24/7 monitoring", now), { title: "set up 24/7 monitoring", due: null, place: null });
});

test("in some minutes or hours is a time from now", () => {
  const now = new Date(2026, 11, 17, 23, 30);
  assert.deepEqual(readTodo("check the oven in 20 minutes", now), { title: "check the oven", due: "2026-12-17T23:50", place: null });
  assert.deepEqual(readTodo("call Linh in 2 hours", now), { title: "call Linh", due: "2026-12-18T01:30", place: null });
  assert.deepEqual(readTodo("stretch in 45min", now), { title: "stretch", due: "2026-12-18T00:15", place: null });
});

test("the ways to say when I get home", () => {
  for (const text of ["open TPBank when I get home", "open TPBank when home", "open TPBank once I'm home", "open TPBank when I arrive home", "open TPBank when I'm back home"])
    assert.deepEqual(readTodo(text), { title: "open TPBank", due: null, place: "home" });
});

test("remind me to is not part of the title", () => {
  const now = new Date(2026, 11, 17, 16, 30);
  assert.deepEqual(readTodo("remind me to call mom tomorrow 8pm", now), { title: "call mom", due: "2026-12-18T20:00", place: null });
});
