import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from decisions import wishes
from doors import entries
from ledger import told

NOW = datetime.datetime(2026, 12, 24, 15, 0)


class SpendTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.told = Path(folder.name) / "keeper.db"

    def spend(self, **given):
        return entries.spend(self.told, NOW, {"name": "Noodles", "price": "45k", "line": "food", "at": "2026-12-24T12:10", **given})

    def test_a_spend_is_kept_as_cash_told(self):
        id = self.spend()["id"]
        fact = told.load(self.told)[0]
        self.assertEqual((fact.id, fact.what, fact.amount, fact.use, fact.name, fact.at), (id, told.CASH, 45_000, "food", "Noodles", "2026-12-24 12:10"))

    def test_a_spend_needs_a_name_and_an_amount_it_can_read(self):
        with self.assertRaisesRegex(ValueError, "say what it was"):
            self.spend(name=" ")
        with self.assertRaisesRegex(ValueError, "can't read"):
            self.spend(price="lots")
        self.assertEqual(told.load(self.told), [])

    def test_a_spend_is_taken_back_and_can_be_put_back_as_it_was(self):
        was = entries.unspend(self.told, NOW, self.spend()["id"])
        self.assertEqual(told.load(self.told), [])
        self.assertEqual(was, {"name": "Noodles", "price": "45000", "line": "food", "at": "2026-12-24T12:10:00"})

    def test_told_hours_are_not_taken_back_as_a_spend(self):
        hours = told.spent(self.told, NOW, NOW - datetime.timedelta(hours=2), NOW - datetime.timedelta(hours=1), "leisure", "a walk")
        with self.assertRaisesRegex(ValueError, "no spend"):
            entries.unspend(self.told, NOW, hours.id)


class WishTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "keeper.db"
        self.plan = planner.load(ROOT / "examples" / "plan.toml")

    def wish(self, **given):
        return entries.wish(self.path, NOW, {"name": "Desk lamp", "price": "900k", "lasts": 5, **given})["id"]

    def seen(self):
        return entries.wished(self.plan, wishes.load(self.path), [], [], NOW)

    def test_a_wish_is_kept_with_its_price_and_how_long_it_lasts(self):
        id = self.wish()
        found = wishes.load(self.path)[0]
        self.assertEqual((found.id, found.name, found.price, found.lasts, found.since, found.state), (id, "Desk lamp", 900_000, 5, "2026-12-24", "open"))

    def test_a_wish_is_shown_with_its_answer_and_what_it_costs_a_month(self):
        id = self.wish()
        shown = self.seen()["wishes"]
        self.assertEqual([(w["id"], w["name"], w["price"], w["say"], w["month"], w["worth"]) for w in shown], [(id, "Desk lamp", 900_000, "ask", 15_000, None)])
        self.assertIn("15k", shown[0]["why"])

    def test_saying_what_it_is_worth_gives_an_answer(self):
        id = self.wish()
        entries.weigh(self.path, id, "10k")
        shown = self.seen()["wishes"][0]
        self.assertEqual((shown["say"], shown["worth"]), ("no", 10_000))

    def test_a_dropped_wish_is_shown_no_more_and_stays_on_record(self):
        entries.unwish(self.path, NOW, self.wish())
        self.assertEqual(self.seen()["wishes"], [])
        self.assertEqual(wishes.load(self.path)[0].state, "dropped")


if __name__ == "__main__":
    unittest.main()
