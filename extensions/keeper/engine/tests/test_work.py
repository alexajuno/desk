import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import work
from test_plan import PLAN

M = 1_000_000

WORK = {
    "day_hours": 8,
    "lunch_hours": 1,
    "public_holidays": 11,
    "leave_days": 15,
    "leave_used": 15,
    "leave_bonus": 400_000,
    "wfh_days": 40,
    "commute_minutes": 20,
}
SCHEDULED = {**PLAN, "work": WORK, "move": []}


class Year(unittest.TestCase):
    def test_2027_has_261_weekdays(self):
        self.assertEqual(work.weekdays(2027), 261)

    def test_days_worked_are_weekdays_less_holidays_and_leave(self):
        days = work.days(WORK, 2027)
        self.assertEqual((days.worked, days.office, days.home), (235, 195, 40))

    def test_hours_sold_held_and_spent_on_the_road(self):
        hours = work.hours(WORK, 2027)
        self.assertEqual(hours.sold, 1880)
        self.assertEqual(hours.lunch, 195)
        self.assertAlmostEqual(hours.commute, 195 * 40 / 60)


class Price(unittest.TestCase):
    def test_an_hour_sells_for_a_years_salary_over_the_hours_really_worked(self):
        self.assertEqual(planner.rate(SCHEDULED), 28 * M * 12 // 1880)

    def test_a_leave_day_kept_pays_its_bonus_so_taking_it_buys_hours_at_that_price(self):
        self.assertEqual(work.leave_hour_price(WORK), 50_000)

    def test_leave_left_unused_pays_out_in_the_last_month(self):
        plan = {**SCHEDULED, "work": {**WORK, "leave_used": 10}}
        rows = planner.project(plan, [])
        self.assertEqual(rows[-1].saved, 4 * M + 5 * 400_000)


class Moves(unittest.TestCase):
    def test_a_move_that_changes_the_commute_is_priced_in_road_hours(self):
        farther = {"name": "farther room", "from": "2027-09", "spend": {"room": 6 * M},
                   "work": {"commute_minutes": 38}}
        plan = {**SCHEDULED, "move": [farther]}
        _, room = planner.stack(plan)
        road = 195 * 2 * 18 / 60
        self.assertEqual(room.hours, round(road))
        self.assertEqual(room.year, 36 * M - round(road * planner.rate(plan)))


if __name__ == "__main__":
    unittest.main()
