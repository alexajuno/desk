import datetime

from budget import allowance
from decisions import outings
from doors.time_page import blocks, day_view, paid_by_event
from fmt import clock
from ledger import agenda
from ledger.days import LAPTOP, PHONE
from ledger.hours import MORNING, day_of, midnight, told_day
from ledger.row import USES

DAY, WEEK, MONTH = "day", "week", "month"
LAST = 25 * 60
WHOLE = 24 * 60
ONE = datetime.timedelta(days=1)
BLOCKS = (outings.BY, "life-calc agenda")


def period(span, on):
    if span == DAY:
        return on, on
    if span == WEEK:
        return allowance.monday(on), allowance.monday(on) + 6 * ONE
    if span == MONTH:
        return on.replace(day=1), allowance.next_month(on) - ONE
    raise ValueError(f"{span!r} is no span; use {DAY}, {WEEK} or {MONTH}")


def seen_until(last, now):
    return min(now, datetime.datetime.combine(last + ONE, datetime.time(12)))


def blank(day):
    return {"day": day.isoformat(), LAPTOP: [], PHONE: [], "both": [], "sleep": [], "told": [], "total": dict.fromkeys(USES, 0), "apps": []}


def told_already(event, facts):
    title = event["title"].strip().casefold()
    return any(event["id"] == f.event or title in (f.name.strip().casefold(), f.event.strip().casefold()) for f in facts)


def over(event, now):
    return event.get("by") in BLOCKS and agenda.window_of(event)[1] <= now


def events_of(found, day, facts):
    timed, whole = [], []
    for e in found:
        start, end = agenda.window_of(e)
        if e.get("allDay"):
            if start.date() <= day < end.date():
                whole.append(e["title"])
            continue
        since, until = ((at.timestamp() - midnight(day)) / 60 for at in (start, end))
        if LAST - WHOLE <= since < MORNING and until <= MORNING:
            whole.append(f"{clock(since)} {e['title']}")
        since, until = max(since, MORNING), min(until, MORNING + WHOLE)
        if since < until and since < LAST and not told_already(e, facts):
            timed.append({"id": e["id"], "name": e["title"], "from": round(since), "to": round(until), "where": e.get("location") or "",
                          "start": e["start"], "end": e["end"], "added": bool(e.get("added"))})
    return {"events": timed, "allDay": whole}


def days_of(hours, rows, found, paid, first, last):
    out, day = [], first
    both = hours.counted if hours else {}
    slept = {int(f.start.timestamp()): f.id for f in hours.told if f.use == "sleep"} if hours else {}
    while day <= last:
        view = {**day_view(hours, rows, day, paid), "both": blocks(both, midnight(day, MORNING))} if hours and day <= hours.last else blank(day)
        view["sleep"] = [{**n, "id": slept.get(midnight(day) + n["from"] * 60)} for n in view["sleep"]]
        facts = [f for f in hours.told if told_day(f) == day] if hours else []
        out.append({**view, **events_of(found, day, facts)})
        day += ONE
    return out


def view(ledger, span, on, now):
    today = day_of(now.timestamp())
    first, last = period(span, on or today)
    hours = ledger.hours(first, seen_until(last, now)) if first <= today else None
    rows = hours.rows() if hours else []
    found, note = ledger.events(first, (last - first).days + 2)
    days = days_of(hours, rows, [e for e in found if not over(e, now)], paid_by_event(ledger.money(now)), first, last)
    return {
        "span": span, "from": first.isoformat(), "to": last.isoformat(), "today": today.isoformat(), "minute": round((now.timestamp() - midnight(today)) / 60),
        "days": days, "hours": {use: sum(d["total"][use] for d in days) for use in USES}, "note": note,
    }
