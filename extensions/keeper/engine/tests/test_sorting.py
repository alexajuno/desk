import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import days, kinds
from ledger.days import LAPTOP, Span

RULES = """phone_skip = []
work = 'SHOP'
work_name = "The shop"
[words]
[[window]]
title = 'video'
name = "Video"
use = "leisure"
[phone]
"""
SUBJECTS = {"work": {"kind": "labour", "hours": 34, "folders": []}}
HOUR = 3600


class Sorter(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.rules, self.desk = Path(folder.name) / "kinds.toml", Path(folder.name) / "none.sqlite"
        self.rules.write_text(RULES)

    def test_one_sorter_serves_until_the_rules_or_the_budget_change(self):
        first = kinds.sorter(self.rules, SUBJECTS, self.desk)
        self.assertIs(kinds.sorter(self.rules, SUBJECTS, self.desk), first)
        self.assertEqual((first.window("Firefox", "SHOP list").name, first.window("Firefox", "a video").use), ("The shop", "leisure"))
        self.rules.write_text(RULES.replace('"leisure"', '"other"') + "\n")
        self.assertEqual(kinds.sorter(self.rules, SUBJECTS, self.desk).window("Firefox", "a video").use, "other")
        self.assertIsNot(kinds.sorter(self.rules, {**SUBJECTS, "talk": {"kind": "leisure", "hours": 1}}, self.desk), first)


class LeftOn(unittest.TestCase):
    def test_a_stretch_loses_only_the_gaps_it_meets(self):
        limit = 3 * HOUR
        spans = [Span(LAPTOP, 0, HOUR, "a"), Span(LAPTOP, HOUR, 9 * HOUR, "b"), Span(LAPTOP, 20 * HOUR, 60, "c"), Span(LAPTOP, 21 * HOUR, 0, "none")]
        touches = [0, 2 * HOUR, 8 * HOUR, 20 * HOUR]
        found = days.in_use(spans, touches, 21 * HOUR, limit)
        self.assertEqual([(s.app, s.start, s.end) for s in found], [("a", 0, HOUR), ("b", HOUR, 2 * HOUR), ("c", 20 * HOUR, 20 * HOUR + 60)])
        self.assertIs(found[0], spans[0])


if __name__ == "__main__":
    unittest.main()
