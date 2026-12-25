import datetime
import unittest

from doors import payments
from ledger.row import MONEY, Row


def paid(month, day, amount, use, name, what=""):
    at = datetime.datetime(2026, month, day, 12)
    return Row(MONEY, at.date(), at, amount, use, name, what, id=f"{month}-{day}-{amount}")


ROWS = [paid(11, 20, 300_000, "shopping", "Corner Shop", "umbrella"), paid(12, 1, 45_000, "food", "Quán Phở"), paid(12, 7, 60_000, "food", "MealBox", "bún chả"),
        paid(12, 8, 20_000, None, "QR payment"), paid(12, 9, 150_000, "going_out", "Đi cà phê")]


class Listing(unittest.TestCase):
    def names(self, **asked):
        return [r["name"] for g in payments.view(ROWS, **asked)["groups"] for r in g["rows"]]

    def test_the_newest_come_first_a_day_at_a_time_with_the_days_total(self):
        found = payments.view([*ROWS, paid(12, 9, 5_000, "food", "Bánh mì")], month="2026-12")
        self.assertEqual([(g["key"], g["count"], g["total"]) for g in found["groups"]], [("2026-12-09", 2, 155_000), ("2026-12-08", 1, 20_000), ("2026-12-07", 1, 60_000), ("2026-12-01", 1, 45_000)])

    def test_by_week_each_has_its_monday_and_its_total(self):
        found = payments.view(ROWS, month="2026-12", group="week")
        self.assertEqual([(g["key"], g["count"], g["total"]) for g in found["groups"]], [("2026-12-07", 3, 230_000), ("2026-11-30", 1, 45_000)])
        self.assertEqual((found["count"], found["total"], found["more"]), (4, 275_000, False))

    def test_no_month_is_every_month(self):
        self.assertEqual(payments.view(ROWS)["count"], 5)

    def test_only_what_is_shown_is_sent_and_the_totals_stay_whole(self):
        found = payments.view(ROWS, group="week", show=2)
        self.assertEqual([(len(g["rows"]), g["count"], g["total"]) for g in found["groups"]], [(2, 3, 230_000)])
        self.assertEqual((found["count"], found["total"], found["more"]), (5, 575_000, True))

    def test_words_are_found_without_their_accents_and_by_price(self):
        self.assertEqual([self.names(words=words) for words in ("pho", "di ca phe", "BUN cha", "45k", "going out", "pho nowhere")],
                         [["Quán Phở"], ["Đi cà phê"], ["MealBox"], ["Quán Phở"], ["Đi cà phê"], []])

    def test_budgets_are_kept_or_left_out(self):
        self.assertEqual(self.names(lines=("food",)), ["MealBox", "Quán Phở"])
        self.assertEqual(self.names(lines=("food", "unnamed"), negate=True), ["Đi cà phê", "Corner Shop"])

    def test_the_largest_come_first_inside_a_group_and_over_all_with_none(self):
        self.assertEqual(self.names(month="2026-12", group="week", order="largest"), ["Đi cà phê", "MealBox", "QR payment", "Quán Phở"])
        self.assertEqual(self.names(group="none", order="largest")[:2], ["Corner Shop", "Đi cà phê"])

    def test_by_budget_the_one_that_took_the_most_is_on_top(self):
        self.assertEqual([g["key"] for g in payments.view(ROWS, group="line")["groups"]], ["shopping", "going_out", "food", "unnamed"])

    def test_it_says_which_months_there_are_whatever_is_asked(self):
        self.assertEqual(payments.view(ROWS, words="pho")["months"], ["2026-12", "2026-11"])

    def test_a_place_is_all_it_was_paid_and_the_most_is_first(self):
        again = [*ROWS, paid(12, 10, 300_000, "food", "Quán Phở")]
        self.assertEqual(payments.places(again, 2), [{"name": "Quán Phở", "line": "food", "times": 2, "total": 345_000}, {"name": "Corner Shop", "line": "shopping", "times": 1, "total": 300_000}])

    def test_a_group_or_an_order_it_does_not_know_is_refused(self):
        for asked in ({"group": "year"}, {"order": "oldest"}):
            with self.assertRaisesRegex(ValueError, "use"):
                payments.view(ROWS, **asked)


if __name__ == "__main__":
    unittest.main()
