import tomllib
from dataclasses import dataclass

from budget import tax as taxes
from budget import work
from fmt import label, money, money_range, month_name, table
from paths import DATA

PLAN = DATA / "plan.toml"


@dataclass
class Month:
    month: str
    saved: int
    savings: int
    events: list


@dataclass
class Stacked:
    name: str
    start: str
    end: int
    buffer: str | None
    year: int | None = None
    hours: int | None = None
    freedom: float = 0.0

    @property
    def per_hour(self):
        return self.year // self.hours if self.year is not None and self.hours else None


def load(path=PLAN):
    with open(path, "rb") as f:
        return tomllib.load(f)


def span(value):
    if isinstance(value, list):
        low, high = value
        return low, high
    return value, value


def middle(value):
    low, high = span(value)
    return (low + high) // 2


def months(start, end):
    year, month = map(int, start.split("-"))
    last = tuple(map(int, end.split("-")))
    out = []
    while (year, month) <= last:
        out.append(f"{year:04d}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return out


def next_month(month):
    year, number = map(int, month.split("-"))
    return f"{year + 1:04d}-01" if number == 12 else f"{year:04d}-{number + 1:02d}"


def lines_in(plan, moves, month):
    income = dict(plan["income"])
    spend = dict(plan["spend"])
    for move in moves:
        if month >= move["from"]:
            income.update(move.get("income", {}))
            spend.update(move.get("spend", {}))
    return income, spend


def at(plan, moves, month):
    out = plan
    for move in moves:
        if month >= move["from"]:
            if "tax" in move:
                out = {**out, "tax": {**out.get("tax", {}), **move["tax"]}}
            if "bonus" in move:
                out = {**out, "bonus": move["bonus"]}
    return out


def take_home(plan, gross):
    law = plan.get("tax")
    return taxes.net_of(law, gross) if law else gross


def gross_in(income):
    return sum(middle(v) for v in income.values())


def net_range(plan, income):
    return (take_home(plan, sum(span(v)[0] for v in income.values())),
            take_home(plan, sum(span(v)[1] for v in income.values())))


def left(plan, income, spend):
    low, high = net_range(plan, income)
    return low - sum(span(v)[1] for v in spend.values()), high - sum(span(v)[0] for v in spend.values())


def income_of(plan):
    return take_home(plan, gross_in(plan["income"]))


def bonus_share(plan, gross):
    law = plan.get("tax")
    return taxes.kept_share(law, gross, bonus_months(plan) * gross) if law else 1


def bonuses_in(plan, month, gross=None):
    paid = [b for b in plan.get("bonus", []) if int(month[5:7]) in b.get("paid", [])]
    if not paid:
        return []
    gross = gross_in(plan["income"]) if gross is None else gross
    base = gross * bonus_share(plan, gross)
    return [(b.get("name", "bonus"), round(b["months"] * base)) for b in paid]


@dataclass
class TaxYear:
    gross: int
    insurance: int
    tax: int
    net: int
    bonus_gross: int
    bonus_tax: int
    bonus_kept: int
    held: int
    back: int


def tax_year(plan):
    law = plan.get("tax")
    if not law:
        return None
    gross = gross_in(plan["income"])
    bonus_gross = round(bonus_months(plan) * gross)
    bonus_tax = taxes.year_tax(law, gross, bonus_gross) - taxes.year_tax(law, gross)
    held = 0
    for month in range(1, 13):
        extra = sum(b["months"] for b in plan.get("bonus", []) if month in b.get("paid", [])) * gross
        if extra:
            held += taxes.month_tax(law, gross, extra) - taxes.month_tax(law, gross)
    return TaxYear(gross, taxes.insurance(law, gross), taxes.month_tax(law, gross), taxes.net_of(law, gross),
                   bonus_gross, bonus_tax, bonus_gross - bonus_tax, held, held - bonus_tax)


def tax_lines(plan):
    year = tax_year(plan)
    if not year:
        return ""
    rows = [("a month", money(year.gross), money(year.insurance), money(year.tax), money(year.net)),
            ("bonuses, a year", money(year.bonus_gross), "0", money(year.bonus_tax), money(year.bonus_kept))]
    return (table(("Tax", "Gross", "Insurance", "Tax", "You get"), rows) +
            f"\nBonus months hold back {money(year.held)} of tax; {money(year.back)} comes back when the year is settled in spring.")


def year_bonus(plan, gross=None):
    return sum(bonus_in(plan, f"2000-{m:02d}", gross) for m in range(1, 13))


def bonus_in(plan, month, gross=None):
    return sum(amount for _, amount in bonuses_in(plan, month, gross))


def bonus_months(plan):
    return sum(b["months"] * len(b.get("paid", [])) for b in plan.get("bonus", []))


def paid_in(plan, month):
    return income_of(plan) + bonus_in(plan, month)


def spend_in(plan):
    return sum(middle(v) for v in plan["spend"].values())


def spend_range(plan, month):
    lines = plan["spend"].values()
    extra = -sum(e["amount"] for e in events_in(plan, month) if e["amount"] < 0)
    return sum(span(v)[0] for v in lines) + extra, sum(span(v)[1] for v in lines) + extra


def freed(plan, moves, month):
    base = sum(left(plan, plan["income"], plan["spend"])) // 2
    moved = sum(left(at(plan, moves, month), *lines_in(plan, moves, month))) // 2
    return moved - base


def events_in(plan, month):
    events = [e for e in plan.get("event", []) if e["month"] == month]
    schedule = plan.get("work", {})
    left = work.leave_left(schedule)
    if left and month == plan["end"]:
        events.append({"month": month, "name": f"{left} leave days kept", "amount": left * schedule["leave_bonus"]})
    events += [{"month": month, "name": name, "amount": amount} for name, amount in bonuses_in(plan, month) if amount]
    return events


def year_of(plan):
    return int(plan["start"][:4])


def schedule_in(plan, moves=(), month=None):
    schedule = dict(plan.get("work", {}))
    for move in moves:
        if month is None or month >= move["from"]:
            schedule.update(move.get("work", {}))
    return schedule


def year_hours(plan, moves=(), month=None):
    schedule = schedule_in(plan, moves, month)
    if schedule:
        return work.hours(schedule, year_of(plan))
    subjects = plan.get("time", {}).get("subject", {}).values()
    sold = sum(s["hours"] for s in subjects if s.get("kind") == "labour") * 52
    return work.Hours(sold, 0, 0) if sold else None


def sold_hours(plan):
    hours = year_hours(plan)
    return hours.sold / 52 if hours else 0


def rate(plan, moves=(), month=None):
    hours = year_hours(plan)
    if not hours:
        return None
    income, _ = lines_in(plan, moves, month or plan["start"])
    gross = gross_in(income)
    return int((take_home(plan, gross) * 12 + year_bonus(plan, gross)) // hours.sold)


def move_year(plan, moves, move):
    gain = freed(plan, moves, plan["end"]) - freed(plan, [m for m in moves if m is not move], plan["end"])
    year = gain * 12 - move.get("cost", 0)
    road = 0
    if "work" in move and plan.get("work"):
        before = year_hours(plan, [m for m in moves if m is not move])
        after = year_hours(plan, moves)
        road = after.held - before.held
    road += move.get("week_hours", 0) * 52
    price = rate(plan)
    if road and price:
        year -= round(road * price)
    hours = round(move.get("hours", 0) + road)
    return year, hours or None


def project(plan, moves, start=None, savings=None):
    start = start or plan["start"]
    savings = plan.get("savings", 0) if savings is None else savings
    rows = []
    growth = monthly_growth(plan)
    for month in months(start, plan["end"]):
        savings += round(savings * growth)
        saved = month_saving(plan, moves, month)
        savings += saved
        rows.append(Month(month, saved, savings, events_in(plan, month)))
    return rows


def shares(plan):
    assets = plan.get("asset", [])
    total = sum(a.get("share", 0) for a in assets)
    return [(a, a.get("share", 0) / total if total else 0) for a in assets]


def return_rate(plan):
    parts = shares(plan)
    if not any(share for _, share in parts):
        return plan.get("freedom", {}).get("return_rate", 0)
    return sum(a["real"] * share for a, share in parts)


def monthly_growth(plan):
    return return_rate(plan) / 12


def month_saving(plan, moves, month):
    events = events_in(plan, month)
    costs = sum(m.get("cost", 0) for m in moves if m["from"] == month)
    return plan["save_on_payday"] + freed(plan, moves, month) + sum(e["amount"] for e in events) - costs


def freedom(plan, savings):
    return savings / spend_in(plan)


def held_extra(plan):
    hours = year_hours(plan)
    return (hours.lunch + hours.commute) / 52 if hours else 0


def chosen_hours(plan):
    slept = plan.get("time", {}).get("subject", {}).get("sleep", {}).get("hours", 0)
    return 168 - sold_hours(plan) - held_extra(plan) - slept


def life_monthly(plan, life):
    if "target" in life:
        return life_paid(plan, life["target"])
    return sum(middle(v) for v in {**plan["spend"], **life.get("spend", {})}.values())


def free_at(plan, life):
    if "target" in life:
        return life["target"]
    return round(life_monthly(plan, life) * 12 / plan["freedom"]["safe_rate"])


def life_paid(plan, savings):
    return round(savings * plan["freedom"]["safe_rate"] / 12)


def paid_share(plan, savings):
    return life_paid(plan, savings) / spend_in(plan)


def years_to(target, savings, monthly, rate, limit=100):
    growth = rate / 12
    for month in range(limit * 12 + 1):
        if savings >= target:
            return round(month / 12, 1)
        savings += savings * growth + monthly
    return None


def buffer_target(plan):
    return plan["buffer_months"] * spend_in(plan)


def buffer_month(plan, rows):
    target = buffer_target(plan)
    return next((r.month for r in rows if r.savings >= target), None)


def this_year(plan):
    return [m for m in plan.get("move", []) if m["from"] <= plan["end"]]


def stack(plan, start=None, savings=None):
    out = []
    moves = this_year(plan)
    savings = plan.get("savings", 0) if savings is None else savings
    for count in range(len(moves) + 1):
        rows = project(plan, moves[:count], start, savings)
        end = rows[-1].savings if rows else savings
        if count == 0:
            out.append(Stacked("plan", start or plan["start"], end, buffer_month(plan, rows), freedom=freedom(plan, end)))
            continue
        move = moves[count - 1]
        year, hours = move_year(plan, moves[:count], move)
        out.append(Stacked(move["name"], move["from"], end, buffer_month(plan, rows), year, hours, freedom(plan, end)))
    return out


def month_lines(plan):
    income, spend = plan["income"], plan["spend"]
    rows = [(label(k), money_range(span(v))) for k, v in income.items()]
    withheld = gross_in(income) - income_of(plan)
    if withheld:
        rows.append(("tax and insurance", "−" + money(withheld)))
    rows += [(label(k), "−" + money_range(span(v))) for k, v in spend.items()]
    low, high = left(plan, income, spend)
    save = plan["save_on_payday"]
    rows += [("left on paper", money_range((low, high))), ("saved on payday", money(save)),
             ("slack", money_range((low - save, high - save)))]
    return table(("A month", ""), rows)


def year_lines(rows):
    return table(("Month", "Saved", "Savings", ""),
                 [(month_name(r.month), money(r.saved), money(r.savings),
                   ", ".join(f"{e['name']} {money(e['amount'])}" for e in r.events)) for r in rows])


def months_text(value):
    return "0 mo" if value == 0 else f"{value:.1f} mo"


def moves_lines(stacked, title="Moves, stacked"):
    rows = []
    for s in stacked:
        worth = [money(s.year) if s.year is not None else "", f"{s.hours}h" if s.hours else "",
                 money(s.per_hour) if s.per_hour is not None else ""]
        rows.append([("" if s.name == "plan" else "+ ") + s.name, month_name(s.start), money(s.end),
                     months_text(s.freedom), month_name(s.buffer) if s.buffer else "—", *worth])
    return table((title, "From", "End", "Freedom", "Buffer", "A year of it", "Costs", "Per hour"), rows)


def pace(plan, moves):
    return plan["save_on_payday"] + freed(plan, moves, plan["end"])


def freedom_lines(plan, savings, stacked):
    f = plan["freedom"]
    rate = return_rate(plan)
    lives = plan.get("life", [{"name": "as now"}])
    paces = [("plan", pace(plan, []), stacked[0].end), ("every move", pace(plan, plan.get("move", [])), stacked[-1].end)]
    rows = []
    for life in lives:
        target = free_at(plan, life)
        years = [years_to(target, start, monthly, rate) for _, monthly, start in paces]
        rows.append((life["name"], money(life_monthly(plan, life)), money(target),
                     *(f"{y:g} yrs" if y is not None else "100+ yrs" for y in years)))
    header = ("Free in which life", "A month", "Free at", *(f"{name}, {money(m)}/mo" for name, m, _ in paces))
    note = (f"Free at is 25 years of that life's spending ({f['safe_rate']:.0%} a year). Years count from the end of "
            f"{plan['end'][:4]}, saving at each pace with a {rate:.0%} real return.")
    return [f"Invested, savings pay {paid_share(plan, savings):.0%} of your month", "",
            table(header, rows), note, ""]


def headline(plan, savings, since):
    stacked = stack(plan)
    sold = sold_hours(plan)
    lines = [f"Freedom now: {months_text(freedom(plan, savings))} ({money(savings) if savings else '0'} saved, {since})",
             f"End of {plan['end'][:4]}: {months_text(stacked[0].freedom)} on the plan, "
             f"{months_text(stacked[-1].freedom)} with every move"]
    if plan.get("freedom"):
        lines += freedom_lines(plan, savings, stacked)
    if sold:
        slept = plan["time"]["subject"].get("sleep", {}).get("hours", 0)
        lines.append(f"Hours you choose: {round(chosen_hours(plan))} a week of 168, "
                     f"after {round(sold)} sold, {round(held_extra(plan))} held by work and {slept} slept")
    return "\n".join(lines)


def report(plan):
    start = plan.get("savings", 0)
    return "\n\n".join([
        f"{month_name(plan['start'])} {plan['start'][:4]} to {month_name(plan['end'])} {plan['end'][:4]}, "
        f"starting at {money(start) if start else '0'}",
        month_lines(plan),
        *([tax_lines(plan)] if plan.get("tax") else []),
        year_lines(project(plan, [])),
        f"Buffer goal: {plan['buffer_months']} months of freedom, {money(buffer_target(plan))}",
        moves_lines(stack(plan)),
        *([f"An hour of work sells for {money(rate(plan))}. Per hour is what a move earns for each hour it costs."]
          if rate(plan) else []),
    ])
