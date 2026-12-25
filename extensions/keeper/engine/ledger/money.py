import datetime
from dataclasses import replace

from ledger import bank, told
from ledger.row import MONEY, MOVED, Row

SOON = datetime.timedelta(hours=2)
DELIVERY = datetime.timedelta(minutes=90)
CLOSE = 1_000
LUNCH = range(11, 14)
DINNER = 17
DELIVERED = "Food delivery"


def moment(text, hour=12):
    return datetime.datetime.fromisoformat(text if len(text) > 10 else f"{text} {hour:02d}:00")


def bought(logs):
    out = []
    for line, orders in logs.items():
        for o in orders:
            at = moment(o.at)
            out.append(Row(MONEY, at.date(), at, o.paid, line, o.shop, o.what, source="order", id=f"order:{o.at}:{o.paid}"))
    return out


def ordered(diary, deliveries):
    out = [moment(a.at) for a in diary if a.line == "food" and a.bought]
    return sorted(out + [moment(o.placed.at) for o in deliveries])


def guess(t, at, orders, lunches, app=DELIVERED):
    if at.hour >= DINNER and any(datetime.timedelta() <= at - o <= DELIVERY for o in orders):
        return app, "food"
    if at.weekday() < 5 and at.hour in LUNCH and at.date() not in lunches:
        lunches.add(at.date())
        return "Lunch near work", "food"
    return "QR payment" if "QR" in t.text else t.text or "Payment", None


def changes(facts):
    out = {}
    for f in facts:
        if f.what in (told.NAME, told.FIX):
            out.setdefault(f.of if f.what == told.FIX else f"bank:{f.of}", []).append(f)
    return out


def fixed(row, facts):
    for f in facts:
        at = f.start if f.at else row.at
        row = replace(row, day=at.date(), at=at, amount=f.amount or row.amount, use=f.use or row.use, name=f.name or row.name, event=f.event or row.event,
                      guess=row.guess and not (f.use or f.name))
    return row


def cash(facts):
    return [Row(MONEY, f.start.date(), f.start, f.amount, f.use, f.name, "cash", source="told", id=f"told:{f.id}", event=f.event) for f in facts if f.what == told.CASH]


def rows(logs, kept, diary, deliveries, facts, dropped=False, app=DELIVERED):
    out, said, was = bought(logs), changes(facts), {}
    orders, lunches, seen = ordered(diary, deliveries), set(), set()
    for t in kept:
        if not t.spent:
            continue
        at, id = moment(t.at), f"bank:{t.id}"
        same = next((i for i, r in enumerate(out) if r.source == "order" and r.id not in seen and abs(r.amount - t.spent) <= CLOSE
                     and datetime.timedelta() <= at - r.at <= SOON), None)
        if same is not None:
            seen.add(id)
            was[id] = out[same].id
            out[same] = replace(out[same], id=id)
            continue
        if any(f.use for f in said.get(id, ())):
            out.append(Row(MONEY, at.date(), at, t.spent, None, t.text, source="bank", id=id))
            continue
        name, line = guess(t, at, orders, lunches, app)
        out.append(Row(MONEY, at.date(), at, t.spent, line, name, source="bank", id=id, guess=True))
    out = [fixed(r, [*said.get(was.get(r.id), ()), *said.get(r.id, ())]) for r in [*out, *cash(facts)]]
    return sorted((r for r in out if dropped or r.use != MOVED), key=lambda r: r.at)


def counted(kept, facts):
    said, out = changes(facts), []
    for t in kept:
        row = fixed(Row(MONEY, None, moment(t.at), t.spent, None, t.text), said.get(f"bank:{t.id}", ()))
        out.append(replace(t, spent=0 if row.use == MOVED else row.amount))
    for r in (fixed(r, said.get(r.id, ())) for r in cash(facts)):
        if r.use != MOVED:
            at = f"{r.at:%Y-%m-%d %H:%M}:00"
            before = [t for t in out if t.at <= at]
            out.append(bank.Transaction(-int(r.id.removeprefix("told:")), at, r.amount, 0, before[-1].balance if before else 0, f"{r.name} (cash)"))
            out.sort(key=lambda t: t.at)
    return out
