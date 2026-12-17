import assert from "node:assert/strict";
import { test } from "node:test";
import { amount, asksToBuy, readBuy, readHours } from "../src/life/read.ts";
import { dateText, dayText, money, named, soonText, time } from "../src/life/words.ts";

const HAND = ["Job search", "Interview prep"];

test("a thing and its price, in either order and language", () => {
  assert.deepEqual(asksToBuy("headphones 450k"), { what: "headphones", price: 450_000 });
  assert.deepEqual(asksToBuy("450k headphones"), { what: "headphones", price: 450_000 });
  assert.deepEqual(asksToBuy("mua tai nghe 450k"), { what: "tai nghe", price: 450_000 });
  assert.deepEqual(asksToBuy("2tr4 bàn phím"), { what: "bàn phím", price: 2_400_000 });
  assert.deepEqual(asksToBuy("5m keyboard"), { what: "keyboard", price: 5_000_000 });
  assert.deepEqual(asksToBuy("can I buy a keyboard for 2.4m?"), { what: "keyboard", price: 2_400_000 });
});

test("a search that only looks like a purchase stays a search", () => {
  for (const text of ["150k context window", "login 500 error", "4k monitor", "1m70", "1h meeting", "200k", "headphones", "top 10k users"]) assert.equal(asksToBuy(text), null, text);
});

test("half of a purchase keeps what it has", () => {
  assert.deepEqual(readBuy("headphones"), { what: "headphones", price: null });
  assert.deepEqual(readBuy("450k"), { what: "", price: 450_000 });
});

test("an amount typed into a field", () => {
  assert.equal(amount("8.3M"), 8_300_000);
  assert.equal(amount("8,3tr"), 8_300_000);
  assert.equal(amount("60k"), 60_000);
  assert.equal(amount("seven"), null);
});

test("hours of a subject logged by hand", () => {
  assert.deepEqual(readHours("30 min job search", HAND), { what: "Job search", minutes: 30 });
  assert.deepEqual(readHours("1h30 interview", HAND), { what: "Interview prep", minutes: 90 });
  assert.deepEqual(readHours("interview prep 1.5h", HAND), { what: "Interview prep", minutes: 90 });
  for (const text of ["1h meeting", "2h", "job search", "24h cron job"]) assert.equal(readHours(text, HAND), null, text);
});

test("amounts and times as the page writes them", () => {
  assert.deepEqual([950, 60_000, 999_600, 2_450_000, 31_400_000, 240_000_000, 6_100_000_000].map(money), ["1k", "60k", "1M", "2.5M", "31.4M", "240M", "6.1B"]);
  assert.equal(money(-820_000), "−820k");
  assert.deepEqual([0, 45, 60, 95].map(time), ["0h", "45m", "1h", "1h 35m"]);
  assert.equal(named("job_search"), "Job search");
});

test("days near today by their name, far ones by their month", () => {
  const today = "2026-12-17";
  assert.equal(soonText("2026-12-21", today), "Monday");
  assert.equal(soonText("2027-01-14", today), "14 Jan");
  assert.equal(dateText("2028-03-01", today), "Mar 2028");
  assert.equal(dayText("2026-12-17 09:12", today), "Today");
  assert.equal(dayText("2026-12-15 09:12", today), "Tue");
});
