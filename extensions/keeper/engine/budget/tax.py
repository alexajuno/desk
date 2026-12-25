def progressive(taxable, brackets, months=1):
    tax, low = 0, 0
    for upper, rate in brackets:
        top = upper * months
        if taxable > low:
            tax += (min(taxable, top) - low) * rate
        low = top
    return round(tax)


def allowance(law):
    return law["deduction"] + law.get("dependents", 0) * law.get("dependent_deduction", 0)


def insurance(law, gross):
    return round(law["insurance"] * min(gross, law.get("insurance_base", gross)))


def month_tax(law, gross, extra=0):
    taxable = max(0, gross - insurance(law, gross) + extra - allowance(law))
    return progressive(taxable, law["brackets"])


def net_of(law, gross):
    return round(gross - insurance(law, gross) - month_tax(law, gross))


def gross_of(law, net):
    low, high = net, net * 2
    for _ in range(60):
        middle = (low + high) / 2
        if net_of(law, middle) < net:
            low = middle
        else:
            high = middle
    return round(high)


def year_tax(law, gross, bonuses=0):
    taxable = max(0, 12 * (gross - insurance(law, gross) - allowance(law)) + bonuses)
    return progressive(taxable, law["brackets"], 12)


def kept_share(law, gross, bonuses):
    if not bonuses:
        return 1
    return 1 - (year_tax(law, gross, bonuses) - year_tax(law, gross)) / bonuses
