import datetime
from collections import Counter

from budget import endowment
from doors.page import MONTH, ONE, WEEK, period, seen_until
from doors.time_page import MINE
from fmt import label
from ledger import focus
from ledger.days import LAPTOP, PHONE
from ledger.hours import MORNING, day_of, midnight
from ledger.row import USES

DAY = 24 * 3600
TOP = 12
PULLS = 6
NEAR = 2 / 3
HOURS = [(MORNING // 60 + n) % 24 for n in range(24)]


def total(rows, key):
    out = Counter()
    for r in rows:
        out[key(r)] += r.amount
    return out


def minutes(seconds):
    return round(seconds / 60)


def uses_of(plan, rows, was, days):
    kinds, named = endowment.weekly(plan), total(rows, lambda r: (r.use, r.subject))
    done, before = total(rows, lambda r: r.use), was and total(was, lambda r: r.use)
    share = lambda hours: round(hours * 60 * days / 7) if hours else None
    out = []
    for use in USES:
        parts = [(name, s["hours"]) for name, s in endowment.subjects(plan).items() if s["kind"] == use]
        shown = [{"name": label(name), "minutes": minutes(named[(use, name)]), "of": share(hours)} for name, hours in parts] if len(parts) > 1 else []
        rest = minutes(done[use]) - sum(p["minutes"] for p in shown)
        if shown and rest >= 1:
            shown.append({"name": "", "minutes": rest, "of": None})
        out.append({"use": use, "minutes": minutes(done[use]), "of": share(kinds.get(use, 0)), "was": minutes(before[use]) if before is not None else None, "parts": shown})
    return out


def apps_of(rows):
    found = total([r for r in rows if r.source in (LAPTOP, PHONE)], lambda r: (MINE.get(r.use, r.name) if r.name == "desk" else r.name, r.use, r.source))
    return [{"name": name, "use": use, "device": device, "minutes": minutes(s)} for (name, use, device), s in found.most_common(TOP) if s >= 60]


def best_of(clock):
    top = max(clock)
    if not top:
        return None
    first = last = clock.index(top)
    while first > 0 and clock[first - 1] >= top * NEAR:
        first -= 1
    while last < 23 and clock[last + 1] >= top * NEAR:
        last += 1
    return {"from": HOURS[first], "to": (HOURS[last] + 1) % 24, "share": round(100 * sum(clock[first:last + 1]) / sum(clock))}


def focus_of(hours, first, last, now, was):
    since, until = midnight(first, MORNING), min(midnight(last + ONE, MORNING), int(now.timestamp()))
    on, off = focus.split(hours.pieces)
    every = focus.stretches(on, off)
    found = [s for s in every if since <= s[0] < until]
    pulled, rests = focus.pauses(found, off)
    seconds, held = focus.by_hour(found), Counter()
    for at, spent in seconds.items():
        held[datetime.datetime.fromtimestamp(at).hour] += spent
    began = max(first, day_of(hours.since[LAPTOP])) if hours.since[LAPTOP] else first
    passed = lambda hour: max(1, sum(midnight(began + n * ONE, hour * 60 + (DAY // 60 if hour * 60 < MORNING else 0)) < until for n in range((last - began).days + 1)))
    clock = [minutes(held[hour] / passed(hour)) for hour in HOURS]
    lengths = [end - start for start, end in found]
    longest = max(found, key=lambda s: s[1] - s[0], default=None)
    days = Counter()
    for at, spent in seconds.items():
        days[day_of(at)] += spent
    pulls = {}
    for p in pulled:
        pulls.setdefault((p.name, p.use), []).append(p.seconds)
    return {
        "minutes": minutes(sum(lengths)), "was": minutes(sum(min(end, was[1]) - start for start, end in every if was[0] <= start < was[1])) if was else None,
        "count": len(found), "usual": minutes(sum(lengths) / len(lengths)) if lengths else 0,
        "longest": {"minutes": minutes(longest[1] - longest[0]), "at": f"{datetime.datetime.fromtimestamp(longest[0]):%Y-%m-%dT%H:%M}"} if longest else None,
        "breaks": {"count": len(rests), "usual": minutes(sum(r.seconds for r in rests) / len(rests)) if rests else 0},
        "clock": [{"hour": hour, "minutes": spent} for hour, spent in zip(HOURS, clock)], "best": best_of(clock),
        "days": [{"day": (first + n * ONE).isoformat(), "minutes": minutes(days[first + n * ONE])} for n in range((last - first).days + 1)],
        "pulls": [{"name": name, "use": use, "times": len(found), "minutes": minutes(sum(found))}
                  for (name, use), found in sorted(pulls.items(), key=lambda i: (-len(i[1]), -sum(i[1])))[:PULLS]],
    }


def before(hours, first, last, now):
    start, end = midnight(first, MORNING), midnight(last + ONE, MORNING)
    prior, _ = period(MONTH if (last - first).days > 6 else WEEK, first - ONE)
    since = midnight(prior, MORNING)
    kept = all(at and at <= since for at in hours.since.values()) and hours.phone_read >= min(end, now.timestamp()) - DAY
    return (since, min(start, since + int(min(end, now.timestamp())) - start)) if kept else None


def view(plan, ledger, span, on, now):
    today = day_of(now.timestamp())
    if span not in (WEEK, MONTH):
        raise ValueError(f"{span!r} is no span here; use {WEEK} or {MONTH}")
    first, last = period(span, on or today)
    out = {"span": span, "from": first.isoformat(), "to": last.isoformat(), "today": today.isoformat(), "phone": None, "since": None}
    length = (last - first).days + 1
    if first > today:
        return {**out, "days": [{"day": (first + n * ONE).isoformat(), "total": dict.fromkeys(USES, 0)} for n in range(length)], "uses": uses_of(plan, [], None, length), "apps": [], "focus": None}
    hours = ledger.hours(period(span, first - ONE)[0], seen_until(last, now))
    every, was = hours.rows(), before(hours, first, last, now)
    rows = [r for r in every if first <= r.day <= last]
    earlier = [r for r in every if r.day < first and r.at.timestamp() < was[1]] if was else None
    by_day = total(rows, lambda r: (r.day, r.use))
    if hours.since[LAPTOP] and hours.since[LAPTOP] > midnight(first + ONE, MORNING):
        out["since"] = day_of(hours.since[LAPTOP]).isoformat()
    ends = min(midnight(last + ONE, MORNING), now.timestamp())
    if hours.phone_read and hours.phone_read < ends - DAY:
        out["phone"] = f"{datetime.datetime.fromtimestamp(hours.phone_read):%Y-%m-%dT%H:%M}"
    return {
        **out, "days": [{"day": (first + n * ONE).isoformat(), "total": {use: minutes(by_day[(first + n * ONE, use)]) for use in USES}} for n in range(length)],
        "uses": uses_of(plan, rows, earlier, length), "apps": apps_of(rows), "focus": focus_of(hours, first, last, now, was),
    }
