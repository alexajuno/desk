import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from decisions import price as pricing
from ledger import diary as diaries
from budget import meals
from test_price import K, KEPT, M

RULES = {"kcal_day": 2_100, "a_day": 3, "lunch_out": True, "delivery": 20_000,
         "vouchers": ["20%", "40k/130k", "70k/230k"], "never": ["soda", "nước ngọt"],
         "kcal": {"cơm gà": 600, "cơm gà xối mỡ": 850, "soda": 150}}
FED = {**KEPT, "meals": RULES}


def at(day, hour, month=1, year=2027):
    return datetime.datetime(year, month, day, hour)


class Vouchers(unittest.TestCase):
    def test_a_voucher_reads_its_minimum_and_its_cap(self):
        self.assertEqual(meals.off(100 * K, "20%"), 20 * K)
        self.assertEqual(meals.off(400 * K, "20%/0/50k"), 50 * K)
        self.assertEqual(meals.off(129 * K, "40k/130k"), 0)
        self.assertEqual(meals.off(130 * K, "40k/130k"), 40 * K)

    def test_a_voucher_that_cannot_be_read_says_so(self):
        with self.assertRaisesRegex(ValueError, "voucher"):
            meals.off(100 * K, "half")


class Portions(unittest.TestCase):
    def each(self, price):
        return [round(o.each / K, 1) for o in meals.sizes(RULES, price)]

    def test_more_portions_share_the_delivery_and_reach_bigger_vouchers(self):
        self.assertEqual(self.each(60 * K), [68.0, 58.0, 53.3, 47.5])

    def test_the_pick_is_the_cheapest_that_is_eaten_in_a_day(self):
        sizes = meals.sizes(RULES, 60 * K)
        self.assertEqual(meals.pick(sizes, 3).portions, 3)
        self.assertEqual(meals.pick(sizes, 2).portions, 2)

    def test_vouchers_on_the_checkout_page_replace_the_usual_ones(self):
        sizes = meals.sizes(RULES, 70 * K, ["40k/130k"])
        self.assertEqual(meals.pick(sizes, 3).portions, 2)

    def test_lunch_at_work_is_eaten_out_so_a_weekday_order_is_two_dinners(self):
        self.assertEqual(meals.room(RULES, at(4, 19)), 2)
        self.assertEqual(meals.room(RULES, at(8, 19)), 3)
        self.assertEqual(meals.room(RULES, at(10, 19)), 2)
        self.assertEqual(meals.room({**RULES, "lunch_out": False}, at(4, 19)), 3)


class Kcal(unittest.TestCase):
    def test_the_longest_name_that_fits_counts(self):
        self.assertEqual(meals.kcal(RULES, "Món ngon- Cơm gà xối mỡ"), 850)
        self.assertEqual(meals.kcal(RULES, "Cơm Gà Luộc"), 600)
        self.assertIsNone(meals.kcal(RULES, "Pizza"))

    def test_an_order_is_read_item_by_item(self):
        self.assertEqual(meals.dishes("2× Cơm Gà Nướng (55.000đ each), 1× Soda, size Lớn (25.000đ)"),
                         [(2, "Cơm Gà Nướng (55.000đ each)"), (1, "Soda, size Lớn (25.000đ)")])
        self.assertEqual(meals.dishes("Cơm gà (the card showed 2 items)"), [(2, "Cơm gà (the card showed 2 items)")])
        self.assertEqual(meals.dishes("Set gà"), [(1, "Set gà")])


class Asking(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.diary = Path(folder.name) / "keeper.db"

    def ask(self, when, portions=0, what="cơm gà", price=50 * K):
        return pricing.ask(FED, [], self.diary, price, "food", what, when, portions=portions)

    def test_the_next_order_waits_until_the_last_one_is_eaten(self):
        self.assertEqual(self.ask(at(4, 19), 2).say, "yes")
        a = self.ask(at(5, 19), 2)
        self.assertEqual(a.say, "no")
        self.assertIn("2 portions from Mon 04 Jan are for the meals through Tue 05 Jan dinner", a.why)
        self.assertEqual(self.ask(at(6, 19), 2).say, "yes")

    def test_a_friday_order_lasts_through_saturday(self):
        self.ask(at(8, 19), 3)
        self.assertEqual(self.ask(at(9, 19), 1).say, "no")
        self.assertEqual(self.ask(at(10, 11), 2).say, "yes")

    def test_lunch_for_one_leaves_dinner_open(self):
        self.ask(at(4, 12), 1)
        self.assertEqual(self.ask(at(4, 18), 1).say, "yes")

    def test_more_than_a_day_eats_is_a_no(self):
        a = self.ask(at(4, 19), 3)
        self.assertEqual(a.say, "no")
        self.assertIn("2 portions", a.why)

    def test_a_refused_order_feeds_nobody(self):
        self.ask(at(4, 12), 5)
        self.assertEqual(self.ask(at(4, 18), 2).say, "yes")

    def test_an_order_placed_without_asking_holds_its_meal(self):
        diaries.record(self.diary, at(4, 19), what="MealBox order, not asked", price=0, line="food",
                      say=diaries.UNASKED, why="", portions=1)
        a = self.ask(at(4, 20), 1)
        self.assertEqual(a.say, "no")
        self.assertIn("1 portion from Mon 04 Jan is for the meals through Mon 04 Jan dinner", a.why)

    def test_groceries_are_not_a_meal(self):
        self.ask(at(4, 19), 2)
        self.assertEqual(self.ask(at(5, 10), 0, "gạo").say, "yes")

    def test_sweet_drinks_are_a_no_until_overruled(self):
        a = self.ask(at(4, 15), 0, "2 Soda chanh")
        self.assertEqual(a.say, "no")
        diaries.overrule(self.diary, a.id)
        self.assertEqual(diaries.load(self.diary)[0].bought, True)

    def test_the_meal_rules_hold_before_the_money_rules_start(self):
        self.assertEqual(self.ask(at(10, 19, 12, 2026), 2).say, "yes")
        self.assertEqual(self.ask(at(11, 12, 12, 2026), 2).say, "no")
        self.assertEqual(self.ask(at(11, 15, 12, 2026), 0, "Nước Ngọt có ga").say, "no")


if __name__ == "__main__":
    unittest.main()
