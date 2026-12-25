import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import fmt

M = 1_000_000


class Money(unittest.TestCase):
    def test_millions_read_at_the_precision_a_decision_needs(self):
        self.assertEqual(fmt.money(118_300_000), "118M")
        self.assertEqual(fmt.money(48_200_000), "48.2M")
        self.assertEqual(fmt.money(27_400_000), "27.4M")
        self.assertEqual(fmt.money(7_600_000), "7.6M")
        self.assertEqual(fmt.money(3 * M), "3M")
        self.assertEqual(fmt.money(-6 * M), "−6M")
        self.assertEqual(fmt.money(640_000), "640k")
        self.assertEqual(fmt.money(0), "0")
        self.assertEqual(fmt.money(3_840_000_000), "3.8B")
        self.assertEqual(fmt.money(18_000_000_000), "18B")

    def test_dollars_keep_two_figures(self):
        self.assertEqual(fmt.usd(3_140), "$3,100")
        self.assertEqual(fmt.usd(764), "$760")
        self.assertEqual(fmt.usd(43.3), "$43")
        self.assertEqual(fmt.usd(0.2), "<$1")
        self.assertEqual(fmt.usd(0), "$0")

    def test_a_range_shares_one_unit(self):
        self.assertEqual(fmt.money_range((7_200_000, 8_400_000)), "7.2–8.4M")
        self.assertEqual(fmt.money_range((600_000, 1_400_000)), "600k–1.4M")
        self.assertEqual(fmt.money_range((3 * M, 3 * M)), "3M")


class Table(unittest.TestCase):
    def test_first_column_left_the_rest_right(self):
        self.assertEqual(fmt.table(("A", "B"), [("room", "−9M"), ("food", "−4.2M")]),
                         "A         B\nroom    −9M\nfood  −4.2M")


if __name__ == "__main__":
    unittest.main()
