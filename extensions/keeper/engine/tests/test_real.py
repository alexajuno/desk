import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import real
from fmt import amount
from test_plan import PLAN

M = 1_000_000

LOG = [
    {"month": "2026-12", "savings": 0, "wallet": 1_500_000},
    {"month": "2027-01", "savings": 4 * M, "wallet": 2 * M, "income": 28 * M},
    {"month": "2027-02", "savings": 1_500_000, "wallet": 700_000, "income": 28 * M, "note": "Chuyến đi"},
]


class CheckIns(unittest.TestCase):
    def test_spent_is_income_minus_the_change_in_both_balances(self):
        jan, feb = real.months_from(PLAN, LOG)
        self.assertEqual(jan.spent, 23_500_000)
        self.assertEqual(feb.spent, 31_800_000)

    def test_saved_is_the_change_in_savings(self):
        jan, feb = real.months_from(PLAN, LOG)
        self.assertEqual((jan.saved, feb.saved), (4 * M, -2_500_000))

    def test_real_savings_are_held_against_the_plan_month(self):
        jan, feb = real.months_from(PLAN, LOG)
        self.assertEqual((jan.vs_plan, feb.vs_plan), (0, -500_000))

    def test_plan_spending_counts_the_months_events(self):
        jan, feb = real.months_from(PLAN, LOG)
        self.assertEqual(jan.plan_spent, (15_500_000, 16_500_000))
        self.assertEqual(feb.plan_spent, (21_500_000, 22_500_000))

    def test_the_year_is_projected_again_from_the_last_real_month(self):
        stacked = real.ahead(PLAN, LOG)
        self.assertEqual((stacked[0].start, stacked[0].end), ("2027-03", 1_500_000 + 10 * 4 * M))

    def test_no_check_ins_yet_projects_nothing(self):
        self.assertEqual(real.months_from(PLAN, []), [])
        self.assertIsNone(real.ahead(PLAN, []))

    def test_the_first_check_in_is_asked_for_the_month_before_the_plan(self):
        said = real.report({**PLAN, "start": "2028-04", "savings": 2 * M}, [])
        self.assertIn("the day before April's payday:\n  keeper checkin 2028-03 --savings 2000000 --wallet", said)


class Due(unittest.TestCase):
    def test_before_any_check_in_the_baseline_is_due_on_its_last_day(self):
        due = real.due(PLAN, [], datetime.date(2026, 12, 15))
        self.assertEqual((due.month, due.on, due.baseline, due.late),
                         ("2026-12", datetime.date(2026, 12, 31), True, []))

    def test_a_month_checked_in_points_at_the_next(self):
        due = real.due(PLAN, LOG[:1], datetime.date(2026, 12, 31))
        self.assertEqual((due.month, due.on, due.baseline), ("2027-01", datetime.date(2027, 1, 31), False))

    def test_past_months_with_no_check_in_are_late(self):
        due = real.due(PLAN, LOG, datetime.date(2027, 5, 10))
        self.assertEqual((due.month, due.late), ("2027-05", ["2027-03", "2027-04"]))

    def test_payday_is_the_next_first_of_a_month_with_what_to_save(self):
        self.assertEqual(real.due(PLAN, [], datetime.date(2026, 12, 15)).payday, datetime.date(2027, 1, 1))
        due = real.due(PLAN, LOG[:1], datetime.date(2027, 1, 1))
        self.assertEqual((due.payday, due.save), (datetime.date(2027, 1, 1), PLAN["save_on_payday"]))


class Record(unittest.TestCase):
    def test_amounts_read_the_way_people_say_them(self):
        self.assertEqual(amount("3m"), 3 * M)
        self.assertEqual(amount("1.5M"), 1_500_000)
        self.assertEqual(amount("900k"), 900_000)
        self.assertEqual(amount("28.450.000"), 28_450_000)
        self.assertEqual(amount("0"), 0)
        with self.assertRaisesRegex(ValueError, "type it as 3m"):
            amount("abc")

    def test_a_check_in_is_appended_and_read_back(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "keeper.db"
            real.record(path, {"month": "2026-12", "savings": 0, "wallet": 1_500_000})
            real.record(path, {"month": "2027-01", "savings": 3 * M, "wallet": 2 * M,
                               "income": 28 * M, "note": "first \"real\" month"})
            self.assertEqual(real.load(path), [
                {"month": "2026-12", "savings": 0, "wallet": 1_500_000},
                {"month": "2027-01", "savings": 3 * M, "wallet": 2 * M, "income": 28 * M,
                 "note": "first \"real\" month"},
            ])

    def test_a_month_checked_in_again_replaces_the_old_one(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "keeper.db"
            real.record(path, {"month": "2026-12", "savings": 0, "wallet": 1_500_000})
            real.record(path, {"month": "2026-12", "savings": 0, "wallet": 1_200_000})
            self.assertEqual(real.load(path), [{"month": "2026-12", "savings": 0, "wallet": 1_200_000}])


if __name__ == "__main__":
    unittest.main()
