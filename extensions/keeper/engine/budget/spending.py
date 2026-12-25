import calendar
from dataclasses import dataclass

from budget import plan as planner
from fmt import label, money, money_range, month_name, table
from ledger.row import LINES


@dataclass
class Line:
    line: str
    spent: int
    cap: tuple

    @property
    def left(self):
        return self.cap[1] - self.spent


def in_month(rows, month):
    return [r for r in rows if str(r.day).startswith(month)]


def so_far(plan, rows, month):
    found = in_month(rows, month)
    return [Line(line, sum(r.amount for r in found if r.use == line), planner.span(plan["spend"][line]))
            for line in LINES if line in plan["spend"]]


def unnamed(rows, month):
    return [r for r in in_month(rows, month) if r.use is None]


def report(plan, rows, today):
    month = today.strftime("%Y-%m")
    days = calendar.monthrange(today.year, today.month)[1]
    out = []
    for l in so_far(plan, rows, month):
        out.append((label(l.line), money(l.spent), money_range(l.cap), f"{money(-l.left)} over" if l.left < 0 else f"{money(l.left)} left"))
    loose = unnamed(rows, month)
    if loose:
        out.append(("unnamed", money(sum(r.amount for r in loose)), "", f"{len(loose)} payments"))
    return table((f"{month_name(month)}, day {today.day} of {days}", "Spent", "Budget", ""), out)
