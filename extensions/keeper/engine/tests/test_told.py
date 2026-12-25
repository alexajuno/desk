import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import told

NOW = datetime.datetime(2026, 12, 20, 21)


def at(hour, minute=0, day=19):
    return datetime.datetime(2026, 12, day, hour, minute)


class Told(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "keeper.db"

    def names(self):
        return [f.name or f.of for f in told.load(self.path)]

    def walk(self):
        return told.spent(self.path, NOW, at(14), at(16, 45), "leisure", "a walk", event="walk")

    def test_what_was_told_is_read_back(self):
        self.walk()
        fact = told.load(self.path)[0]
        self.assertEqual((fact.start, fact.end, fact.use, fact.event), (at(14), at(16, 45), "leisure", "walk"))

    def test_undo_takes_back_the_last_and_undoing_an_undo_puts_it_back(self):
        self.walk()
        told.cash(self.path, NOW, at(14, 30), 90_000, "going_out", "coffee")
        told.undo(self.path, NOW)
        self.assertEqual(self.names(), ["a walk"])
        told.undo(self.path, NOW, 3)
        self.assertEqual(self.names(), ["a walk", "coffee"])
        self.assertEqual(len(told.everything(self.path)), 4)

    def test_one_already_taken_back_is_refused(self):
        self.walk()
        told.undo(self.path, NOW, 1)
        for id in (1, 9):
            with self.assertRaises(ValueError):
                told.undo(self.path, NOW, id)

    def test_hours_told_twice_are_refused(self):
        self.walk()
        with self.assertRaisesRegex(ValueError, "already a walk"):
            told.spent(self.path, NOW, at(16), at(17), "leisure", "coffee")

    def test_what_makes_no_sense_is_refused(self):
        for start, end, use, name in ((at(16), at(14), "leisure", "x"), (at(14), at(15), "fun", "x"), (at(14), at(15), "leisure", " "),
                                      (at(20, day=21), at(21, day=21), "leisure", "x")):
            with self.assertRaises(ValueError):
                told.spent(self.path, NOW, start, end, use, name)
        self.assertFalse(self.path.exists())

    def test_the_last_balance_of_each_account_counts(self):
        told.balance(self.path, NOW, "Blue Bank", 2_100_000, "2026-12-18")
        told.balance(self.path, NOW, "Blue Bank", 2_600_000, "2026-12-19")
        self.assertEqual([(f.name, f.amount) for f in told.balances(told.load(self.path))], [("Blue Bank", 2_600_000)])


if __name__ == "__main__":
    unittest.main()
