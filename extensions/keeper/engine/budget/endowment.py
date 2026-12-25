import datetime
from collections import Counter

from budget import plan as planner
from fmt import label, length, table
from ledger.row import TIME, USES

WEEK = 168


def subjects(plan):
    return plan.get("time", {}).get("subject", {})


def weekly(plan):
    out = Counter()
    for s in subjects(plan).values():
        out[s["kind"]] += s["hours"]
    return {use: out[use] for use in USES if out[use]}


def monday(day):
    return day - datetime.timedelta(days=day.weekday())


def spent(rows, first, last):
    out = Counter()
    for r in rows:
        if r.resource == TIME and first <= r.day <= last:
            out[r.use] += r.minutes
    return out


def by_subject(rows, first, last):
    out = Counter()
    for r in rows:
        if r.resource == TIME and first <= r.day <= last and r.subject:
            out[r.subject] += r.minutes
    return out


def left(plan, rows, now):
    start = monday((now - datetime.timedelta(hours=6)).date())
    ends = datetime.datetime.combine(start + datetime.timedelta(days=7), datetime.time(6))
    done = spent(rows, start, start + datetime.timedelta(days=6))
    owed = {use: max(0, hours * 60 - done[use]) for use, hours in weekly(plan).items() if use != "leisure"}
    ahead = (ends - now).total_seconds() / 60
    return {"ahead": ahead, "owed": owed, "free": ahead - sum(owed.values()) - held(plan, now, ends) * 60}


def held(plan, now, ends):
    days = sum((now + datetime.timedelta(days=i)).weekday() < 5 for i in range((ends - now).days + 1) if now + datetime.timedelta(days=i) < ends)
    return planner.held_extra(plan) * days / 5


def report(plan, rows, first, last, title):
    done, named, budget = spent(rows, first, last), by_subject(rows, first, last), weekly(plan)
    share = ((last - first).days + 1) / 7
    out = []
    for use in USES:
        hours = budget.get(use, 0) * share
        if not done[use] and not hours:
            continue
        gap = hours * 60 - done[use]
        out.append((use, length(done[use]), length(hours * 60) if hours else "", length(gap) if hours and gap > 0 else ""))
        if use != "investment":
            continue
        parts = {name: s for name, s in subjects(plan).items() if s["kind"] == use}
        out += [(f"  {label(name)}", length(named[name]), length(s["hours"] * share * 60), "") for name, s in parts.items()]
        loose = done[use] - sum(named[name] for name in parts)
        if loose >= 15:
            out.append(("  not sorted", length(loose), "", ""))
    return table((title, "Spent", "Budget", "Left"), out)
