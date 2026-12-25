import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import spending
from ledger import orders
from ledger.row import MONEY, Row
from test_plan import PLAN

FOOD = """# Orders

| Date | Shop | Items | Paid | Rating | Note |
|---|---|---|---|---|---|
| 2026-12-10 19:10 | Trà Góc Phố | 2× trà chanh | 52.000đ | | drinks |
| 2026-12-10 19:05 | Cơm Nhà | 2× cơm gà | 134.500đ | | dinner |
| 2026-11-24 12:40 | Bếp Xanh | 3× cơm rang | 171.000đ | | |
| 2026-09-14 | Lò Bánh | Set gà | not read | | |

## Shops seen

| 2026-12-01 | not | an | order | | |
"""

SHOPPING = """| Date | Shop | Items | Paid | Status | Note |
|---|---|---|---|---|---|
| 2026-12-09 | Corner Shop | Kettle | 1.246.370đ COD | placed, order A1 | |
| 2026-12-08 | Bike Shop | Helmet | 820.000đ COD | placed, order A2 | |
| 2026-12-04 | Lamp Shop | Lamp | 415.000đ COD | placed; out of stock, cancelled by the shop | |
| 2026-12-02 | Corner Shop | Shelf | 208.900đ COD | delivered 5/12, return requested 6/12 | |
"""


def plan_with_logs(folder):
    food, shopping = Path(folder) / "food.md", Path(folder) / "shopping.md"
    food.write_text(FOOD)
    shopping.write_text(SHOPPING)
    return {**PLAN, "logs": {"food": str(food), "shopping": str(shopping)}}


class Logs(unittest.TestCase):
    def test_orders_are_read_from_the_first_table_only(self):
        with tempfile.TemporaryDirectory() as folder:
            found = orders.orders(plan_with_logs(folder)["logs"]["food"])
        self.assertEqual([o.paid for o in found], [52_000, 134_500, 171_000])

    def test_cancelled_and_returned_orders_are_not_spending(self):
        with tempfile.TemporaryDirectory() as folder:
            found = orders.orders(plan_with_logs(folder)["logs"]["shopping"])
        self.assertEqual([o.paid for o in found], [1_246_370, 820_000])


class Names(unittest.TestCase):
    def test_an_order_says_where_it_was_and_what_it_was_in_a_few_words(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "food.md"
            path.write_text("| 2026-12-11 12:20 | Bếp Xanh - Phố Mẫu | 2× cơm rang dưa bò (52.250đ each) | 96.500đ | | |\n")
            one = orders.orders(path)[0]
        self.assertEqual((one.shop, one.what, one.at), ("Bếp Xanh", "cơm rang dưa bò", "2026-12-11 12:20"))


class SoFar(unittest.TestCase):
    def test_each_line_is_summed_for_the_month_and_held_against_its_cap(self):
        rows = [paid("2026-12-13", 200_000, "food"), paid("2026-12-14", 2_146_370, "shopping"), paid("2026-11-30", 90_000, "food"),
                paid("2026-12-15", 50_000, None)]
        food, shopping, going_out = spending.so_far(PLAN, rows, "2026-12")
        self.assertEqual((food.line, food.spent, food.cap), ("food", 200_000, (4_000_000, 5_000_000)))
        self.assertEqual((shopping.spent, shopping.left, going_out.spent), (2_146_370, -1_446_370, 0))
        self.assertEqual([r.amount for r in spending.unnamed(rows, "2026-12")], [50_000])


def paid(day, amount, line):
    at = datetime.datetime.fromisoformat(f"{day} 12:00")
    return Row(MONEY, at.date(), at, amount, line, "x")


if __name__ == "__main__":
    unittest.main()
