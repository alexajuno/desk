import datetime
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from budget import plan as planner
from budget import real
from test_command import Door

NOW = datetime.datetime(2026, 12, 21, 12)


class Money(Door):
    def look(self, on=None, now=NOW):
        return self.pages().money(now, on)

    def test_the_month_so_far_runs_to_today(self):
        found = self.look()
        self.assertEqual((found["month"], found["days"], len(found["spent"]), found["spent"][-1]), ("2026-12", 31, 21, 95_000))
        self.assertTrue(found["present"])

    def test_a_month_that_is_over_is_whole_and_has_no_week_in_it(self):
        found = self.look(datetime.date(2026, 12, 1), datetime.datetime(2027, 1, 4, 12))
        self.assertEqual((found["month"], len(found["spent"]), found["spent"][18], found["spent"][19]), ("2026-12", 31, 0, 95_000))
        self.assertEqual((found["present"], found["week"]), (False, None))

    def test_a_month_to_come_has_nothing_spent(self):
        found = self.look(datetime.date(2027, 2, 1))
        self.assertEqual((found["month"], found["days"], found["spent"]), ("2027-02", 28, []))

    def test_the_months_start_at_the_first_with_a_payment_and_say_since_when_the_bank_is_read(self):
        found = self.look(now=datetime.datetime(2027, 2, 4, 12))
        self.assertEqual([(m["month"], sum(m["lines"].values())) for m in found["months"]], [("2026-12", 95_000), ("2027-01", 0), ("2027-02", 0)])
        self.assertEqual(found["since"], "2026-12-20")

    def test_only_the_budgets_asked_for_are_drawn_against_their_own_plan(self):
        whole, food = self.look(), self.pages().money(NOW, None, ("food",))
        self.assertEqual((food["whole"], food["spent"][-1]), (whole["budget"]["food"], whole["lines"]["food"]))
        rest = self.pages().money(NOW, None, ("food",), True)
        self.assertEqual((rest["whole"], rest["spent"][-1]), (whole["whole"] - food["whole"], whole["spent"][-1] - food["spent"][-1]))
        self.assertEqual(rest["lines"], whole["lines"])

    def test_runway_is_nothing_until_a_check_in_says_what_is_saved(self):
        found = self.look()["runway"]
        self.assertEqual((found["savings"], found["months"]), (0, 0))
        real.record(self.paths.db, {"month": "2026-12", "savings": 4_000_000, "wallet": 0})
        found = self.look()["runway"]
        self.assertAlmostEqual(found["months"], 4_000_000 / planner.spend_in(planner.load(self.plan)))

    def test_the_year_ahead_is_one_point_a_month_and_never_shorter_with_the_moves(self):
        ahead = self.look()["runway"]["ahead"]
        self.assertEqual((ahead[0]["month"], ahead[-1]["month"], len(ahead)), ("2027-01", "2027-12", 12))
        self.assertGreater(ahead[-1]["plan"], ahead[0]["plan"])
        self.assertGreaterEqual(ahead[-1]["moves"], ahead[-1]["plan"])

    def test_each_life_has_the_year_it_is_free(self):
        lives = self.look()["runway"]["lives"]
        self.assertEqual([x["name"] for x in lives], [x["name"] for x in planner.load(self.plan)["life"]])
        self.assertTrue(all(x["moves"] is None or x["plan"] is None or x["moves"] <= x["plan"] for x in lives))


if __name__ == "__main__":
    unittest.main()
