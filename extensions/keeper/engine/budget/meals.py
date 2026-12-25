import datetime
import re
import unicodedata
from dataclasses import dataclass

from fmt import amount, money, table

EVENING = 15
MOST = 4


@dataclass
class Size:
    portions: int
    basket: int
    voucher: str | None
    paid: int

    @property
    def each(self):
        return self.paid / self.portions


def plain(text):
    return unicodedata.normalize("NFC", text).lower()


def off(basket, voucher):
    parts = voucher.split("/")
    try:
        least = amount(parts[1]) if len(parts) > 1 and parts[1] != "0" else 0
        most = amount(parts[2]) if len(parts) > 2 else float("inf")
        percent = parts[0].endswith("%")
        value = basket * float(parts[0][:-1]) / 100 if percent else amount(parts[0])
    except ValueError:
        raise ValueError(f"can't read the voucher {voucher}; write 20%, 30k/100k or 20%/0/50k (off, minimum, cap)")
    return round(min(value, most)) if basket >= least else 0


def sizes(rules, price, vouchers=None):
    out = []
    for portions in range(1, MOST + 1):
        basket = price * portions
        best = max(vouchers or rules["vouchers"], key=lambda v: off(basket, v))
        cut = off(basket, best)
        out.append(Size(portions, basket, best if cut else None, basket + rules["delivery"] - cut))
    return out


def pick(found, most):
    return min((s for s in found if s.portions <= most), key=lambda s: s.each)


def kcal(rules, dish):
    names = [name for name in rules["kcal"] if plain(name) in plain(dish)]
    return rules["kcal"][max(names, key=len)] if names else None


def dishes(items):
    counted = re.findall(r"(\d+)× (.+?)(?=, \d+× |$)", items)
    if counted:
        return [(int(n), dish) for n, dish in counted]
    shown = re.search(r"showed (\d+) items", items)
    return [(int(shown[1]) if shown else 1, items)]


def sweet(rules, what):
    return next((word for word in rules["never"] if plain(word) in plain(what)), None)


def slot(moment):
    return moment.toordinal() * 2 + (moment.hour >= EVENING)


def slot_name(number):
    day, evening = divmod(number, 2)
    return f"{datetime.date.fromordinal(day):%a %d %b} {'dinner' if evening else 'lunch'}"


def eaten_out(rules, number):
    day, evening = divmod(number, 2)
    return rules["lunch_out"] and not evening and datetime.date.fromordinal(day).weekday() < 5


def following(rules, number):
    number += 1
    while eaten_out(rules, number):
        number += 1
    return number


def room(rules, now):
    start = slot(now)
    return 1 + sum(not eaten_out(rules, start + ahead) for ahead in (1, 2))


def fed(rules, diary):
    through, last = 0, None
    for a in diary:
        if a.bought and a.portions:
            start = slot(datetime.datetime.fromisoformat(a.at))
            meal = start if start > through else following(rules, through)
            for _ in range(a.portions - 1):
                meal = following(rules, meal)
            through, last = meal, a
    return through, last


def refusal(rules, diary, what, portions, now):
    word = sweet(rules, what)
    if word:
        return rules.get("never_said", "{word} is on your never list.").replace("{word}", word)
    most = room(rules, now)
    if portions > most:
        return f"At most {most} portions in this order, what you eat within a day of it."
    through, last = fed(rules, diary)
    if portions and slot(now) <= through:
        day = datetime.datetime.fromisoformat(last.at)
        count = f"{last.portions} portion{'s' if last.portions > 1 else ''}"
        return f"The {count} from {day:%a %d %b} {'are' if last.portions > 1 else 'is'} for the meals through {slot_name(through)}."
    return None


def sizes_report(rules, price, now, vouchers=None):
    found = sizes(rules, price, vouchers)
    most = room(rules, now)
    best = pick(found, most)
    rows = [(s.portions, money(s.basket), s.voucher or "none", money(s.paid), money(s.each), "<" if s is best else "") for s in found]
    return (table(("Portions", "Basket", "Voucher", "Paid", "Each", ""), rows, left=(2,))
            + f"\nOrder {best.portions}. Ordered now, at most {most} are eaten within a day.")


def log_report(rules, orders, last=12):
    rows, total, read = [], 0, 0
    for o in orders[:last]:
        found = [(n, kcal(rules, dish)) for n, dish in dishes(o.items)]
        count = sum(n for n, _ in found)
        known = all(k for _, k in found)
        energy = sum(n * k for n, k in found) if known else None
        if known:
            total, read = total + energy, read + count
        rows.append((o.date, count, f"{energy:,}" if known else "?", money(o.paid), re.sub(r"\s*\([^)]*\)", "", o.items)[:70]))
    each = round(total / read / 50) * 50 if read else 0
    return (table(("Order", "Items", "kcal", "Paid", "What"), rows, left=(0, 4))
            + f"\nAbout {each} kcal an item. A day is {rules['kcal_day']:,}: {rules['a_day']} portions{' and ' + rules['besides'] if 'besides' in rules else ''}.")
