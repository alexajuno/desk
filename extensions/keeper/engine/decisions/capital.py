import datetime
import re
from dataclasses import dataclass
from pathlib import Path

from budget import endowment
from budget import plan as planner
from decisions.choice import Choice
from fmt import length, money, month_name
from ledger.picks import ACCEPT, CAPITAL

LONG = datetime.timedelta(days=90)
REACHED = re.compile(r"interview|take-home|work sample|aptitude test|phone screen|vòng|phỏng vấn", re.I)
RATE = 0.1
MANY = 20
KEPT = 0.75
FULL = {"Jan": "January", "Feb": "February", "Mar": "March", "Apr": "April", "Jun": "June", "Jul": "July", "Aug": "August",
        "Sep": "September", "Oct": "October", "Nov": "November", "Dec": "December"}


@dataclass
class Sent:
    company: str
    on: datetime.date
    reached: bool


def sent(path):
    path = Path(path).expanduser()
    if not path.exists():
        return []
    out = []
    for row in path.read_text().splitlines():
        cells = [c.strip() for c in row.strip("|").split(" | ")]
        found = re.match(r"\d{4}-\d{2}-\d{2}", cells[2]) if row.startswith("| ") and len(cells) >= 4 else None
        if found:
            out.append(Sent(cells[0], datetime.date.fromisoformat(found[0]), bool(REACHED.search(cells[3]))))
    return out


def full(month):
    return FULL.get(month_name(month), month_name(month))


def runway(plan, log):
    return planner.freedom(plan, log[-1]["savings"]) if log else None


def general_week(plan, rows, now):
    first = now.date().replace(day=1)
    held = [r for r in rows if r.resource == "time" and r.day >= first]
    if not held:
        return None
    days = (now.date() - min(r.day for r in held)).days + 1
    return sum(r.minutes for r in held if r.subject == "general") / days * 7


def next_step(plan, month):
    return next((m for m in sorted(plan.get("move", []), key=lambda m: m["from"]) if "income" in m and m["from"] > month), None)


def worth_of(subject):
    if "why" in subject:
        return f", and {subject['why']}"
    return f". They are for {subject['for']}" if "for" in subject else ""


def focus_of(plan, week, tried, month):
    reached = sum(s.reached for s in tried)
    hours = endowment.subjects(plan)
    search, general = hours.get("job_search", {}).get("hours", 0), hours.get("general", {}).get("hours", 0)
    if len(tried) >= MANY and reached < len(tried) * RATE:
        return ("first round", f"Spend {full(month)}'s {search}h a week of job search on the CV, not on sending more",
                f"{len(tried)} applications in 90 days, {reached} reached a round, so the first round is where it stops.")
    if week is not None and week < general * 60 * KEPT:
        return ("general", f"Keep {general}h a week for general skills in {full(month)}",
                f"They got {length(week)} a week this month{worth_of(hours['general'])}.")
    if len(tried) < MANY:
        return ("applications", f"Send 2 applications a week in {full(month)}", f"Only {len(tried)} went out in 90 days.")
    return ("interviews", f"Practise interviews in {full(month)}", f"{reached} of {len(tried)} applications reached a round, so passing it is what is left.")


def weigh(plan, log, rows, applications, now):
    month = planner.next_month(now.strftime("%Y-%m"))
    tried = [s for s in applications if s.on > now.date() - LONG]
    week = general_week(plan, rows, now)
    focus, title, why = focus_of(plan, week, tried, month)
    lines = []
    held = runway(plan, log)
    if held is not None:
        lines.append(f"Savings hold {held:.1f} months of your spending.")
    lines.append(why)
    step = next_step(plan, now.strftime("%Y-%m"))
    if step:
        away = len(planner.months(month, step["from"]))
        lines.append(f"The next step is the {step['name']}, {away} month{'s' if away != 1 else ''} away.")
    return Choice(CAPITAL, now.strftime("%Y-%m-01"), title, " ".join(lines), f"Make it {full(month)}'s focus", "Not this",
                  f"{full(month)}'s focus", title + ".", data={"focus": focus, "month": month, "save": plan["save_on_payday"], "runway": held})


def focus(picks, month):
    return next((p for p in reversed(picks) if p.kind == CAPITAL and p.said == ACCEPT and p.data.get("month") == month), None)


def report(plan, log, rows, applications, now):
    choice = weigh(plan, log, rows, applications, now)
    lines = [choice.title + ".", choice.why, f"On payday, move {money(plan['save_on_payday'])} to savings first."]
    if not log or log[-1]["month"] != now.strftime("%Y-%m"):
        lines.append(f"No balances yet for {full(now.strftime('%Y-%m'))}: ask what is in savings and in the wallet, then run checkin.")
    return "\n".join(lines)
