import datetime
import re
from dataclasses import asdict, dataclass

from ledger import bank
from ledger import diary as diaries
from ledger import store

STALE = datetime.timedelta(hours=3)
ASKED = datetime.timedelta(hours=1)


@dataclass(frozen=True)
class Notification:
    at: str
    app: str
    key: str
    title: str
    text: str
    gone: bool = False


@dataclass
class Order:
    name: str
    key: str
    placed: Notification
    seen: str
    arrived: Notification | None = None
    late: bool = False


def load(path=store.STORE):
    with store.reading(path) as db:
        return store.rows(db, "notification", Notification)


def stamp(moment):
    return moment.strftime("%Y-%m-%d %H:%M:%S")


def moment_of(text):
    return datetime.datetime.fromisoformat(text)


def says(rule, name, n):
    return name in rule and re.search(rule[name], f"{n.title}\n{n.text}", re.M) is not None


def orders(rules, seen):
    found, waiting = [], {}
    for n in seen:
        rule = rules.get(n.app)
        if not rule:
            continue
        for key, o in list(waiting.items()):
            if moment_of(n.at) - moment_of(o.seen) > STALE:
                del waiting[key]
        current = waiting.get(n.key)
        if n.gone:
            waiting.pop(n.key, None)
        elif says(rule, "arrived", n):
            current = current or next((o for o in waiting.values() if o.placed.app == n.app), None)
            if not current and not any(o.arrived and o.placed.app == n.app and moment_of(n.at) - moment_of(o.arrived.at) < STALE for o in found):
                current = Order(rule["name"], n.key, n, n.at, late=True)
                found.append(current)
            if current:
                current.arrived = n
                waiting = {k: o for k, o in waiting.items() if o is not current}
        elif current:
            current.seen = n.at
        elif says(rule, "placed", n) or says(rule, "under_way", n):
            waiting[n.key] = Order(rule["name"], n.key, n, n.at, late=not says(rule, "placed", n))
            found.append(waiting[n.key])
    return found


def asked(o, found, diary):
    placed = moment_of(o.placed.at)
    before = max((x.placed.at for x in found if x.placed.at < o.placed.at), default="")
    since = max(before, stamp(placed - (STALE if o.late else ASKED)))
    fits = [a for a in diary if a.line == "food" and a.bought and a.say != diaries.UNASKED and since < a.at <= o.placed.at]
    return fits[-1] if fits else None


def heard(plan, seen, n, diary_path, desk, now):
    found = orders(plan.get("notifications", {}).get("order", {}), seen)
    diary = diaries.load(diary_path)
    for o in found:
        answer = asked(o, found, diary)
        placed = moment_of(o.placed.at)
        if o.placed == n and not answer:
            diaries.record(diary_path, now, what=f"{o.name} order, not asked", price=0, line="food", say=diaries.UNASKED,
                          why=f"{o.name} showed an order at {placed:%H:%M} with no yes before it. It counts as one portion.",
                          portions=1)
        if o.arrived == n:
            price = f" {answer.price:,}đ".replace(",", ".") if answer else ""
            why = f"{o.name} says the food ordered at {placed:%H:%M} is here. The keeper counts the week from {bank.feed(plan)}."
            desk.file(f"Pay the driver{price} from {bank.feed(plan)}", why, now.strftime("%Y-%m-%dT%H:%M"))


def changed(last, n):
    before = last.get(n.key)
    return not before or (before.title, before.text, before.gone) != (n.title, n.text, n.gone)


def append(path, n):
    with store.changing(path) as db:
        store.insert(db, "notification", asdict(n))
