import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import allowance
from decisions import price as pricing
from ledger import diary as diaries
from ledger.bank import Transaction
from test_plan import PLAN

K = 1_000
M = 1_000_000
KEPT = {**PLAN, "income": {"salary": 27 * M},
        "rules": {"wait_a_week_over": 1_600 * K},
        "allowance": {"start": datetime.date(2027, 1, 1), "week": 2 * M, "food_month": 4_500 * K,
                      "lines": ["food", "going_out", "shopping"]}}


BETA = {**KEPT, "allowance": {**KEPT["allowance"], "beta": datetime.date(2026, 12, 16)}}


def paid(id, at, amount, balance=5 * M):
    return Transaction(id, f"{at}:00", amount, 0, balance, "QR")


def now(day, hour=12, month=1):
    return datetime.datetime(2027, month, day, hour)


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.diary = Path(folder.name) / "keeper.db"
        self.payments = []

    def ask(self, price, line, when, what="a thing", need=False):
        return pricing.ask(KEPT, self.payments, self.diary, price, line, what, when, need)

    def week(self, when):
        return allowance.week(KEPT, self.payments, diaries.load(self.diary), when)


class Week(Case):
    def test_the_first_week_is_cut_to_the_days_after_payday(self):
        w = self.week(now(1))
        self.assertEqual((w.start, w.allowance), (datetime.date(2027, 1, 1), 857_143))

    def test_money_spent_before_the_start_does_not_count(self):
        self.payments = [paid(1, "2026-12-30 19:00", 400 * K)]
        self.assertEqual(self.week(now(1)).spent, 0)

    def test_an_overspent_week_is_paid_back_by_the_next(self):
        self.payments = [paid(1, "2027-01-06 19:00", 2_300 * K)]
        self.assertEqual(self.week(now(8)).left, -300 * K)
        self.assertEqual(self.week(now(12)).allowance, 1_700 * K)
        self.assertEqual(self.week(now(19)).allowance, 2_000 * K)

    def test_paying_back_never_takes_the_food_money(self):
        self.payments = [paid(1, "2027-01-06 19:00", 3_000 * K)]
        second, third = self.week(now(12)), self.week(now(19))
        self.assertEqual(second.allowance, allowance.food_week(KEPT))
        self.assertEqual(third.allowance, 2_000 * K - (1_000 * K - (2_000 * K - allowance.food_week(KEPT))))

    def test_the_report_says_what_is_left_and_promised(self):
        self.payments = [paid(1, "2027-01-05 19:00", 200 * K)]
        self.ask(100 * K, "food", now(6))
        text = allowance.report(KEPT, self.payments, diaries.load(self.diary), now(6))
        self.assertIn("1.7M left of 2M, after 100k promised", text)
        self.assertIn("For anything but food: 1.1M", text)

    def test_an_underspent_week_does_not_roll_over(self):
        self.payments = [paid(1, "2027-01-06 19:00", 100 * K)]
        self.assertEqual(self.week(now(12)).allowance, 2_000 * K)


class Beta(Case):
    def week(self, when):
        return allowance.week(BETA, self.payments, diaries.load(self.diary), when)

    def test_the_beta_counts_from_its_own_day(self):
        w = self.week(datetime.datetime(2026, 12, 16, 13))
        self.assertEqual((w.start, w.allowance), (datetime.date(2026, 12, 16), 1_428_571))

    def test_the_release_starts_over_without_the_beta_debt(self):
        self.payments = [paid(1, "2026-12-30 19:00", 3_000 * K)]
        self.assertLess(self.week(datetime.datetime(2026, 12, 31, 12)).left, 0)
        w = self.week(now(1))
        self.assertEqual((w.start, w.allowance, w.spent), (datetime.date(2027, 1, 1), 857_143, 0))

    def test_a_purchase_in_the_beta_is_judged(self):
        a = pricing.ask(BETA, self.payments, self.diary, 9 * M, "shopping", "a thing", datetime.datetime(2026, 12, 20, 12), False)
        self.assertEqual(a.say, "no")

    def test_the_report_says_when_the_beta_ends(self):
        text = allowance.report(BETA, self.payments, [], datetime.datetime(2026, 12, 20, 12))
        self.assertIn("Beta: the weeks start over on Fri 01 Jan 2027", text)


