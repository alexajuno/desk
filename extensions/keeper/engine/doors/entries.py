import datetime

from decisions import wishes
from fmt import amount
from ledger import agenda, store, told

BY = "keeper"


def moment(text):
    try:
        return datetime.datetime.fromisoformat(text)
    except (TypeError, ValueError):
        raise ValueError(f"{text!r} is no time; write it as 2026-12-23T14:00") from None


def tell(path, now, body):
    start, end = moment(body["start"]), moment(body["end"])
    if end > now:
        raise ValueError("it has not ended yet; an event ahead goes in the calendar")
    return {"id": told.spent(path, now, start, end, body["use"], body["name"], body.get("subject", ""), body.get("event", "")).id}


def take_back(path, now, id):
    with store.changing(path) as db:
        found = next((f for f in told.load(db) if f.id == id and f.what == told.SPENT), None)
        if not found:
            raise ValueError(f"no told hours with number {id}")
        told.undo(db, now, id)
    return {"start": agenda.stamp(found.start), "end": agenda.stamp(found.end), "use": found.use, "name": found.name, "subject": found.subject, "event": found.event}


def add_event(path, desk, body):
    start, end = moment(body["start"]), moment(body["end"])
    if not body["name"].strip():
        raise ValueError("say what it is")
    made = desk.add_event({"title": body["name"].strip(), "start": agenda.stamp(start), "end": agenda.stamp(end), "from": BY,
                           **({"location": body["where"]} if body.get("where") else {})})
    if made.get("dryRun"):
        raise ValueError("this desk only tries things out, so nothing went in the calendar")
    agenda.keep(made, path)
    return {"id": made["id"]}


def drop_event(path, desk, id):
    desk.drop_event(id)
    agenda.drop(id, path)
    return {"id": id}


def spend(path, now, body):
    if not body["name"].strip():
        raise ValueError("say what it was")
    return {"id": told.cash(path, now, moment(body["at"]), amount(body["price"]), body["line"], body["name"]).id}


def unspend(path, now, id):
    with store.changing(path) as db:
        found = next((f for f in told.load(db) if f.id == id and f.what == told.CASH), None)
        if not found:
            raise ValueError(f"no spend with number {id}")
        told.undo(db, now, id)
    return {"name": found.name, "price": str(found.amount), "line": found.use, "at": found.start.isoformat()}


def untell(path, now, id):
    told.undo(path, now, id)
    return {"id": id, "gone": True}


def retell(path, now, id):
    told.redo(path, now, id)
    return {"id": id, "gone": False}


def wish(path, now, body):
    return {"id": wishes.add(path, body["name"], amount(body["price"]), now.date(), lasts=float(body.get("lasts", wishes.LASTS))).id}


def unwish(path, now, id):
    wishes.close(path, id, "dropped", now.date())
    return {"id": id}


def weigh(path, id, worth):
    with store.changing(path) as db:
        was = wishes.open_one(wishes.load(db), id).worth
        wishes.change(db, id, worth=None if worth is None else amount(worth))
    return {"id": id, "worth": None if was is None else str(was)}


def wished(plan, listed, kept, diary, now):
    return {"wishes": [{"id": l.wish.id, "name": l.wish.name, "price": l.wish.price, "month": l.cost, "worth": l.wish.worth, "say": l.say, "why": l.why}
                       for l in wishes.ranked(plan, listed, kept, diary, now)]}
