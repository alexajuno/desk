import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import timeline
from test_plan import PLAN

M = 1_000_000
B = 1_000 * M

BASE = {**PLAN, "event": [], "move": [], "freedom": {"return_rate": 0, "safe_rate": 0.04, "horizon": 2032},
        "life": [{"name": "as now"}, {"name": "cheap", "target": 100 * M}], "born": 1990}


class Years(unittest.TestCase):
    def test_savings_run_month_by_month_past_the_plan_at_its_pace(self):
        path = timeline.walk(BASE, [])
        self.assertEqual([y.year for y in path.years], [2027, 2028, 2029, 2030, 2031, 2032])
        self.assertEqual(path.years[0].savings, 48 * M)
        self.assertEqual(path.years[-1].savings, 6 * 48 * M)

    def test_age_is_the_year_less_the_birth_year(self):
        self.assertEqual(timeline.walk(BASE, []).years[0].age, 37)


class Items(unittest.TestCase):
    def test_an_item_is_bought_in_its_year_once_savings_cover_it(self):
        plan = {**BASE, "item": [{"name": "camera", "price": 60 * M, "year": 2028}]}
        path = timeline.walk(plan, [])
        self.assertEqual(path.bought["camera"], "2028-03")
        self.assertEqual(path.years[1].savings, 96 * M - 60 * M)

    def test_items_wait_their_turn_in_the_order_they_are_wanted(self):
        plan = {**BASE, "item": [{"name": "big", "price": 100 * M, "year": 2028},
                                 {"name": "small", "price": 1 * M, "year": 2027}]}
        path = timeline.walk(plan, [])
        self.assertEqual(path.bought["small"], "2027-01")
        self.assertEqual(path.bought["big"], "2029-02")

    def test_an_item_that_changes_spending_frees_money_into_savings_from_then(self):
        house = {"name": "house", "price": 30 * M, "year": 2027, "spend": {"room": 0}}
        path = timeline.walk({**BASE, "item": [house]}, [])
        self.assertEqual(path.bought["house"], "2027-08")
        self.assertEqual(path.years[0].savings, 32 * M - 30 * M + 4 * (4 * M + 9 * M))

    def test_an_item_never_affordable_stays_unbought(self):
        plan = {**BASE, "item": [{"name": "yacht", "price": 100 * B, "year": 2027}]}
        self.assertIsNone(timeline.walk(plan, []).bought["yacht"])


class Free(unittest.TestCase):
    def test_a_life_is_free_the_first_year_savings_reach_its_number(self):
        path = timeline.walk(BASE, [])
        self.assertEqual(path.free, {"as now": None, "cheap": 2029})

    def test_an_item_that_cuts_a_lifes_spending_lowers_its_number(self):
        house = {"name": "house", "price": 1 * M, "year": 2027, "spend": {"room": 0}, "lives": ["as now"]}
        plan = {**BASE, "item": [house]}
        path = timeline.walk(plan, [])
        self.assertEqual(path.targets["as now"], round(7 * M * 12 / 0.04))


class Raise(unittest.TestCase):
    RAISED = {**BASE, "freedom": {**BASE["freedom"], "raise": 0.1, "raise_until": 2029}}

    def test_with_no_raise_pay_stays_flat(self):
        self.assertEqual(timeline.raised(BASE, 28 * M, 2030), 0)

    def test_a_raise_compounds_each_year_past_the_plan(self):
        self.assertEqual(timeline.raised(self.RAISED, 28 * M, 2027), 0)
        self.assertEqual(timeline.raised(self.RAISED, 28 * M, 2028), 2_800_000)
        self.assertEqual(timeline.raised(self.RAISED, 28 * M, 2029), 5_880_000)

    def test_raises_stop_after_their_last_year(self):
        self.assertEqual(timeline.raised(self.RAISED, 28 * M, 2032), 5_880_000)

    def test_the_raise_goes_to_savings(self):
        path = timeline.walk(self.RAISED, [])
        self.assertEqual(path.years[1].savings, 48 * M + 12 * (4 * M + 2_800_000))


