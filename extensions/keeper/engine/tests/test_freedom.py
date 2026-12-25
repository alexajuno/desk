import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from test_plan import PLAN

M = 1_000_000
TOWN = {"name": "a smaller town", "spend": {"room": 4 * M, "food": 3 * M, "going_out": 800_000}}
ROOMY = {"name": "with more room", "target": 18_000 * M}
FREE = {**PLAN, "freedom": {"return_rate": 0.03, "safe_rate": 0.04}, "move": [],
        "life": [{"name": "as now"}, TOWN, ROOMY]}


class Target(unittest.TestCase):
    def test_free_is_25_years_of_a_lifes_spending_at_4_percent(self):
        self.assertEqual(planner.free_at(FREE, {"name": "as now"}), 4_800 * M)

    def test_a_life_changes_the_spending_lines_it_names(self):
        self.assertEqual(planner.life_monthly(FREE, TOWN), 8_800_000)
        self.assertEqual(planner.free_at(FREE, TOWN), 2_640 * M)

    def test_a_life_given_as_a_target_reads_as_the_month_it_pays_for(self):
        self.assertEqual(planner.life_monthly(FREE, ROOMY), 60 * M)
        self.assertEqual(planner.free_at(FREE, ROOMY), 18_000 * M)

    def test_savings_pay_a_share_of_the_month(self):
        self.assertAlmostEqual(planner.paid_share(FREE, 160 * M), 160 * M * 0.04 / 12 / (16 * M))


class Years(unittest.TestCase):
    def test_years_to_a_target_at_a_monthly_pace(self):
        self.assertEqual(planner.years_to(360 * M, 0, 3 * M, 0), 10.0)
        self.assertLess(planner.years_to(360 * M, 0, 3 * M, 0.03), 10.0)

    def test_no_pace_never_gets_there(self):
        self.assertIsNone(planner.years_to(36 * M, 0, 0, 0.0))


class Growth(unittest.TestCase):
    def test_savings_earn_the_real_return_each_month(self):
        rows = planner.project(FREE, [])
        self.assertEqual(rows[0].savings, 4 * M)
        feb = 4 * M + round(4 * M * 0.0025) - 2 * M
        self.assertEqual(rows[1].savings, feb)
        self.assertEqual(rows[2].savings, feb + round(feb * 0.0025) + 4 * M)


if __name__ == "__main__":
    unittest.main()
