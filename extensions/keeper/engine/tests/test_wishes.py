import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import allowance
from ledger import diary as diaries
from budget import plan as planner
from budget import prices
from decisions import wishes
from test_price import KEPT, K, M

SLACK = allowance.slack_month(KEPT)


def now(day, month=1, year=2027):
    return datetime.datetime(year, month, day, 12)


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.list = self.diary = Path(folder.name) / "keeper.db"

    def add(self, name, price, when, **answers):
        return wishes.add(self.list, name, price, when.date(), **answers)

    def look(self, when):
        return wishes.ranked(KEPT, wishes.load(self.list), [], diaries.load(self.diary), when)

    def buy(self, id, when, price=None):
        return wishes.buy(KEPT, self.list, [], id, when, price)


class Value(Case):
    def test_a_wish_with_no_answer_asks_what_a_month_of_it_is_worth(self):
        self.add("camera", 48 * M, now(5), lasts=4)
        one = self.look(now(5))[0]
        self.assertEqual((one.say, one.cost, one.gives), ("ask", 1 * M, None))
        self.assertIn("Would you pay 1M a month", one.why)

    def test_worth_less_than_its_price_is_a_no_with_the_price_that_would_do(self):
        self.add("camera", 48 * M, now(5), lasts=4, worth=500 * K)
        one = self.look(now(5))[0]
        self.assertEqual((one.say, one.ratio), ("no", 0.5))
        self.assertIn("24M or less", one.why)

    def test_hours_it_saves_count_at_the_price_of_an_hour(self):
        self.add("camera", 48 * M, now(5), lasts=4, hours=2, saves=-100 * K)
        plan = {**KEPT, "work": planner.load(ROOT / "examples" / "plan.toml")["work"]}
        one = wishes.ranked(plan, wishes.load(self.list), [], [], now(5))[0]
        self.assertEqual(one.gives, round(2 * planner.rate(plan)) - 100 * K)

    def test_the_best_value_for_money_comes_first_and_the_unanswered_last(self):
        self.add("unsure", 1 * M, now(5))
        self.add("fair", 1_200 * K, now(5), lasts=1, worth=120 * K)
        self.add("good", 1_200 * K, now(5), lasts=1, worth=300 * K)
        self.assertEqual([l.wish.name for l in self.look(now(5))], ["good", "fair", "unsure"])


class Waiting(Case):
    def test_a_small_wish_waits_a_week_and_a_big_one_a_month(self):
        self.add("mat", 500 * K, now(5), worth=100 * K)
        self.add("chair", 1_800 * K, now(5), worth=200 * K)
        until = {l.wish.name: l.until for l in self.look(now(5))}
        self.assertEqual(until, {"mat": "2027-01-12", "chair": "2027-02-04"})

    def test_a_wish_past_its_wait_that_slack_can_pay_is_a_buy(self):
        self.add("mat", 500 * K, now(5), worth=100 * K)
        self.assertEqual(self.look(now(12))[0].say, "buy")

    def test_a_wish_bigger_than_the_slack_so_far_waits_for_the_month_that_pays_it(self):
        self.add("piano", 3 * SLACK, now(5), worth=10 * M)
        self.assertEqual((self.look(now(5))[0].say, self.look(now(5))[0].until), ("wait", "2027-03-01"))
        self.assertEqual(self.look(now(1, month=3))[0].say, "buy")

    def test_in_the_beta_its_month_has_slack(self):
        plan = {**KEPT, "allowance": {**KEPT["allowance"], "beta": datetime.date(2026, 12, 16)}}
        self.assertEqual(wishes.slack_saved(plan, [], [], now(20, month=12, year=2026)), SLACK)
        self.assertEqual(wishes.slack_saved(plan, [], [], now(5)), SLACK)

    def test_before_the_allowance_starts_the_first_slack_is_january(self):
        self.add("piano", 2 * SLACK, now(1, month=12, year=2026), worth=10 * M)
        self.assertEqual(self.look(now(17, month=12, year=2026))[0].until, "2027-02-01")