class Pays(unittest.TestCase):
    def test_a_spending_line_an_item_adds_counts_as_a_cost(self):
        self.assertEqual(timeline.item_freed(BASE, [], {"name": "panel", "spend": {"power": 100_000}}), -100_000)

    def test_payback_is_the_price_over_what_it_frees_a_month(self):
        item = {"name": "panel", "price": 3 * M, "spend": {"subscriptions": 0}}
        self.assertAlmostEqual(timeline.payback(BASE, [], item), 10.0)

    def test_hours_given_back_a_week_count_at_the_hour_price(self):
        plan = {**BASE, "time": {"subject": {"work": {"kind": "labour", "hours": 38}}}}
        item = {"name": "panel", "price": 1 * M, "week_hours": 1}
        self.assertEqual(timeline.item_return(plan, [], item), round(52 / 12 * planner.rate(plan)))

    def test_nothing_freed_never_pays_back(self):
        self.assertIsNone(timeline.payback(BASE, [], {"name": "panel", "price": 1 * M, "spend": {"power": 1}}))

    def test_an_invest_item_that_does_not_pay_back_in_its_life_is_never_bought(self):
        panel = {"name": "panel", "kind": "invest", "price": 40 * M, "year": 2027, "lasts": 5,
              "spend": {"subscriptions": 200_000}}
        plan = {**BASE, "item": [panel]}
        self.assertFalse(timeline.pays(plan, [], panel))
        self.assertIsNone(timeline.walk(plan, []).bought["panel"])

    def test_an_invest_item_that_pays_back_is_bought(self):
        panel = {"name": "panel", "kind": "invest", "price": 3 * M, "year": 2027, "lasts": 5, "spend": {"subscriptions": 0}}
        plan = {**BASE, "item": [panel]}
        self.assertTrue(timeline.pays(plan, [], panel))
        self.assertEqual(timeline.walk(plan, []).bought["panel"], "2027-01")

    def test_a_live_item_is_bought_whatever_it_frees(self):
        trip = {"name": "trip", "price": 3 * M, "year": 2027}
        self.assertIsNone(timeline.pays({**BASE, "item": [trip]}, [], trip))
        self.assertEqual(timeline.walk({**BASE, "item": [trip]}, []).bought["trip"], "2027-01")


if __name__ == "__main__":
    unittest.main()


class Later(unittest.TestCase):
    LEAD = {"name": "a lead role", "from": "2029-01", "income": {"salary": 38 * M}}

    def test_a_move_after_the_plan_changes_savings_from_its_month(self):
        path = timeline.walk(BASE, [self.LEAD])
        self.assertEqual(path.years[1].savings, 96 * M)
        self.assertEqual(path.years[2].savings, 96 * M + 12 * 14 * M)

    def test_a_later_job_starts_its_raises_from_its_own_year(self):
        plan = {**BASE, "freedom": {**BASE["freedom"], "raise": 0.1, "raise_until": 2032}}
        years = timeline.walk(plan, [self.LEAD]).years
        self.assertEqual(years[2].savings - years[1].savings, 12 * 14 * M)
        self.assertEqual(years[3].savings - years[2].savings, 12 * (14 * M + 3_800_000))

    def test_a_move_with_its_own_tax_is_taxed_by_it(self):
        law = {"deduction": 0, "insurance": 0, "brackets": [[float("inf"), 0.1]]}
        there = {**self.LEAD, "tax": {"brackets": [[float("inf"), 0]]}}
        years = timeline.walk({**BASE, "tax": law}, [there]).years
        self.assertEqual(years[2].savings - years[1].savings, 12 * (4 * M + 38 * M - 25_200_000))

    def test_a_move_can_drop_the_bonuses(self):
        plan = {**BASE, "bonus": [{"name": "13th month", "months": 1, "paid": [1]}]}
        years = timeline.walk(plan, [{**self.LEAD, "bonus": []}]).years
        self.assertEqual(years[1].savings - years[0].savings, 12 * 4 * M + 28 * M)
        self.assertEqual(years[2].savings - years[1].savings, 12 * 14 * M)

    def test_the_years_moves_table_leaves_out_moves_after_the_plan(self):
        plan = {**BASE, "move": [self.LEAD]}
        self.assertEqual([s.name for s in planner.stack(plan)], ["plan"])

    def test_a_later_move_shows_its_month_in_money(self):
        [row] = timeline.later({**BASE, "move": [self.LEAD]})
        self.assertEqual((row.name, row.start, row.gross, row.net), ("a lead role", "2029-01", 38 * M, 38 * M))
        self.assertEqual(row.left, 38 * M - planner.spend_in(BASE))
