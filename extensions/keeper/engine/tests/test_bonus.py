import datetime
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import real
from budget import timeline
from test_plan import PLAN

M = 1_000_000
SALARY = 28 * M
QUARTER = 7 * M
PAID = {**PLAN, "event": [], "bonus": [{"name": "13th month", "months": 1, "paid": [1]},
                                       {"name": "summer bonus", "months": 0.25, "paid": [1, 8]}]}


class Bonus(unittest.TestCase):
    def test_each_bonus_lands_as_an_event_in_its_months(self):
        self.assertEqual(planner.events_in(PAID, "2027-01"),
                         [{"month": "2027-01", "name": "13th month", "amount": SALARY},
                          {"month": "2027-01", "name": "summer bonus", "amount": QUARTER}])
        self.assertEqual(planner.events_in(PAID, "2027-08"), [{"month": "2027-08", "name": "summer bonus", "amount": QUARTER}])
        self.assertEqual(planner.events_in(PAID, "2027-02"), [])

    def test_a_bonus_is_saved_the_month_it_lands(self):
        self.assertEqual(planner.project(PAID, [])[0].saved, 4 * M + SALARY + QUARTER)

    def test_a_month_with_bonuses_is_paid_more(self):
        self.assertEqual(planner.paid_in(PAID, "2027-01"), SALARY * 2 + QUARTER)
        self.assertEqual(planner.paid_in(PAID, "2027-08"), SALARY + QUARTER)
        self.assertEqual(planner.paid_in(PAID, "2027-03"), SALARY)

    def test_a_check_in_without_income_counts_the_bonuses_in_their_month(self):
        log = [{"month": "2026-12", "savings": 0, "wallet": 0},
               {"month": "2027-01", "savings": 4 * M + SALARY + QUARTER, "wallet": 0}]
        self.assertEqual(real.months_from(PAID, log)[0].spent, SALARY - 4 * M)

    def test_the_hour_price_counts_every_bonus_month(self):
        plan = {**PAID, "time": {"subject": {"work": {"kind": "labour", "hours": 38}}}}
        self.assertEqual(planner.rate(plan), SALARY * 27 // 2 // (38 * 52))

    def test_the_years_ahead_get_them_every_year_with_the_raise(self):
        plan = {**PAID, "move": [], "freedom": {"return_rate": 0, "safe_rate": 0.04, "horizon": 2029,
                                                 "raise": 0.1, "raise_until": 2030}}
        path = timeline.walk(plan, [])
        raised = SALARY + 2_800_000
        self.assertEqual(path.years[1].savings - path.years[0].savings,
                         12 * (4 * M + 2_800_000) + raised + 2 * round(0.25 * raised))

    def test_a_payday_that_brings_bonuses_says_to_save_them_too(self):
        self.assertEqual(real.due(PAID, [], datetime.date(2026, 12, 15)).bonus, SALARY + QUARTER)
        self.assertEqual(real.due(PAID, [], datetime.date(2027, 2, 15)).bonus, 0)

    def test_no_bonus_means_no_bonus(self):
        self.assertEqual(planner.paid_in(PLAN, "2027-01"), SALARY)


if __name__ == "__main__":
    unittest.main()
