from dataclasses import dataclass, field

from budget import plan as planner
from fmt import money, month_name, table


@dataclass
class Year:
    year: int
    savings: int
    age: int | None
    bought: list = field(default_factory=list)
    free: list = field(default_factory=list)


@dataclass
class Path:
    name: str
    years: list
    bought: dict
    free: dict
    targets: dict
    series: list = field(default_factory=list)


@dataclass
class Place:
    name: str
    real: float
    share: float | None
    worst: float | None
    free: dict


@dataclass
class Later:
    name: str
    start: str
    gross: int
    net: int
    spend: int
    left: int


def later(plan):
    moves = plan.get("move", [])
    out = []
    for index, move in enumerate(moves):
        if move["from"] <= plan["end"]:
            continue
        upto = moves[:index + 1]
        income, spend = planner.lines_in(plan, upto, move["from"])
        gross = planner.gross_in(income)
        net = planner.take_home(planner.at(plan, upto, move["from"]), gross)
        cost = sum(planner.middle(v) for v in spend.values())
        out.append(Later(move["name"], move["from"], gross, net, cost, net - cost))
    return out


def later_lines(plan):
    rows = [[m.name, f"{month_name(m.start)} {m.start[:4]}", money(m.gross), money(m.net), money(m.spend), money(m.left)]
            for m in later(plan)]
    header = [f"Moves after {plan['end'][:4]}", "From", "Gross", "Take-home", "Spending", "Left"]
    return table(header, rows) + "\nA month in the move's first year, in today's money. These moves count only in the every-move path."


def horizon(plan):
    return plan.get("freedom", {}).get("horizon", int(plan["end"][:4]) + 30)


def item_freed(plan, moves, item):
    _, spend = planner.lines_in(plan, moves, plan["end"])
    changes = item.get("spend", {})
    return sum(planner.middle(spend.get(k, 0)) - planner.middle(v) for k, v in changes.items())


def raised(plan, income, year, since=None):
    f = plan.get("freedom", {})
    years = max(0, min(year, f.get("raise_until", year)) - (since or int(plan["end"][:4])))
    return round(income * ((1 + f.get("raise", 0)) ** years - 1))


def item_return(plan, moves, item):
    hours = item.get("week_hours", 0)
    price = (planner.rate(plan, moves, plan["end"]) or 0) if hours else 0
    return item_freed(plan, moves, item) + round(hours * 52 / 12 * price)


def payback(plan, moves, item):
    monthly = item_return(plan, moves, item)
    return item["price"] / monthly if monthly > 0 else None


def pays(plan, moves, item):
    if item.get("kind") != "invest":
        return None
    months = payback(plan, moves, item)
    return months is not None and ("lasts" not in item or months <= item["lasts"] * 12)


def life_target(plan, life, owned):
    if "target" in life:
        return life["target"]
    spend = {**plan["spend"], **life.get("spend", {})}
    for item in owned:
        if life["name"] in item.get("lives", []):
            spend.update(item.get("spend", {}))
    monthly = sum(planner.middle(v) for v in spend.values())
    return round(monthly * 12 / plan["freedom"]["safe_rate"])


def later_saving(plan, moves, month, end_year):
    law = planner.at(plan, moves, month)
    gross = planner.gross_in(planner.lines_in(plan, moves, month)[0])
    since = max([end_year, *(int(m["from"][:4]) for m in moves if m["from"] <= month and "income" in m)])
    now = gross + raised(plan, gross, int(month[:4]), since)
    costs = sum(m.get("cost", 0) for m in moves if m["from"] == month)
    return (plan["save_on_payday"] + planner.freed(plan, moves, month) - costs
            + planner.take_home(law, now) - planner.take_home(law, gross) + planner.bonus_in(law, month, now))


