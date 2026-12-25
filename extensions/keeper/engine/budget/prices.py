import datetime
import math
import re
from dataclasses import asdict, dataclass, field

from fmt import amount, label, money, table
from ledger import store

FRESH = 90
FIGURES = 2
HOME = "vnd"


@dataclass
class Part:
    name: str
    source: str
    checked: str
    share: float | None = None
    amount: float | None = None
    fresh: int = FRESH


@dataclass
class Price:
    name: str
    base: float
    source: str
    checked: str
    currency: str = HOME
    parts: list = field(default_factory=list)
    fresh: int = FRESH


@dataclass
class Book:
    parts: dict
    prices: dict


@dataclass
class Repriced:
    name: str
    before: int
    after: int


@dataclass
class Quote:
    amount: int
    name: str | None = None
    recheck: str = ""


def key(name):
    return re.sub(r"[\s\-]+", "_", name.strip().lower())


def load(path=store.STORE):
    with store.reading(path) as db:
        parts, prices = (store.rows(db, table, kind, "where not gone order by rowid") for table, kind in (("part", Part), ("price", Price)))
        return Book({p.name: p for p in parts}, {p.name: p for p in prices})


def save(db, kind, entry):
    store.put(db, kind, "name", {**asdict(entry), "gone": False})


def round_up(amount, figures=FIGURES):
    whole = math.ceil(round(amount, 2))
    step = 10 ** max(0, len(str(whole)) - figures)
    return -(-whole // step) * step


def uses(price):
    return ([] if price.currency == HOME else [price.currency]) + price.parts


def exact(book, price):
    total = price.base * (1 if price.currency == HOME else book.parts[price.currency].amount)
    for name in price.parts:
        part = book.parts[name]
        total = total * (1 + part.share) if part.share is not None else total + part.amount
    return total


def find(book, name):
    found = book.prices.get(key(name))
    if not found:
        named = ", ".join(label(n) for n in book.prices) or "nothing yet"
        raise ValueError(f"no {label(key(name))} in the price book, which has {named}")
    return found


def cost(book, name):
    return round_up(exact(book, find(book, name)))


def day(text):
    return f"{datetime.date.fromisoformat(text):%d %b %Y}"


def due(entry):
    return datetime.date.fromisoformat(entry.checked) + datetime.timedelta(days=entry.fresh)


def stale(book, name, today):
    price = find(book, name)
    entries = [price, *(book.parts[n] for n in uses(price))]
    return [e for e in entries if due(e) < today]


def recheck(book, name, today):
    old = stale(book, name, today)
    if not old:
        return ""
    said = "; ".join(f"{label(e.name)}, checked {day(e.checked)}" for e in old)
    return f"Check the price again before paying: {said}."


def quote(book, text, today):
    try:
        return Quote(amount(text))
    except ValueError:
        pass
    if key(text) not in book.prices:
        raise ValueError(f"can't read {text!r} as an amount, such as 900k, or find it in the price book")
    return Quote(cost(book, text), key(text), recheck(book, text, today))


def base_of(text, currency):
    if currency == HOME:
        return amount(text)
    try:
        return float(text.strip().lstrip("$").replace(",", ""))
    except ValueError:
        raise ValueError(f"can't read {text!r} as a price in {currency.upper()}, type it as 20 or 19.99")


def value_of(text):
    text = text.strip()
    if text.endswith("%"):
        try:
            return {"share": float(text[:-1]) / 100}
        except ValueError:
            pass
    else:
        try:
            return {"amount": amount(text)}
        except ValueError:
            try:
                return {"amount": float(text)}
            except ValueError:
                pass
    raise ValueError(f"can't read {text!r} as a part, type a share as 10% or an amount in đồng as 25k or 25,400")


def checked(book, price):
    if price.base <= 0:
        raise ValueError("a price needs a base above 0")
    if not price.source:
        raise ValueError("a price needs its source, such as the page or the person it came from")
    if price.currency != HOME and book.parts.get(price.currency, Part("", "", "")).amount is None:
        raise ValueError(f"the book has no rate for {price.currency}; add it with keeper price part {price.currency} <đồng for one> --source <where>")
    missing = [n for n in price.parts if n not in book.parts]
    if missing:
        raise ValueError(f"the book has no part {', '.join(missing)}; add it with keeper price part")
    return price


def put(path, name, today, base=None, currency=None, parts=None, source=None, fresh=None):
    with store.changing(path) as db:
        book = load(db)
        name = key(name)
        if name in book.parts:
            raise ValueError(f"{label(name)} is a part in the price book, not a price")
        old = book.prices.get(name)
        if old is None and base is None:
            raise ValueError(f"{label(name)} is new to the price book, so it needs its base price")
        currency = key(currency) if currency else old.currency if old else HOME
        if old and base is None and currency != old.currency:
            raise ValueError(f"{label(name)} moves to {currency.upper()}, so it needs its base in {currency.upper()}")
        price = Price(name=name, base=base_of(base, currency) if base is not None else old.base,
                      source=source if source is not None else old.source if old else "", checked=str(today),
                      currency=currency, parts=[key(p) for p in parts] if parts is not None else old.parts if old else [],
                      fresh=fresh or (old.fresh if old else FRESH))
        save(db, "price", checked(book, price))
        return price


def put_part(path, name, today, value=None, source=None, fresh=None):
    with store.changing(path) as db:
        book = load(db)
        name = key(name)
        if name in book.prices:
            raise ValueError(f"{label(name)} is a price in the price book, not a part")
        old = book.parts.get(name)
        if old is None and value is None:
            raise ValueError(f"{label(name)} is new to the price book, so it needs its value")
        users = [p for p in book.prices.values() if name in uses(p)]
        before = [round_up(exact(book, p)) for p in users]
        held = {"share": old.share, "amount": old.amount} if old else {}
        part = Part(name=name, source=source if source is not None else old.source if old else "", checked=str(today),
                    fresh=fresh or (old.fresh if old else FRESH), **(value_of(value) if value is not None else held))
        if not part.source:
            raise ValueError("a part needs its source, such as the page or the person it came from")
        book.parts[name] = part
        for p in users:
            checked(book, p)
        save(db, "part", part)
        return [Repriced(p.name, b, round_up(exact(book, p))) for p, b in zip(users, before)]


def drop(path, name):
    with store.changing(path) as db:
        book = load(db)
        name = key(name)
        if name in book.prices:
            kind = "price"
        elif name in book.parts:
            users = [label(p.name) for p in book.prices.values() if name in uses(p)]
            if users:
                raise ValueError(f"{label(name)} is part of {', '.join(users)}; change or drop those first")
            kind = "part"
        else:
            raise ValueError(f"no {label(name)} in the price book")
        db.execute(f"update {kind} set gone = 1 where name = ?", (name,))


def number(value):
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def part_text(part):
    return f"{part.share * 100:g}%" if part.share is not None else number(part.amount)


def made_of(book, price):
    base = money(price.base) if price.currency == HOME else f"{number(price.base)} {price.currency.upper()}"
    return " + ".join([base, *(f"{label(n)} {part_text(book.parts[n])}" for n in price.parts)])


def check_again(entries, today):
    when = min(due(e) for e in entries)
    return "now" if when < today else f"{when:%d %b %Y}"


def report(book, today):
    if not book.prices and not book.parts:
        return "The price book is empty. Add a price with keeper price set <name> <base> --source <where>."
    rows = [(label(p.name), money(round_up(exact(book, p))), made_of(book, p), day(p.checked),
             check_again([p, *(book.parts[n] for n in uses(p))], today), p.source) for p in book.prices.values()]
    parts = [(label(p.name), part_text(p), day(p.checked), check_again([p], today), p.source)
             for p in book.parts.values()]
    out = [table(("Price", "Costs", "Made of", "Checked", "Check again", "Source"), rows, left=(0, 2, 5))]
    if parts:
        out.append(table(("Part", "Value", "Checked", "Check again", "Source"), parts, left=(0, 4)))
    out.append("Costs are rounded up to two figures. Check again is when the first thing a price is made of is due to be looked up again.")
    return "\n\n".join(out)


def repriced_report(changes):
    if not changes:
        return ""
    return "Repriced: " + ", ".join(f"{label(c.name)} {money(c.before)} → {money(c.after)}" if c.before != c.after
                                   else f"{label(c.name)} {money(c.after)}, the same" for c in changes) + "."
