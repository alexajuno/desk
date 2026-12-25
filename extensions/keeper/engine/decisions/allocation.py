import datetime
from collections import Counter

from budget import endowment
from decisions.choice import Choice
from fmt import label, length
from ledger.picks import ACCEPT, ALLOCATION, TONIGHT, ignored
from ledger.row import TIME

OPENS = datetime.timedelta(days=6, hours=20)
CLOSES = datetime.timedelta(days=8, hours=6)
SHORT = {"sleep": 180}
SMALL = 60
MOST = 8


def week_of(now):
    monday = endowment.monday((now - datetime.timedelta(hours=6)).date())
    start = datetime.datetime.combine(monday, datetime.time())
    if now >= start + OPENS:
        return monday
    before = monday - datetime.timedelta(days=7)
    return before if now < start - datetime.timedelta(days=7) + CLOSES else None


def closes(monday):
    return (datetime.datetime.combine(monday, datetime.time()) + CLOSES).timestamp()


def takers(plan, done, named):
    out = []
    budget = endowment.weekly(plan)
    out.append(("sleep", budget.get("sleep", 0) * 60 - done["sleep"]))
    for name, s in endowment.subjects(plan).items():
        if s["kind"] == "investment" and name != "tools":
            out.append((name, s["hours"] * 60 - named[name]))
    return [(name, short) for name, short in out if short >= SHORT.get(name, SMALL * 2)]


def givers(plan, rows, monday, done, named):
    sunday = monday + datetime.timedelta(days=6)
    subjects, budget = endowment.subjects(plan), endowment.weekly(plan)
    out = [(name, named[name], s["hours"] * 60) for name, s in subjects.items() if s["kind"] == "investment"]
    planned = {name: s["hours"] * 60 for name, s in subjects.items() if s["kind"] == "leisure"}
    apps = Counter()
    for r in rows:
        if r.resource == TIME and monday <= r.day <= sunday and r.use == "leisure" and r.source != "told":
            apps[r.subject or r.name] += r.minutes
    spare = max(0, done["leisure"] - budget.get("leisure", 0) * 60)
    for name, minutes in apps.items():
        over = min(minutes - planned.get(name, 0), spare)
        out.append((name, minutes, minutes - over))
    return sorted(((name, minutes, allowed) for name, minutes, allowed in out if minutes - allowed >= SMALL), key=lambda g: g[2] - g[1])


def titled(name):
    return label(name) if name.islower() else name


def headed(name):
    return titled(name)[0].upper() + titled(name)[1:]


def weigh(plan, rows, picks, now):
    monday = week_of(now)
    if not monday:
        return None
    sunday = monday + datetime.timedelta(days=6)
    done, named = endowment.spent(rows, monday, sunday), endowment.by_subject(rows, monday, sunday)
    short, over = takers(plan, done, named), givers(plan, rows, monday, done, named)
    if not short or not over:
        return None
    to, missing = short[0]
    source, used, allowed = over[0]
    hours = max(1, min(MOST, round(min(missing, used - allowed) / 60)))
    lines = [f"{headed(source)} took {length(used)}" + (f" of its {length(allowed)}." if allowed >= SMALL else ", with no hours in the budget."),
             f"{headed(to)} was {length(missing)} short."]
    lines += filter(None, [followed(picks, monday, rows), stale(picks)])
    limit = max(0, used - hours * 60)
    week = monday + datetime.timedelta(days=7)
    return Choice(ALLOCATION, str(sunday), f"Move {hours}h from {titled(source)} to {titled(to)} next week", " ".join(lines),
                  "Put it in the budget", "Leave it", "In next week’s budget", f"{headed(source)} at most {length(limit)} next week.", closes(monday),
                  {"from": source, "to": to, "hours": hours, "limit": round(limit), "week": str(week)})


def limit_of(picks, monday):
    return next((p for p in reversed(picks) if p.kind == ALLOCATION and p.said == ACCEPT and p.data.get("week") == str(monday)), None)


def took(rows, name, monday):
    return sum(r.minutes for r in rows if r.resource == TIME and monday <= r.day <= monday + datetime.timedelta(days=6)
               and name in (r.subject, r.name))


def followed(picks, monday, rows):
    pick = limit_of(picks, monday)
    if not pick:
        return None
    name, used, limit = pick.data["from"], took(rows, pick.data["from"], monday), pick.data["limit"]
    return f"You had capped {titled(name)} at {length(limit)}, and it took {length(used)}."


def stale(picks):
    return "You parked on none of the last 14 evenings, so tell keeper to change that question or drop it." if ignored(picks, TONIGHT) else None
