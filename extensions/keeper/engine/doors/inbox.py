import datetime

from decisions import allocation, tonight
from ledger import picks as kept
from ledger.picks import ACCEPT, ALLOCATION, CAPITAL, TONIGHT

LOOK_BACK = 14
NEXT = "The next one comes tonight, half an hour before it is time to stop."


def due(plan, ledger, log, now):
    evening = tonight.evening_of(now)
    minutes = tonight.into(evening, now.timestamp())
    rules = tonight.settings(plan)
    if minutes >= tonight.minutes_of(rules["stop"]) - rules["notice"]:
        hours = ledger.hours(evening - datetime.timedelta(days=LOOK_BACK - 1), now)
        found, _ = ledger.events(evening, 2)
        choice = tonight.weigh(plan, hours, found, now)
        if choice:
            return choice
    monday = allocation.week_of(now)
    if monday:
        return allocation.weigh(plan, ledger.hours(monday, now).rows(), ledger.picks, now)
    return None


def shaped(pick, choice):
    return {"id": pick.id, "kind": pick.kind, "title": pick.title, "why": pick.why, "said": pick.said, "accept": choice.accept,
            "refuse": choice.refuse, "done": choice.done, "after": choice.after,
            "until": choice.data.get("quiet_until"), "at": pick.shown, "ends": choice.ends}


def view(plan, ledger, log, now, keep=True):
    choice = due(plan, ledger, log, now)
    if not choice:
        return None
    if not keep:
        return shaped(kept.Pick(0, choice.kind, choice.on, choice.title, choice.why, choice.data, shown=now.timestamp()), choice)
    return shaped(kept.show(ledger.paths.db, choice.kind, choice.on, choice.title, choice.why, choice.data, now), choice)


def answer(ledger, id, said, now):
    pick = kept.answer(ledger.paths.db, id, said, now)
    return {"id": pick.id, "said": pick.said}


def report(plan, ledger, log, now, limit=15):
    seen = ledger.picks[-limit:]
    if not seen:
        return "No decision has come up yet."
    nights = ledger.hours(now.date() - datetime.timedelta(days=LOOK_BACK), now).nights
    lines = []
    for p in seen:
        line = f"#{p.id}  {p.on}  {p.title}: {'taken' if p.said == ACCEPT else 'refused' if p.said else 'not answered'}"
        did = tonight.outcome(p, nights) if p.kind == TONIGHT else None
        if did:
            line += f"; you stopped at {tonight.clock(did['stopped'])} and slept {tonight.length(did['slept'])}"
        lines.append(line)
    for kind in (TONIGHT, ALLOCATION, CAPITAL):
        if kept.ignored(ledger.picks, kind):
            lines.append(f"{kind} was taken none of the last {kept.TRIAL[kind]} times it came up: change it or drop it.")
    return "\n".join(lines)
