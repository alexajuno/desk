import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import timeline
from test_plan import PLAN

M = 1_000_000

BASE = {**PLAN, "event": [], "move": [], "freedom": {"return_rate": 0, "safe_rate": 0.04, "horizon": 2032},
        "life": [{"name": "cheap", "target": 100 * M}], "born": 1990}
MIX = [{"name": "deposit", "real": 0.02, "share": 0.25, "worst": 0},
       {"name": "index fund", "real": 0.06, "share": 0.75, "worst": -0.6}]


class Mix(unittest.TestCase):
    def test_the_return_is_each_assets_real_return_by_its_share(self):
        self.assertAlmostEqual(planner.return_rate({**BASE, "asset": MIX}), 0.05)

    def test_shares_need_not_add_up_to_one(self):
        assets = [{**MIX[0], "share": 1}, {**MIX[1], "share": 3}]
        self.assertAlmostEqual(planner.return_rate({**BASE, "asset": assets}), 0.05)

    def test_with_no_assets_the_freedom_return_holds(self):
        plan = {**BASE, "freedom": {**BASE["freedom"], "return_rate": 0.03}}
        self.assertAlmostEqual(planner.return_rate(plan), 0.03)

    def test_savings_grow_each_month_at_the_mix(self):
        self.assertAlmostEqual(planner.monthly_growth({**BASE, "asset": MIX}), 0.05 / 12)


class Places(unittest.TestCase):
    def test_each_asset_alone_gives_the_year_each_life_is_free(self):
        assets = [{"name": "cash", "real": 0, "share": 1}, {"name": "wild", "real": 0.5, "share": 0}]
        rows = timeline.places({**BASE, "asset": assets})
        self.assertEqual([(r.name, r.free["cheap"]) for r in rows[:2]], [("cash", 2029), ("wild", 2028)])

    def test_the_last_row_is_the_mix_on_every_move(self):
        move = {"name": "raise", "from": "2027-01", "income": {"salary": 40 * M}}
        plan = {**BASE, "asset": MIX, "move": [move]}
        last = timeline.places(plan)[-1]
        self.assertEqual(last.name, "your mix")
        self.assertIsNone(last.share)
        self.assertAlmostEqual(last.real, 0.05)
        self.assertEqual(last.free, timeline.walk(plan, [move]).free)

    def test_shares_read_as_parts_of_the_whole(self):
        assets = [{**MIX[0], "share": 1}, {**MIX[1], "share": 3}]
        rows = timeline.places({**BASE, "asset": assets})
        self.assertEqual([r.share for r in rows[:2]], [0.25, 0.75])

    def test_the_life_report_shows_where_savings_sit(self):
        self.assertIn("your mix", timeline.report({**BASE, "asset": MIX}))


if __name__ == "__main__":
    unittest.main()
