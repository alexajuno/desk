import datetime
import math
from dataclasses import asdict, dataclass

from budget import allowance
from ledger import diary as diaries
from ledger import store
from budget import plan as planner
from budget import prices
from decisions.price import labour
from fmt import money, month_name, table

LASTS = 3
REST = datetime.timedelta(days=30)
LINE = "shopping"
ANSWERS = {"ask": "Is it worth it?", "no": "No", "wait": "Wait", "buy": "Buy"}


@dataclass
class Wish:
    id: int
    since: str
    name: str
    price: int
    lasts: float = LASTS
    why: str = ""
    worth: int | None = None
    hours: float = 0
    saves: int = 0
    state: str = "open"
    closed: str | None = None
    book: str | None = None

    @property
    def months(self):
        return self.lasts * 12

    @property
    def answered(self):
        return self.worth is not None or bool(self.hours) or bool(self.saves)


@dataclass
class Look:
    wish: Wish
    cost: int
    gives: int | None
    ratio: float | None
    say: str
    until: str | None
    why: str


def load(path=store.STORE, book=None):
    with store.reading(path) as db:
        listed = store.rows(db, "wish", Wish)
        linked = [w for w in listed if w.book and w.state == "open"]
        if linked:
            book = book or prices.load(db)
    for wish in linked:
        if wish.book in book.prices:
            wish.price = prices.cost(book, wish.book)
    return listed


def checked(wish):
    if not wish.name:
        raise ValueError("a wish needs a name")
    if wish.price <= 0:
        raise ValueError("a wish needs a price")
    if wish.lasts <= 0:
        raise ValueError("a wish lasts more than no time at all")
    return wish


def add(path, name, price, since, **answers):
    wish = checked(Wish(0, str(since), name.strip(), price, **answers))
    with store.changing(path) as db:
        wish.id = store.insert(db, "wish", {k: v for k, v in asdict(wish).items() if k != "id"}).lastrowid
    return wish


def open_one(wishes, id):
    found = next((w for w in wishes if w.id == id and w.state == "open"), None)
    if not found:
        raise ValueError(f"no open wish {id}")
    return found


def change(path, id, **answers):
    with store.changing(path) as db:
        wish = open_one(load(db), id)
        if answers.get("price", wish.price) != wish.price:
            answers = {"book": None, **answers}
        for key, value in answers.items():
            setattr(wish, key, value)
        store.put(db, "wish", "id", asdict(checked(wish)))
    return wish


def close(path, id, state, today):
    return change(path, id, state=state, closed=str(today))


def gives(plan, wish):
    if not wish.answered:
        return None
    return round((wish.worth or 0) + wish.hours * (planner.rate(plan) or 0) + wish.saves)


def month_after(day, count):
    index = day.year * 12 + day.month - 1 + count
    return datetime.date(index // 12, index % 12 + 1, 1)


def slack_saved(plan, kept, diary, now):
    start = allowance.first_day(plan["allowance"], now.date())
    if now.date() < start:
        return 0
    months = (now.year - start.year) * 12 + now.month - start.month + 1
    return months * allowance.slack_month(plan) - allowance.slack_used(plan, kept, diary, start)


def paid_by(plan, price, saved, now):
    if price <= saved:
        return now.date()
    a_month = allowance.slack_month(plan)
    if a_month <= 0:
        return None
    count = math.ceil((price - saved) / a_month)
    start = allowance.first_day(plan["allowance"], now.date())
    return month_after(start, count - 1) if now.date() < start else month_after(now.date(), count)


def look(plan, wish, saved, now):
    cost = round(wish.price / wish.months)
    back = gives(plan, wish)
    if back is None:
        return Look(wish, cost, None, None, "ask", None, f"Would you pay {money(cost)} a month to have it?")
    ratio = back * wish.months / wish.price
    if back <= 0:
        return Look(wish, cost, back, ratio, "no", None, "It gives nothing back.")
    if ratio < 1:
        return Look(wish, cost, back, ratio, "no", None, f"Worth it at {money(back * wish.months)} or less.")
    big = wish.price >= plan.get("rules", {}).get("wait_a_week_over", float("inf"))
    rested = datetime.date.fromisoformat(wish.since) + (REST if big else allowance.HOLD)
    paid = paid_by(plan, wish.price, saved, now)
    if paid is None:
        return Look(wish, cost, back, ratio, "no", None, "The month has no slack to pay for it.")
    until = max(rested, paid)
    if until <= now.date():
        return Look(wish, cost, back, ratio, "buy", None, "It waited, and the slack saved up pays for it.")
    if paid > rested:
        why = f"Slack, {money(allowance.slack_month(plan))} a month, pays for it by {month_name(str(paid))} {paid.year}."
        if wish.price > plan["save_on_payday"]:
            why += f" Sooner costs {wish.price / plan['save_on_payday']:.0f} months of saving."
    else:
        why = f"See if you still want it on {until:%a %d %b}."
    return Look(wish, cost, back, ratio, "wait", str(until), why)


def ranked(plan, wishes, kept, diary, now):
    saved = slack_saved(plan, kept, diary, now)
    looks = [look(plan, w, saved, now) for w in wishes if w.state == "open"]
    return sorted(looks, key=lambda l: (l.ratio is None, -(l.ratio or 0)))


def buy(plan, path, kept, id, now, price=None, book=None):
    with store.changing(path) as db:
        wish = open_one(load(db), id)
        if price:
            wish = change(db, id, price=price, book=book)
        seen = look(plan, wish, slack_saved(plan, kept, diaries.load(db), now), now)
        if seen.say == "ask":
            raise ValueError(seen.why)
        say = {"buy": "yes"}.get(seen.say, seen.say)
        answer = diaries.record(db, now, what=wish.name, price=wish.price, line=LINE, say=say, why=seen.why,
                               source=None if say == "no" else "slack", until=seen.until,
                               move=wish.price if say == "yes" else 0, wish=wish.id)
        if say == "yes":
            close(db, id, "bought", now.date())
        return answer


def times(ratio):
    if ratio is None:
        return ""
    return f"{ratio:.1f}×" if ratio >= 1 else f"{ratio:.2f}×"


def rechecks(wishes, book, today):
    notes = [(w.name, prices.recheck(book, w.book, today)) for w in wishes
             if w.state == "open" and w.book in book.prices]
    return [f"{name}: {note}" for name, note in notes if note]


def report(plan, wishes, kept, diary, now, book=None):
    looks = ranked(plan, wishes, kept, diary, now)
    if not looks:
        return "No wishes yet. Add one with wish add <name> <price>."
    rows = [(l.wish.id, l.wish.name, money(l.wish.price), ANSWERS[l.say], times(l.ratio),
             "" if l.gives is None else money(l.gives), money(l.cost), labour(plan, l.wish.price), l.why) for l in looks]
    header = ("#", "Wish", "Price", "Answer", "Value for money", "Gives a month", "Costs a month", "In labour", "Why")
    return (table(header, rows, left=(1, 3, 7, 8))
            + "\nGives a month is what you would pay to have it, the hours it saves at an hour's pay, and the money it saves. "
              "Costs a month is the price over the years it lasts."
            + "".join(f"\n{line}" for line in rechecks(wishes, book or prices.Book({}, {}), now.date())))
