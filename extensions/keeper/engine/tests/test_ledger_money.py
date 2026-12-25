import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import bank, money, told
from ledger.bank import Transaction
from ledger.diary import Answer
from ledger.orders import Order

NOW = datetime.datetime(2026, 12, 22, 23)


def paid(id, at, spent, text="thanh toan QR"):
    return Transaction(id, f"2026-12-{at}:00", spent, 0, 500_000, text)


def yes(at):
    return Answer(1, f"2026-12-{at}:00", "phở", 100_000, "food", "yes", "")


class Money(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "keeper.db"

    def rows(self, kept=(), logs=None, diary=()):
        found = money.rows(logs or {}, kept, diary, [], told.load(self.path))
        return [(r.name, r.use, r.amount, r.guess) for r in found]

    def test_a_logged_order_and_its_payment_are_one_row(self):
        logs = {"food": [Order("2026-12-17", 142_600, "3× cơm", "2026-12-17 18:05", "Cơm Nhà")]}
        self.assertEqual(self.rows([paid(1, "17 19:15", 143_000)], logs), [("Cơm Nhà", "food", 142_600, False)])

    def test_the_first_workday_noon_payment_is_guessed_to_be_lunch_and_the_next_is_not(self):
        self.assertEqual(self.rows([paid(1, "22 12:10", 55_000), paid(2, "22 12:20", 60_000)]),
                         [("Lunch near work", "food", 55_000, True), ("QR payment", None, 60_000, True)])

    def test_an_evening_payment_soon_after_an_order_is_the_order(self):
        self.assertEqual(self.rows([paid(1, "22 19:10", 136_000)], diary=[yes("22 18:00")]), [("Food delivery", "food", 136_000, True)])

    def test_a_delivery_goes_by_the_name_the_plan_gives_its_app(self):
        found = money.rows({}, [paid(1, "22 19:10", 136_000)], [yes("22 18:00")], [], [], app="MealBox")
        self.assertEqual([(r.name, r.use) for r in found], [("MealBox", "food")])

    def test_a_named_payment_takes_the_name_the_line_and_the_outing(self):
        told.name(self.path, NOW, 2, "going_out", "snacks", "board games")
        found = money.rows({}, [paid(2, "22 20:00", 84_000)], [], [], told.load(self.path))[0]
        self.assertEqual((found.name, found.use, found.event, found.guess), ("snacks", "going_out", "board games", False))

    def test_money_moved_is_not_spending_and_cash_is(self):
        told.name(self.path, NOW, 1, "moved", "cash machine")
        told.cash(self.path, NOW, datetime.datetime(2026, 12, 22, 20), 75_000, "going_out", "tea")
        kept = [paid(1, "22 10:00", 500_000)]
        self.assertEqual(self.rows(kept), [("tea", "going_out", 75_000, False)])
        self.assertEqual([t.spent for t in money.counted(kept, told.load(self.path))], [0, 75_000])
        self.assertEqual(money.counted(kept, told.load(self.path))[-1].balance, 500_000)

    def test_a_fix_changes_only_what_it_says_and_the_last_one_wins(self):
        logs = {"food": [Order("2026-12-17", 142_600, "3× cơm", "2026-12-17 18:05", "Cơm Nhà")]}
        id = "order:2026-12-17 18:05:142600"
        told.fix(self.path, NOW, id, name="Cơm Nhà for two", amount=75_000)
        self.assertEqual(self.rows(logs=logs), [("Cơm Nhà for two", "food", 75_000, False)])
        told.fix(self.path, NOW, id, line="going_out", at=datetime.datetime(2026, 12, 18, 20))
        found = money.rows(logs, [], [], [], told.load(self.path))[0]
        self.assertEqual((found.name, found.use, found.amount, str(found.day)), ("Cơm Nhà for two", "going_out", 75_000, "2026-12-18"))

    def test_an_order_keeps_its_fix_once_its_bank_payment_comes(self):
        logs = {"food": [Order("2026-12-17", 142_600, "3× cơm", "2026-12-17 18:05", "Cơm Nhà")]}
        told.fix(self.path, NOW, "order:2026-12-17 18:05:142600", name="dinner", amount=75_000)
        told.fix(self.path, NOW, "bank:1", line="going_out")
        self.assertEqual(self.rows([paid(1, "17 19:15", 143_000)], logs), [("dinner", "going_out", 75_000, False)])

    def test_what_is_dropped_is_in_no_sum_and_can_come_back(self):
        kept = [paid(1, "22 12:10", 55_000), paid(2, "22 12:20", 60_000)]
        cash = told.cash(self.path, NOW, datetime.datetime(2026, 12, 22, 20), 75_000, "going_out", "tea")
        told.fix(self.path, NOW, "bank:1", "moved")
        told.fix(self.path, NOW, f"told:{cash.id}", "moved")
        self.assertEqual(self.rows(kept), [("Lunch near work", "food", 60_000, True)])
        self.assertEqual([t.spent for t in money.counted(kept, told.load(self.path))], [0, 60_000])
        self.assertEqual(len(money.rows({}, kept, [], [], told.load(self.path), dropped=True)), 3)
        told.fix(self.path, NOW, "bank:1", "food", "lunch")
        self.assertEqual(self.rows(kept)[0], ("lunch", "food", 55_000, False))
        self.assertEqual([t.spent for t in money.counted(kept, told.load(self.path))], [55_000, 60_000])

    def test_a_changed_amount_counts_against_the_week_and_leaves_the_balance(self):
        kept = [paid(1, "22 20:00", 300_000)]
        cash = told.cash(self.path, NOW, datetime.datetime(2026, 12, 22, 21), 75_000, "going_out", "tea")
        told.fix(self.path, NOW, "bank:1", amount=150_000)
        told.fix(self.path, NOW, f"told:{cash.id}", amount=40_000)
        self.assertEqual([(t.id, t.spent, t.balance) for t in money.counted(kept, told.load(self.path))], [(1, 150_000, 500_000), (-cash.id, 40_000, 500_000)])

    def test_a_fix_says_something(self):
        for given in ({}, {"line": "rent"}, {"at": datetime.datetime(2027, 1, 1)}, {"amount": -1}):
            with self.assertRaises(ValueError):
                told.fix(self.path, NOW, "bank:1", **given)
        self.assertEqual(told.load(self.path), [])


if __name__ == "__main__":
    unittest.main()
