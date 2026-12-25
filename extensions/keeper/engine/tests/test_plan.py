import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner

M = 1_000_000

PLAN = {
    "start": "2027-01",
    "end": "2027-12",
    "savings": 0,
    "save_on_payday": 4 * M,
    "buffer_months": 3,
    "income": {"salary": 28 * M},
    "spend": {
        "room": 9 * M,
        "food": [4 * M, 5 * M],
        "subscriptions": 300_000,
        "going_out": 1_500_000,
        "shopping": 700_000,
    },
    "event": [{"month": "2027-02", "name": "Chuyến đi", "amount": -6 * M}],
    "move": [
        {"name": "a smaller room", "from": "2027-09", "spend": {"room": 6 * M}},
        {"name": "a lead role", "from": "2027-05", "income": {"salary": 36 * M}},
    ],
}


class Year(unittest.TestCase):
    def test_saving_4m_with_a_trip_ends_2027_at_42m(self):
        rows = planner.project(PLAN, [])
        self.assertEqual(rows[-1].savings, 42 * M)
        self.assertEqual(rows[1].savings, 2 * M)

    def test_left_on_paper_is_a_range_from_the_food_range(self):
        self.assertEqual(planner.left(PLAN, PLAN["income"], PLAN["spend"]), (11_500_000, 12_500_000))

    def test_buffer_is_three_months_of_middle_spending(self):
        self.assertEqual(planner.buffer_target(PLAN), 48 * M)


class Moves(unittest.TestCase):
    def test_each_move_stacks_on_the_ones_above_it(self):
        rows = planner.stack(PLAN)
        self.assertEqual([r.name for r in rows], ["plan", "a smaller room", "a lead role"])
        self.assertEqual([r.end for r in rows], [42 * M, 54 * M, 118 * M])

    def test_buffer_month_follows_the_moves(self):
        self.assertEqual([r.buffer for r in planner.stack(PLAN)], [None, "2027-12", "2027-08"])

    def test_money_a_move_frees_goes_to_savings_from_its_month(self):
        rows = planner.project(PLAN, PLAN["move"][1:])
        self.assertEqual(rows[3].saved, 4 * M)
        self.assertEqual(rows[4].saved, 12 * M)


TIMED = {
    **PLAN,
    "time": {"subject": {"work": {"kind": "labour", "hours": 38}, "sleep": {"kind": "live", "hours": 50}}},
    "move": [
        {"name": "a smaller room", "from": "2027-09", "spend": {"room": 6 * M},
         "hours": 12, "cost": 1_500_000, "week_hours": 2},
        {"name": "a lead role", "from": "2027-05", "income": {"salary": 36 * M}, "hours": 40},
    ],
}


class Hours(unittest.TestCase):
    def test_an_hour_of_work_sells_for_the_salary_over_the_sold_hours(self):
        self.assertEqual(planner.rate(TIMED), 170_040)
        self.assertEqual(planner.rate(TIMED, TIMED["move"], "2027-12"), 218_623)

    def test_freedom_is_how_many_months_savings_would_live_for(self):
        self.assertEqual([round(r.freedom, 1) for r in planner.stack(TIMED)], [2.6, 3.3, 7.3])

    def test_hours_you_choose_are_what_selling_and_sleep_leave(self):
        self.assertEqual(planner.chosen_hours(TIMED), 80)

    def test_no_sold_hours_means_no_price(self):
        self.assertIsNone(planner.rate(PLAN))

    def test_a_move_pays_its_one_off_cost_from_savings_in_its_month(self):
        rows = planner.project(TIMED, TIMED["move"][:1])
        self.assertEqual(rows[8].saved, 4 * M + 3 * M - 1_500_000)

    def test_a_year_of_a_move_prices_the_weekly_hours_it_costs(self):
        room, job = planner.stack(TIMED)[1:]
        self.assertEqual((room.year, room.hours), (36 * M - 1_500_000 - 2 * 52 * 170_040, 12 + 2 * 52))
        self.assertEqual((job.year, job.hours, job.per_hour), (96 * M, 40, 2_400_000))


if __name__ == "__main__":
    unittest.main()
