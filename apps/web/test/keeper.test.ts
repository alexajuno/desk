import assert from "node:assert/strict";
import { test } from "node:test";
import { keeperAt, keeperPath } from "../src/keeper/address.ts";
import { amount, asksToBuy, readBuy } from "../src/keeper/read.ts";
import { money, named, time } from "../src/keeper/words.ts";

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

test("amounts and times as the page writes them", () => {
  assert.deepEqual([950, 60_000, 999_600, 2_450_000, 31_400_000, 240_000_000, 6_100_000_000].map(money), ["1k", "60k", "1M", "2.5M", "31.4M", "240M", "6.1B"]);
  assert.equal(money(-820_000), "−820k");
  assert.deepEqual([0, 45, 60, 95].map(time), ["0h", "45m", "1h", "1h 35m"]);
  assert.equal(named("job_search"), "Job search");
});

test("keeper's app is on the host desk is opened on, at the port its scheme has", () => {
  assert.equal(keeperAt("/", { protocol: "https:", hostname: "laptop.example.ts.net" }), "https://laptop.example.ts.net:8444/");
  assert.equal(keeperAt("/money", { protocol: "http:", hostname: "127.0.0.1" }), "http://127.0.0.1:8768/money");
  assert.equal(keeperAt("/", { protocol: "http:", hostname: "localhost" }), "http://localhost:8768/");
});

test("desk's old address for money leads to keeper's money, and any other to its front page", () => {
  for (const old of ["/keeper/money", "/keeper/money/", "/life/money"]) assert.equal(keeperPath(old), "/money", old);
  for (const old of ["/keeper", "/keeper/", "/keeper/time", "/keeper/moneybox", "/life", "/life/hours"]) assert.equal(keeperPath(old), "/", old);
});
