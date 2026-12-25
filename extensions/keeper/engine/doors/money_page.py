import calendar
import datetime

from budget import allowance
from budget import plan as planner
from budget import spending, timeline
from doors.payments import UNNAMED, picked, places, said
from ledger import bank, told
from ledger.row import LINES

YEAR = 12
MONTHS = 6
PLACES = 6


def week_of(plan, kept, diary, now):
    rules, today = plan["allowance"], now.date()
    if today < allowance.first_day(rules, today):
        return {"left": None, "allowance": rules["week"], "until": None, "food": 0, "free": None}
    w = allowance.week(plan, kept, diary, now)
    reserve = allowance.food_reserve(plan, w, today)
    return {"left": w.left, "allowance": w.allowance, "until": str(w.end - datetime.timedelta(days=1)), "food": reserve,
            "free": max(0, w.left - reserve)}


def salary_of(plan):
    gross, take = planner.gross_in(plan["income"]), planner.income_of(plan)
    fixed = sum(planner.middle(v) for k, v in plan["spend"].items() if k not in plan["allowance"]["lines"] and k != "room")
    parts = {"room": planner.middle(plan["spend"]["room"]), "savings": plan["save_on_payday"],
             "everyday": round(plan["allowance"]["week"] * allowance.WEEKS_A_MONTH), "subscriptions": fixed, "tax": gross - take}
    return {"whole": gross, "parts": [{"name": name, "amount": amount} for name, amount in parts.items()]}


def accounts_of(plan, kept, facts):
    name = bank.feed(plan)
    name = name[0].upper() + name[1:]
    out = [{"name": name, "amount": kept[-1].balance, "at": kept[-1].at[:10]}] if kept else []
    return out + [{"name": f.name, "amount": f.amount, "at": f.at} for f in told.balances(facts) if f.name != name]


def cost_in(plan, moves, month):
    return sum(planner.middle(v) for v in planner.lines_in(plan, moves, month)[1].values())


def runway_of(plan, log, now):
    savings, moves = log[-1]["savings"] if log else plan.get("savings", 0), plan.get("move", [])
    alone, moved = timeline.walk(plan, []), timeline.walk(plan, moves)
    pairs = [(month, mine, other) for (month, mine), (_, other) in zip(alone.series, moved.series) if month > now.strftime("%Y-%m")]
    return {
        "savings": savings, "spend": planner.spend_in(plan), "months": planner.freedom(plan, savings),
        "ahead": [{"month": month, "plan": mine / cost_in(plan, [], month), "moves": other / cost_in(plan, moves, month)} for month, mine, other in pairs[:YEAR]],
        "lives": [{"name": name, "plan": year, "moves": moved.free[name]} for name, year in alone.free.items()],
    }


def months_of(rows, lines, now):
    last = now.date().replace(day=1)
    out = []
    for _ in range(MONTHS):
        name = f"{last:%Y-%m}"
        found = spending.in_month(rows, name)
        out.append({"month": name, "lines": {line: sum(r.amount for r in found if (r.use or UNNAMED) == line) for line in (*lines, UNNAMED)}})
        last = (last - datetime.timedelta(days=1)).replace(day=1)
    while len(out) > 1 and not any(out[-1]["lines"].values()):
        out.pop()
    return out[::-1]


def view(plan, log, rows, kept, diary, facts, now, on=None, only=(), negate=False):
    first, today = (on or now.date()).replace(day=1), now.date()
    month, whole = first.strftime("%Y-%m"), calendar.monthrange(first.year, first.month)[1]
    present, last = month == today.strftime("%Y-%m"), min(whole, (today - first).days + 1)
    found = spending.in_month(rows, month)
    total, running, shown = 0, [], picked(found, only, negate)
    for day in range(1, last + 1):
        total += sum(r.amount for r in shown if r.day.day == day)
        running.append(total)
    lines = [line for line in LINES if line in plan["spend"]]
    budget = {line: planner.middle(plan["spend"][line]) for line in lines}
    return {
        "month": month, "days": whole, "today": today.isoformat(), "present": present, "spent": running,
        "budget": budget, "whole": sum(amount for line, amount in budget.items() if not only or (line in only) != negate),
        "lines": {line: sum(r.amount for r in found if r.use == line) for line in lines},
        "months": months_of(picked(rows, only, negate), lines, now), "since": min((t.at[:10] for t in kept if t.id > 0), default=None), "places": places(shown, PLACES), "latest": [said(r) for r in shown[::-1][:PLACES]], "count": len(shown),
        "unnamed": sum(r.amount for r in found if r.use is None),
        "week": week_of(plan, kept, diary, now) if present else None, "salary": salary_of(plan), "accounts": accounts_of(plan, kept, facts),
        "wage": planner.rate(plan), "runway": runway_of(plan, log, now),
    }
