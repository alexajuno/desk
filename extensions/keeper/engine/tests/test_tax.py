import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import tax
from test_bonus import PAID

M = 1_000_000
LAW = {"deduction": 15_500_000, "dependent_deduction": 6_200_000, "insurance": 0.105,
       "brackets": [[10 * M, 0.05], [30 * M, 0.10], [60 * M, 0.20], [100 * M, 0.30], [math.inf, 0.35]]}


class Brackets(unittest.TestCase):
    def test_each_slice_of_income_pays_its_own_rate(self):
        self.assertEqual(tax.progressive(4 * M, LAW["brackets"]), 200_000)
        self.assertEqual(tax.progressive(36 * M, LAW["brackets"]), 500_000 + 2 * M + 1_200_000)

    def test_a_year_stretches_each_bracket_twelve_times(self):
        self.assertEqual(tax.progressive(100 * M, LAW["brackets"], 12), 5 * M)


class Salary(unittest.TestCase):
    def test_pay_under_the_deduction_after_insurance_pays_no_tax(self):
        self.assertEqual(tax.month_tax(LAW, 17 * M), 0)

    def test_a_month_takes_insurance_then_the_deduction_then_the_brackets(self):
        self.assertEqual(tax.month_tax(LAW, 22 * M), round((22 * M * 0.895 - 15_500_000) * 0.05))

    def test_a_dependant_lowers_the_tax(self):
        self.assertEqual(tax.month_tax({**LAW, "dependents": 1}, 22 * M), 0)

    def test_gross_is_found_back_from_net(self):
        gross = tax.gross_of(LAW, 23 * M)
        self.assertLess(abs(tax.net_of(LAW, gross) - 23 * M), 10)
        self.assertGreater(gross, 26 * M)


class InsuranceBase(unittest.TestCase):
    BASED = {**LAW, "insurance_base": 8 * M}

    def test_insurance_is_taken_on_its_base_not_the_whole_salary(self):
        self.assertEqual(tax.insurance(self.BASED, 24 * M), 840_000)
        self.assertEqual(tax.insurance(LAW, 24 * M), 2_520_000)

    def test_a_month_is_taxed_after_the_insurance_on_its_base(self):
        self.assertEqual(tax.month_tax(self.BASED, 24 * M), round((24 * M - 840_000 - 15_500_000) * 0.05))

    def test_gross_found_from_net_counts_the_base(self):
        self.assertLess(abs(tax.net_of(self.BASED, tax.gross_of(self.BASED, 21 * M)) - 21 * M), 10)

    def test_a_plan_with_a_gross_pays_bonuses_on_it(self):
        plan = {**PAID, "income": {"salary": 24 * M}, "tax": self.BASED}
        self.assertEqual(planner.tax_year(plan).gross, 24 * M)
        self.assertEqual(planner.tax_year(plan).insurance, 840_000)
        share = tax.kept_share(self.BASED, 24 * M, 36 * M)
        self.assertEqual(planner.bonuses_in(plan, "2027-01")[0], ("13th month", round(24 * M * share)))


class Gross(unittest.TestCase):
    TAXED = {**PAID, "income": {"salary": 24 * M}, "tax": {**LAW, "insurance_base": 8 * M}}

    def test_with_a_tax_table_income_is_the_contracts_gross_and_take_home_follows_the_law(self):
        self.assertEqual(planner.income_of(self.TAXED), tax.net_of(self.TAXED["tax"], 24 * M))

    def test_left_on_paper_is_after_tax(self):
        net = tax.net_of(self.TAXED["tax"], 24 * M)
        low, high = planner.left(self.TAXED, self.TAXED["income"], self.TAXED["spend"])
        self.assertEqual(high - low, 1 * M)
        self.assertEqual(high, net - (9 * M + 4 * M + 300_000 + 1_500_000 + 700_000))

    def test_a_raise_in_gross_frees_what_it_adds_after_tax(self):
        move = {"name": "job", "from": "2027-01", "income": {"salary": 33 * M}}
        law = self.TAXED["tax"]
        self.assertEqual(planner.freed(self.TAXED, [move], "2027-01"), tax.net_of(law, 33 * M) - tax.net_of(law, 24 * M))


class Bonuses(unittest.TestCase):
    def test_bonuses_low_in_the_year_keep_95_percent(self):
        self.assertAlmostEqual(tax.kept_share(LAW, 22 * M, 44 * M), 0.95, places=3)

    def test_a_month_with_a_bonus_holds_back_more_than_the_year_owes(self):
        held = tax.month_tax(LAW, 22 * M, 33 * M) - tax.month_tax(LAW, 22 * M)
        self.assertGreater(held, 33 * M * 0.05)

    def test_a_taxed_plan_pays_bonuses_on_gross_after_tax(self):
        plan = {**PAID, "tax": LAW}
        share = tax.kept_share(LAW, 28 * M, 42 * M)
        self.assertEqual(planner.bonuses_in(plan, "2027-01")[0], ("13th month", round(28 * M * share)))

    def test_the_hour_price_counts_the_bonuses_kept(self):
        plan = {**PAID, "tax": LAW, "time": {"subject": {"work": {"kind": "labour", "hours": 38}}}}
        kept = sum(planner.bonus_in(plan, f"2027-{m:02d}") for m in range(1, 13))
        self.assertEqual(planner.rate(plan), (tax.net_of(LAW, 28 * M) * 12 + kept) // (38 * 52))


class Year(unittest.TestCase):
    def test_the_year_says_what_bonus_months_hold_back_and_what_comes_back(self):
        year = planner.tax_year({**PAID, "tax": LAW})
        self.assertEqual(year.net, tax.net_of(LAW, 28 * M))
        self.assertEqual(year.bonus_kept, year.bonus_gross - year.bonus_tax)
        self.assertEqual(year.back, year.held - year.bonus_tax)
        self.assertGreater(year.back, 0)

    def test_no_tax_table_means_no_tax_year(self):
        self.assertIsNone(planner.tax_year(PAID))


if __name__ == "__main__":
    unittest.main()