class Buying(Case):
    def test_a_ready_wish_is_a_yes_in_the_diary_and_leaves_the_list(self):
        self.add("piano", 3 * SLACK, now(5), worth=10 * M)
        answer = self.buy(1, now(1, month=3))
        self.assertEqual((answer.say, answer.source, answer.move, answer.wish), ("yes", "slack", 3 * SLACK, 1))
        self.assertEqual(self.look(now(1, month=3)), [])
        self.assertEqual([w.state for w in wishes.load(self.list)], ["bought"])

    def test_what_a_wish_took_is_gone_from_the_slack_of_the_next(self):
        self.add("piano", 3 * SLACK, now(5), worth=10 * M)
        self.add("chair", 1_800 * K, now(5), worth=200 * K)
        self.buy(1, now(1, month=3))
        self.assertEqual(self.look(now(1, month=3))[0].until, "2027-04-01")

    def test_a_wish_not_ready_stays_and_the_diary_says_wait(self):
        self.add("piano", 3 * SLACK, now(5), worth=10 * M)
        self.assertEqual((self.buy(1, now(6)).say, len(self.look(now(6)))), ("wait", 1))

    def test_a_better_price_at_the_shop_counts(self):
        self.add("camera", 48 * M, now(5), lasts=4, worth=100 * K)
        self.assertEqual(self.buy(1, now(5, month=3), 4 * M).say, "yes")

    def test_overruling_a_wish_takes_it_off_the_list(self):
        self.add("piano", 3 * SLACK, now(5), worth=10 * M)
        answer = diaries.overrule(self.diary, self.buy(1, now(6)).id)
        wishes.close(self.list, answer.wish, "bought", now(6).date())
        self.assertEqual(self.look(now(6)), [])

    def test_a_wish_with_no_answer_cannot_be_bought_yet(self):
        self.add("camera", 48 * M, now(5), lasts=4)
        with self.assertRaisesRegex(ValueError, "Would you pay"):
            self.buy(1, now(6), 40 * M)
        self.assertEqual((wishes.load(self.list)[0].price, diaries.load(self.diary)), (48 * M, []))


class Editing(Case):
    def test_an_answer_given_later_keeps_the_day_it_was_wished_for(self):
        self.add("camera", 48 * M, now(5), lasts=4)
        wishes.change(self.list, 1, worth=2 * M, price=40 * M)
        kept = wishes.load(self.list)[0]
        self.assertEqual((kept.since, kept.worth, kept.price), ("2027-01-05", 2 * M, 40 * M))

    def test_a_closed_wish_or_one_never_made_cannot_be_changed(self):
        self.add("camera", 48 * M, now(5))
        wishes.close(self.list, 1, "dropped", now(6).date())
        for id in (1, 2):
            with self.assertRaisesRegex(ValueError, f"no open wish {id}"):
                wishes.change(self.list, id, worth=1)

    def test_a_price_or_a_life_of_nothing_is_refused(self):
        for answers in ({"price": 0}, {"price": M, "lasts": 0}):
            with self.assertRaises(ValueError):
                self.add("air", when=now(5), **answers)


class FromTheBook(Case):
    def setUp(self):
        super().setUp()
        self.book = self.list
        day = now(5).date()
        prices.put_part(self.book, "usd", day, "24k", source="a bank")
        prices.put_part(self.book, "vat", day, "8%", source="the law")
        prices.put(self.book, "photo pro", day, "15", currency="usd", parts=["vat"], source="its page")
        self.add("Photo Pro", 390 * K, now(5), lasts=1 / 12, book="photo_pro")

    def test_a_wish_priced_from_the_book_follows_a_change_in_a_shared_part(self):
        prices.put_part(self.book, "vat", now(6).date(), "12%")
        self.assertEqual(wishes.load(self.list)[0].price, 410 * K)

    def test_a_price_typed_in_takes_the_wish_off_the_book(self):
        wishes.change(self.list, 1, price=500 * K)
        prices.put_part(self.book, "vat", now(6).date(), "12%")
        self.assertEqual((wishes.load(self.list)[0].price, wishes.load(self.list)[0].book), (500 * K, None))

    def test_an_edit_that_sends_the_same_price_keeps_it_on_the_book(self):
        wishes.change(self.list, 1, price=390 * K, worth=500 * K)
        self.assertEqual(wishes.load(self.list)[0].book, "photo_pro")

    def test_a_bought_wish_keeps_the_price_it_was_bought_at(self):
        wishes.change(self.list, 1, worth=10 * M)
        self.buy(1, now(1, month=3))
        prices.put_part(self.book, "vat", now(2, month=3).date(), "12%")
        self.assertEqual(wishes.load(self.list)[0].price, 390 * K)

    def test_the_list_says_when_a_wish_has_an_old_price(self):
        listed = wishes.load(self.list)
        fresh = wishes.report(KEPT, listed, [], [], now(6), prices.load(self.book))
        old = wishes.report(KEPT, listed, [], [], now(6, month=4), prices.load(self.book))
        self.assertNotIn("Check the price again", fresh)
        self.assertIn("Photo Pro: Check the price again before paying: photo pro, checked 05 Jan 2027", old)


if __name__ == "__main__":
    unittest.main()