def walk(plan, moves, name="plan"):
    every = plan.get("item", [])
    items = sorted((i for i in every if pays(plan, moves, i) is not False), key=lambda i: i["year"])
    lives = plan.get("life", [])
    born = plan.get("born")
    growth = planner.monthly_growth(plan)
    savings = plan.get("savings", 0)
    owned, extra = [], 0
    bought = {i["name"]: None for i in every}
    free = {l["name"]: None for l in lives}
    queue = list(items)
    years, current, series = [], None, []
    end_year = int(plan["end"][:4])
    for month in planner.months(plan["start"], f"{horizon(plan)}-12"):
        year = int(month[:4])
        if current is None or current.year != year:
            current = Year(year, 0, year - born if born else None)
            years.append(current)
        savings += round(savings * growth)
        if month <= plan["end"]:
            saved = planner.month_saving(plan, moves, month)
        else:
            saved = later_saving(plan, moves, month, end_year)
        savings += saved + extra
        while queue and queue[0]["year"] <= year and savings >= queue[0]["price"]:
            item = queue.pop(0)
            savings -= item["price"]
            extra += item_freed(plan, moves, item)
            owned.append(item)
            bought[item["name"]] = month
            current.bought.append(item["name"])
        current.savings = savings
        series.append((month, savings))
        if month.endswith("-12"):
            for life in lives:
                if free[life["name"]] is None and savings >= life_target(plan, life, owned):
                    free[life["name"]] = year
                    current.free.append(life["name"])
    targets = {l["name"]: life_target(plan, l, owned) for l in lives}
    return Path(name, years, bought, free, targets, series)


def paths(plan):
    moves = plan.get("move", [])
    out = [walk(plan, [], "the plan")]
    if moves:
        out.append(walk(plan, moves, "every move"))
    return out


def at_rate(plan, rate):
    return {**plan, "asset": [], "freedom": {**plan.get("freedom", {}), "return_rate": rate}}


def places(plan):
    moves = plan.get("move", [])
    out = [Place(a["name"], a["real"], share, a.get("worst"), walk(at_rate(plan, a["real"]), moves).free)
           for a, share in planner.shares(plan)]
    out.append(Place("your mix", planner.return_rate(plan), None, None, walk(plan, moves).free))
    return out


def percent(value):
    return "" if value is None else f"{value:.0%}".replace("-", "−") if value else "0"


def places_lines(plan):
    lives = [l["name"] for l in plan.get("life", [])]
    rows = [[p.name, f"{p.real:.1%}", percent(p.share), percent(p.worst),
             *(str(p.free[l] or f"after {horizon(plan)}") for l in lives)] for p in places(plan)]
    path = "every move" if plan.get("move") else "the plan"
    return table([f"Where savings sit, {path}", "Real", "Share", "Worst fall", *(f"free, {l}" for l in lives)], rows)


def report(plan, every=5):
    walked = paths(plan)
    first = walked[0].years
    marks = {y.year for y in first if (y.year - first[0].year) % every == 0} | {first[-1].year}
    for path in walked:
        marks |= {y.year for y in path.years if y.bought or y.free}
    header = ["Year", "Age", *(p.name for p in walked), "What happens"]
    rows = []
    for index, y in enumerate(first):
        if y.year not in marks:
            continue
        cells = [str(y.year), str(y.age) if y.age is not None else ""]
        notes = []
        for path in walked:
            row = path.years[index]
            cells.append(money(row.savings))
            for thing in row.bought:
                notes.append(f"{path.name}: buys {thing}")
            for life in row.free:
                notes.append(f"{path.name}: free in {life}")
        rows.append([*cells, "; ".join(notes)])
    out = [table(header, rows, left=(0, len(header) - 1))]
    f = plan.get("freedom", {})
    if f.get("raise"):
        until = f" until {f['raise_until']}" if "raise_until" in f else ""
        out[0] += f"\nPay rises {f['raise']:.0%} a year after inflation{until}, and every raise is saved."
    out[0] += "\nAll in today's money: returns and raises are after inflation."
    item_rows = []
    for item in sorted(plan.get("item", []), key=lambda i: i["year"]):
        paid = pays(plan, [], item)
        when = ["doesn't pay" if paid is False else path.bought[item["name"]] or "never" for path in walked]
        months = payback(plan, [], item)
        back = "never" if months is None else f"{months / 12:.1f} yrs"
        item_rows.append([item["name"], item.get("kind", "live"), money(item["price"]),
                          money(item_return(plan, [], item)), back,
                          f"{item['lasts']} yrs" if "lasts" in item else "", str(item["year"]), *when])
    if later(plan):
        out.append(later_lines(plan))
    if item_rows:
        out.append(table(["Item", "Kind", "Price", "Frees a month", "Pays back", "Lasts", "Wanted",
                          *(f"bought, {p.name}" for p in walked)], item_rows))
    free_rows = [[life["name"], money(life_target(plan, life, [])),
                  *(str(p.free[life["name"]] or f"after {horizon(plan)}") for p in walked)]
                 for life in plan.get("life", [])]
    if free_rows:
        out.append(table(["Free in", "At", *(f"free, {p.name}" for p in walked)], free_rows))
    if plan.get("asset"):
        out.append(places_lines(plan))
    return "\n\n".join(out)
