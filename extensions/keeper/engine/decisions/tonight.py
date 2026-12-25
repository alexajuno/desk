import datetime
import statistics

from budget import endowment
from decisions.choice import Choice
from fmt import clock, length
from ledger.hours import midnight
from ledger.picks import TONIGHT

SETTINGS = {"stop": "23:00", "latest": "24:30", "notice": 30, "out": 90}
LATE = 60
DAY = 1440
ENOUGH = 2
STEP = 5


def settings(plan):
    return {**SETTINGS, **plan.get("decision", {}).get("tonight", {})}


def minutes_of(text):
    hours, minutes = map(int, text.split(":"))
    return hours * 60 + minutes


def evening_of(now):
    return (now - datetime.timedelta(hours=6)).date()


def into(day, at):
    return round((at - midnight(day)) / 60)


def rested(day):
    return day.weekday() >= 5


def usual(nights, evening, side):
    tomorrow = evening + datetime.timedelta(days=1)
    seen = [n for n in nights if n.day <= evening]
    alike = [n for n in seen if rested(n.day) == rested(tomorrow)]
    chosen = alike if len(alike) >= ENOUGH else seen
    if not chosen:
        return None
    return round(statistics.median(into(n.day, side(n)) for n in chosen) / STEP) * STEP


def best_stop(rules, wake, need):
    return min(max(DAY + wake - need, minutes_of(rules["stop"])), minutes_of(rules["latest"]))


def out_tonight(events, told, now, stop, rules):
    evening = evening_of(now)
    since, until = midnight(evening, stop - rules["out"]), midnight(evening, stop + rules["out"])
    held = [(datetime.datetime.fromisoformat(e["start"]), datetime.datetime.fromisoformat(e["end"])) for e in events
            if not e.get("allDay") and e.get("location")]
    held += [(f.start, f.end) for f in told if f.use == "leisure"]
    return any(a.timestamp() < until and b.timestamp() > since for a, b in held)


def weigh(plan, hours, events, now):
    evening, rules = evening_of(now), settings(plan)
    wake = usual(hours.nights, evening, lambda n: n.end)
    if wake is None:
        return None
    need = endowment.weekly(plan)["sleep"] * 60 / 7
    stop = best_stop(rules, wake, need)
    if now.timestamp() < midnight(evening, stop - rules["notice"]) or out_tonight(events, hours.awake, now, stop, rules):
        return None
    kind = "days off" if rested(evening + datetime.timedelta(days=1)) else "workdays"
    why = f"You wake near {clock(wake)} on {kind}. Stopping at {clock(stop)} gives you {length(DAY + wake - stop)} of sleep."
    last = next((n for n in reversed(hours.nights) if n.day == evening), None)
    if last:
        why += f" Last night you stopped at {clock(into(evening, last.start))} and got {'at most ' if last.guess else ''}{length((last.end - last.start) / 60)}."
    until = clock(wake)
    return Choice(TONIGHT, str(evening), f"Stop at {clock(stop)} tonight", why, "Park for tonight", "Stay up", f"Parked until {until}",
                  "desk stays quiet and the running chats finish without you.", midnight(evening, stop + LATE),
                  {"stop": stop, "wake": DAY + wake, "quiet_until": midnight(evening, DAY + wake)})


def outcome(pick, nights):
    morning = datetime.date.fromisoformat(pick.on) + datetime.timedelta(days=1)
    night = next((n for n in nights if n.day == morning), None)
    if not night:
        return None
    return {"stopped": into(morning, night.start) + DAY, "slept": round((night.end - night.start) / 60)}
