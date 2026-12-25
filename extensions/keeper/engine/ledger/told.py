import datetime
from dataclasses import asdict, dataclass

from ledger import store
from ledger.row import LINES, MOVED, USES

SPENT, COUNT, NAME, FIX, CASH, BALANCE, UNDO = "time", "count", "name", "fix", "cash", "balance", "undo"
LONGEST = datetime.timedelta(hours=24)


@dataclass
class Told:
    id: int
    said: str
    what: str
    at: str | None = None
    until: str | None = None
    use: str | None = None
    name: str = ""
    subject: str = ""
    amount: int = 0
    of: str = ""
    event: str = ""

    @property
    def start(self):
        return datetime.datetime.fromisoformat(self.at)

    @property
    def end(self):
        return datetime.datetime.fromisoformat(self.until)


def everything(path=store.STORE):
    with store.reading(path) as db:
        return store.rows(db, "told", Told)


def standing(facts):
    gone, out = set(), []
    for f in reversed(facts):
        if f.id in gone:
            continue
        if f.what == UNDO:
            gone.add(int(f.of))
        else:
            out.append(f)
    return out[::-1]


def load(path=store.STORE):
    return standing(everything(path))


def stamp(moment):
    return moment.isoformat(sep=" ", timespec="minutes") if moment else None


def write(path, now, what, **fields):
    fact = Told(0, stamp(now), what, **fields)
    with store.changing(path) as db:
        fact.id = store.insert(db, "told", {k: v for k, v in asdict(fact).items() if v not in (None, "", 0)}).lastrowid
    return fact


def one_of(value, allowed, what):
    if value not in allowed:
        raise ValueError(f"{value!r} is no {what}; use {', '.join(allowed)}")
    return value


def spent(path, now, start, end, use, name, subject="", event=""):
    one_of(use, USES, "use of time")
    if not name.strip():
        raise ValueError("say what it was")
    if not datetime.timedelta() < end - start <= LONGEST:
        raise ValueError("it must end after it starts, within a day")
    if start > now:
        raise ValueError("it has not happened yet; an event ahead goes in the calendar")
    with store.changing(path) as db:
        clash = next((f for f in load(db) if f.what == SPENT and f.start < end and f.end > start), None)
        if clash:
            raise ValueError(f"{clash.start:%H:%M} to {clash.end:%H:%M} is already {clash.name}, #{clash.id}; undo it first")
        return write(db, now, SPENT, at=stamp(start), until=stamp(end), use=use, name=name.strip(), subject=subject, event=event)


def count(path, now, of, use, subject="", start=None, end=None):
    one_of(use, USES, "use of time")
    if not of.strip():
        raise ValueError("say which app or site")
    return write(path, now, COUNT, of=of.strip(), use=use, subject=subject, at=stamp(start), until=stamp(end))


def name(path, now, payment, line, name, event=""):
    one_of(line, (*LINES, MOVED), "line")
    return write(path, now, NAME, of=str(payment), use=line, name=name.strip(), event=event)


def fix(path, now, payment, line=None, name="", amount=0, at=None, event=""):
    if line:
        one_of(line, (*LINES, MOVED), "line")
    if amount < 0:
        raise ValueError("it must cost more than 0")
    if at and at > now:
        raise ValueError("it has not happened yet")
    if not (line or name.strip() or amount or at or event):
        raise ValueError("say what to change")
    return write(path, now, FIX, of=payment, use=line, name=name.strip(), amount=amount, at=stamp(at), event=event)


def cash(path, now, at, amount, line, name, event=""):
    one_of(line, LINES, "line")
    if amount <= 0:
        raise ValueError("it must cost more than 0")
    if at > now:
        raise ValueError("it has not happened yet; ask before buying instead")
    return write(path, now, CASH, at=stamp(at), amount=amount, use=line, name=name.strip(), event=event)


def balance(path, now, account, amount, day):
    if amount < 0:
        raise ValueError("a balance is 0 or more")
    return write(path, now, BALANCE, at=str(day), amount=amount, name=account.strip())


def undo(path, now, id=None):
    with store.changing(path) as db:
        facts = everything(db)
        live = standing(facts)
        if id is None:
            if not live:
                raise ValueError("nothing told to take back")
            id = live[-1].id
        found = next((f for f in facts if f.id == id), None)
        if not found:
            raise ValueError(f"nothing told with number {id}")
        if found.what != UNDO and found not in live:
            raise ValueError(f"{id} is already taken back")
        write(db, now, UNDO, of=str(id))
        return found


def redo(path, now, id):
    with store.changing(path) as db:
        facts = everything(db)
        taken = next((f for f in reversed(facts) if f.what == UNDO and f.of == str(id)), None)
        if not taken or id in {f.id for f in standing(facts)}:
            raise ValueError(f"{id} is not taken back")
        return undo(db, now, taken.id)


def balances(facts):
    out = {}
    for f in facts:
        if f.what == BALANCE:
            out[f.name] = f
    return list(out.values())
