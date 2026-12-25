import calendar
import datetime
from dataclasses import dataclass

from budget import plan as planner
from fmt import money, money_range, month_name, table
from ledger import store

FIELDS = ("month", "savings", "wallet", "income", "note")
PAYDAY = 1


@dataclass
class Real:
    month: str
    income: int
    spent: int
    saved: int
    savings: int
    wallet: int
    plan_spent: tuple
    plan_savings: int
    vs_plan: int
    note: str


@dataclass
class Due:
    month: str
    on: datetime.date
    baseline: bool
    late: list
    payday: datetime.date
    save: int
    bonus: int


def previous_month(month):
    year, number = int(month[:4]), int(month[5:7])
    return f"{year - 1}-12" if number == 1 else f"{year}-{number - 1:02d}"


def last_day(month):
    year, number = int(month[:4]), int(month[5:7])
    return datetime.date(year, number, calendar.monthrange(year, number)[1])


def next_payday(today):
    if today.day <= PAYDAY:
        return today.replace(day=PAYDAY)
    return (today.replace(day=1) + datetime.timedelta(days=32)).replace(day=PAYDAY)


def due(plan, log, today):
    first = planner.next_month(log[-1]["month"]) if log else previous_month(plan["start"])
    month = max(first, today.strftime("%Y-%m"))
    late = planner.months(first, previous_month(month)) if first < month else []
    payday = next_payday(today)
    return Due(month, last_day(month), not log, late, payday, plan["save_on_payday"],
               planner.bonus_in(plan, payday.strftime("%Y-%m")))


def load(path=store.STORE):
    with store.reading(path) as db:
        return [{k: row[k] for k in FIELDS if row[k] is not None} for row in db.execute("select * from checkin order by month")]


def record(path, entry):
    with store.changing(path) as db:
        store.put(db, "checkin", "month", {k: entry.get(k) for k in FIELDS})


def months_from(plan, log):
    if len(log) < 2:
        return []
    plan_savings = {r.month: r.savings for r in planner.project(plan, [])}
    out = []
    for before, now in zip(log, log[1:]):
        income = now.get("income", planner.paid_in(plan, now["month"]))
        change = now["savings"] + now["wallet"] - before["savings"] - before["wallet"]
        expected = plan_savings.get(now["month"], plan.get("savings", 0))
        out.append(Real(now["month"], income, income - change, now["savings"] - before["savings"],
                        now["savings"], now["wallet"], planner.spend_range(plan, now["month"]),
                        expected, now["savings"] - expected, now.get("note", "")))
    return out


def ahead(plan, log):
    if not log:
        return None
    last = log[-1]
    start = planner.next_month(last["month"])
    if start > plan["end"]:
        return []
    return planner.stack(plan, start=start, savings=last["savings"])


def report(plan, log):
    if not log:
        return (f"Real: no check-ins yet. The first is the baseline, the day before {calendar.month_name[int(plan['start'][5:7])]}'s payday:\n"
                f"  keeper checkin {previous_month(plan['start'])} --savings {plan.get('savings', 0)} --wallet <wallet balance>")
    rows = months_from(plan, log)
    if not rows:
        return (f"Real: baseline on {log[0]['month']}, savings {money(log[0]['savings'])}, "
                f"wallet {money(log[0]['wallet'])}. The first real month shows after the next check-in.")
    out = [table(("Real", "Income", "Spent", "Plan spent", "Saved", "Savings", "vs plan", ""),
                 [(month_name(r.month), money(r.income), money(r.spent), money_range(r.plan_spent),
                   money(r.saved), money(r.savings), ("+" if r.vs_plan > 0 else "") + money(r.vs_plan), r.note)
                  for r in rows])]
    stacked = ahead(plan, log)
    if stacked:
        out.append(planner.moves_lines(stacked, "From the real numbers"))
    return "\n\n".join(out)
