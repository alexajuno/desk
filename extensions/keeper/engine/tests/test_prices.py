import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import prices

K = 1_000
DAY = datetime.date(2026, 12, 10)


def later(days):
    return DAY + datetime.timedelta(days=days)


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.book = Path(folder.name) / "keeper.db"

    def part(self, name, value, on=DAY, **fields):
        return prices.put_part(self.book, name, on, value, source=fields.pop("source", "a page"), **fields)

    def price(self, name, base, on=DAY, **fields):
        return prices.put(self.book, name, on, base, source=fields.pop("source", "a page"), **fields)

    def cost(self, name):
        return prices.cost(prices.load(self.book), name)

    def photo(self):
        self.part("usd", "24k")
        self.part("vat", "8%")
        self.part("card fee", "2%")
        self.price("Photo Pro", "15", currency="usd", parts=["vat", "card_fee"])


class Rounding(unittest.TestCase):
    def test_a_cost_rounds_up_to_two_figures(self):
        self.assertEqual(prices.round_up(388_160), 390 * K)
        self.assertEqual(prices.round_up(393 * K), 400 * K)
        self.assertEqual(prices.round_up(372 * K), 380 * K)
        self.assertEqual(prices.round_up(1_230_000), 1_300_000)
        self.assertEqual(prices.round_up(45 * K), 45 * K)
        self.assertEqual(prices.round_up(600 * K), 600 * K)
        self.assertEqual(prices.round_up(7), 7)

    def test_a_hair_over_a_round_number_from_float_maths_stays_on_it(self):
        self.assertEqual(prices.round_up(600_000.0000001), 600 * K)


class Pricing(Case):
    def test_a_dollar_price_with_tax_and_a_card_fee_comes_in_dong_rounded_up(self):
        self.photo()
        self.assertEqual(self.cost("photo_pro"), 400 * K)

    def test_parts_apply_in_the_order_given(self):
        self.part("delivery", "16k")
        self.part("card fee", "10%")
        self.price("fee on delivery", "100k", parts=["delivery", "card_fee"])
        self.price("fee before delivery", "100k", parts=["card_fee", "delivery"])
        self.assertEqual(self.cost("fee on delivery"), 130 * K)
        self.assertEqual(self.cost("fee before delivery"), 130 * K)
        book = prices.load(self.book)
        self.assertAlmostEqual(prices.exact(book, book.prices["fee_on_delivery"]), 127_600)
        self.assertAlmostEqual(prices.exact(book, book.prices["fee_before_delivery"]), 126_000)

    def test_a_change_in_a_shared_part_reprices_everything_that_uses_it(self):
        self.photo()
        self.price("Music Plus", "11", currency="usd", parts=["vat"])
        self.price("phone plan", "100k")
        changed = self.part("vat", "9%", on=later(3))
        self.assertEqual([(c.name, c.before, c.after) for c in changed],
                         [("photo_pro", 400 * K, 410 * K), ("music_plus", 290 * K, 290 * K)])
        self.assertEqual(self.cost("photo_pro"), 410 * K)

    def test_a_new_dollar_rate_reprices_every_dollar_price(self):
        self.photo()
        changed = self.part("usd", "26k")
        self.assertEqual([(c.name, c.after) for c in changed], [("photo_pro", 430 * K)])

    def test_names_are_read_without_case_or_spaces(self):
        self.photo()
        self.assertEqual(self.cost("Photo Pro"), self.cost("photo-pro"))

    def test_a_base_in_dollars_takes_cents_and_a_dollar_sign(self):
        self.part("usd", "24k")
        self.price("a map", "$14.99", currency="usd")
        self.assertEqual(self.cost("a map"), 360 * K)


class Checking(Case):
    def test_setting_it_again_with_no_base_marks_it_checked_and_keeps_the_rest(self):
        self.photo()
        self.price("photo pro", None, on=later(40), source=None)
        kept = prices.load(self.book).prices["photo_pro"]
        self.assertEqual((kept.base, kept.currency, kept.parts, kept.source, kept.checked),
                         (15, "usd", ["vat", "card_fee"], "a page", str(later(40))))

    def test_a_price_is_old_once_it_or_a_part_it_uses_is_past_its_days(self):
        self.photo()
        self.part("usd", "24k", fresh=30)
        book = prices.load(self.book)
        self.assertEqual(prices.stale(book, "photo_pro", later(30)), [])
        self.assertEqual([e.name for e in prices.stale(book, "photo_pro", later(31))], ["usd"])
        self.assertEqual([e.name for e in prices.stale(book, "photo_pro", later(91))],
                         ["photo_pro", "usd", "vat", "card_fee"])

    def test_an_old_price_says_to_look_it_up_again(self):
        self.photo()
        book = prices.load(self.book)
        self.assertEqual(prices.recheck(book, "photo_pro", later(90)), "")
        self.assertIn("photo pro, checked 10 Dec 2026", prices.recheck(book, "photo_pro", later(91)))


class Quoting(Case):
    def test_an_amount_is_read_as_itself(self):
        quote = prices.quote(prices.load(self.book), "146k", DAY)
        self.assertEqual((quote.amount, quote.name), (146 * K, None))

    def test_a_name_gives_the_books_price_and_whether_it_is_old(self):
        self.photo()
        quote = prices.quote(prices.load(self.book), "Photo Pro", later(100))
        self.assertEqual((quote.amount, quote.name), (400 * K, "photo_pro"))
        self.assertIn("Check", quote.recheck)

    def test_a_name_not_in_the_book_is_refused(self):
        with self.assertRaisesRegex(ValueError, "price book"):
            prices.quote(prices.load(self.book), "film_club", DAY)


class Refusals(Case):
    def test_a_new_price_needs_its_base_and_its_source(self):
        with self.assertRaisesRegex(ValueError, "base"):
            self.price("film_club", None)
        with self.assertRaisesRegex(ValueError, "source"):
            self.price("film_club", "260k", source="")

    def test_a_currency_or_a_part_not_in_the_book_is_refused(self):
        with self.assertRaisesRegex(ValueError, "usd"):
            self.price("film_club", "10", currency="usd")
        with self.assertRaisesRegex(ValueError, "vat"):
            self.price("film_club", "260k", parts=["vat"])

    def test_a_new_currency_needs_a_base_in_it(self):
        self.photo()
        self.part("eur", "28k")
        with self.assertRaisesRegex(ValueError, "base in EUR"):
            self.price("photo pro", None, currency="eur", source=None)

    def test_a_part_and_a_price_cannot_share_a_name(self):
        self.part("vat", "10%")
        with self.assertRaisesRegex(ValueError, "part"):
            self.price("vat", "1k")

    def test_a_part_in_use_cannot_be_dropped_but_a_price_can(self):
        self.photo()
        with self.assertRaisesRegex(ValueError, "photo pro"):
            prices.drop(self.book, "vat")
        prices.drop(self.book, "photo pro")
        prices.drop(self.book, "vat")
        book = prices.load(self.book)
        self.assertEqual((list(book.prices), sorted(book.parts)), ([], ["card_fee", "usd"]))
        self.photo()
        self.assertEqual(sorted(prices.load(self.book).parts), ["card_fee", "usd", "vat"])

    def test_a_value_that_is_neither_a_share_nor_an_amount_is_refused(self):
        with self.assertRaisesRegex(ValueError, "10%"):
            self.part("vat", "ten")


if __name__ == "__main__":
    unittest.main()