class Answers(Case):
    def test_before_the_start_nothing_is_held_back(self):
        a = self.ask(9 * M, "shopping", datetime.datetime(2026, 12, 20, 12))
        self.assertEqual((a.say, a.source), ("yes", None))

    def test_a_meal_inside_the_week_is_a_yes(self):
        a = self.ask(90 * K, "food", now(5))
        self.assertEqual((a.say, a.source), ("yes", "week"))

    def test_a_want_leaves_the_food_of_the_days_left(self):
        self.assertEqual(self.ask(700 * K, "shopping", now(4)).say, "yes")
        self.assertEqual(self.ask(700 * K, "shopping", now(4)).say, "wait")

    def test_a_want_that_fits_next_week_waits_for_monday(self):
        self.payments = [paid(1, "2027-01-05 19:00", 1_300 * K)]
        a = self.ask(300 * K, "shopping", now(6))
        self.assertEqual((a.say, a.until), ("wait", "2027-01-11"))

    def test_a_yes_holds_its_money_until_it_is_paid(self):
        self.ask(300 * K, "going_out", now(5))
        self.assertEqual((self.week(now(5, 13)).held, self.week(now(5, 13)).left), (300 * K, 1_700 * K))
        self.payments = [paid(1, "2027-01-05 20:00", 305 * K)]
        self.assertEqual((self.week(now(6)).held, self.week(now(6)).left), (0, 1_695 * K))

    def test_food_goes_on_past_the_week_until_its_floor(self):
        self.payments = [paid(1, "2027-01-05 19:00", 2_000 * K)]
        a = self.ask(150 * K, "food", now(6))
        self.assertEqual((a.say, a.source, a.move), ("yes", "slack", 150 * K))
        self.ask(800 * K, "food", now(7))
        self.assertEqual(self.ask(150 * K, "food", now(8)).say, "no")

    def test_a_big_want_waits_a_week_then_slack_pays(self):
        first = self.ask(1_800 * K, "shopping", now(5), "shoes")
        self.assertEqual((first.say, first.until), ("wait", "2027-01-12"))
        self.assertEqual(self.ask(1_800 * K, "shopping", now(8), "shoes").say, "wait")
        again = self.ask(1_850 * K, "shopping", now(12), "shoes")
        self.assertEqual((again.say, again.source, again.move), ("yes", "slack", 1_850 * K))

    def test_asking_again_does_not_start_the_wait_over(self):
        self.ask(1_800 * K, "shopping", now(5), "shoes")
        self.assertEqual(self.ask(1_800 * K, "shopping", now(8), "shoes").until, "2027-01-12")

    def test_a_wait_left_for_a_month_starts_over(self):
        self.ask(1_800 * K, "shopping", now(5), "shoes")
        self.assertEqual(self.ask(1_800 * K, "shopping", now(20, month=2), "chair").say, "wait")

    def test_slack_spent_this_month_sends_the_next_big_want_to_the_next_month(self):
        self.ask(3_600 * K, "shopping", now(5), "chair", need=True)
        a = self.ask(1_800 * K, "shopping", now(6), "shoes")
        self.assertEqual((a.say, a.until), ("wait", "2027-02-01"))

    def test_more_than_a_month_of_slack_is_a_no(self):
        a = self.ask(30 * M, "shopping", now(5), "piano")
        self.assertEqual(a.say, "no")
        self.assertIn("7.5 months of saving", a.why)

    def test_a_need_is_paid_by_slack_at_once(self):
        a = self.ask(1_500 * K, "shopping", now(5), "a new boiler", need=True)
        self.assertEqual((a.say, a.source), ("yes", "slack"))

    def test_health_is_always_a_yes(self):
        a = self.ask(8 * M, "health", now(5), "dental work")
        self.assertEqual((a.say, a.move), ("yes", 8 * M))

    def test_what_slack_paid_is_not_taken_from_the_week(self):
        self.ask(1_500 * K, "shopping", now(5), need=True)
        self.payments = [paid(1, "2027-01-05 20:00", 1_500 * K)]
        self.assertEqual((self.week(now(6)).spent, self.week(now(12)).allowance), (0, 2_000 * K))
        self.assertEqual(allowance.slack_left(KEPT, self.payments, diaries.load(self.diary), now(6)),
                         allowance.slack_month(KEPT) - 1_500 * K)

    def test_an_answer_taken_out_keeps_its_number_to_itself(self):
        first = self.ask(100 * K, "food", now(4))
        diaries.forget(self.diary, first.id)
        self.assertEqual((diaries.load(self.diary), self.ask(100 * K, "food", now(4)).id), ([], first.id + 1))
        for act in (diaries.forget, diaries.overrule):
            with self.assertRaisesRegex(ValueError, "no answer"):
                act(self.diary, first.id)

    def test_an_overruled_no_comes_out_of_the_weeks_after(self):
        no = self.ask(2_500 * K, "shopping", now(5), "shoes")
        diaries.overrule(self.diary, no.id)
        self.assertEqual(self.week(now(5, 13)).held, 2_500 * K)
        self.payments = [paid(1, "2027-01-05 20:00", 2_500 * K)]
        self.assertEqual(self.week(now(12)).allowance, 1_500 * K)

    def test_an_empty_account_says_what_to_move(self):
        self.payments = [paid(1, "2027-01-05 09:00", 20 * K, balance=50 * K)]
        self.assertEqual(self.ask(90 * K, "food", now(5)).move, 40 * K)

    def test_a_line_the_week_does_not_pay_is_refused(self):
        with self.assertRaisesRegex(ValueError, "room"):
            self.ask(1 * M, "room", now(5))

    def test_every_answer_is_in_the_diary(self):
        self.ask(90 * K, "food", now(5), "phở")
        self.ask(30 * M, "shopping", now(5), "piano")
        self.assertEqual([(d.id, d.what, d.say) for d in diaries.load(self.diary)],
                         [(1, "phở", "yes"), (2, "piano", "no")])


class Unasked(Case):
    def setUp(self):
        super().setUp()
        diaries.record(self.diary, now(6, 19), what="MealBox order, not asked", price=0, line="food",
                      say=diaries.UNASKED, why="MealBox showed an order at 19:00 with no yes before it.", portions=1)

    def test_the_week_lists_orders_placed_without_asking(self):
        text = allowance.report(KEPT, self.payments, diaries.load(self.diary), now(7))
        self.assertIn("Ordered without asking this week: 1, Wed 19:00", text)
        self.assertNotIn("without asking", allowance.report(KEPT, self.payments, diaries.load(self.diary), now(12)))

    def test_its_price_is_not_known_until_the_bank_shows_it(self):
        self.assertRegex(pricing.diary_report(diaries.load(self.diary)), r"unasked +\? +MealBox order, not asked")
        self.assertEqual(self.week(now(7)).held, 0)


if __name__ == "__main__":
    unittest.main()
