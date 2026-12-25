import datetime
from dataclasses import dataclass

from budget import plan as planner
from fmt import money, table
from ledger.diary import UNASKED, moment_of

WEEKS_A_MONTH = 365.25 / 12 / 7
HOLD = datetime.timedelta(days=7)
CLOSE = 0.05
HEALTH = "health"


@dataclass
class Week:
    start: datetime.date
    end: datetime.date
    allowance: int
    spent: int
    held: int
    payments: list
    debt: int

    @property
    def left(self):
        return self.allowance - self.spent - self.held


def monday(day):
    return day - datetime.timedelta(days=day.weekday())


def food_week(plan):
    return round(plan["allowance"]["food_month"] / WEEKS_A_MONTH)


def slack_month(plan):
    fixed = sum(planner.middle(v) for line, v in plan["spend"].items() if line not in plan["allowance"]["lines"])
    return round(planner.income_of(plan) - plan["save_on_payday"] - fixed - plan["allowance"]["week"] * WEEKS_A_MONTH)


def settled(kept, diary):
    found, taken = {}, set()
    for a in diary:
        if not a.bought:
            continue
        asked = moment_of(a.at)
        for t in kept:
            if (t.spent and t.id not in taken and asked <= moment_of(t.at) <= asked + 2 * HOLD
                    and abs(t.spent - a.price) <= a.price * CLOSE):
                found[a.id] = t
                taken.add(t.id)
                break
    return found


def first_day(rules, today):
    return rules["beta"] if "beta" in rules and today < rules["start"] else rules["start"]


def week(plan, kept, diary, now):
    rules = plan["allowance"]
    today = now.date()
    begin = first_day(rules, today)
    diary = [a for a in diary if a.at[:10] >= str(begin)]
    paid_by = settled(kept, diary)
    from_slack = {paid_by[a.id].id for a in diary if a.slack and a.id in paid_by}
    held = sum(a.price for a in diary
               if a.bought and not a.slack and a.id not in paid_by and now - HOLD <= moment_of(a.at) <= now)
    debt = 0
    first = monday(begin)
    while True:
        start, end = max(first, begin), first + datetime.timedelta(days=7)
        share = (end - start).days / 7
        base, floor = round(rules["week"] * share), round(food_week(plan) * share)
        allowance = max(floor, base - debt)
        payments = [t for t in kept if t.spent and t.id not in from_slack and str(start) <= t.at[:10] < str(end)]
        spent = sum(t.spent for t in payments)
        debt = max(0, debt - (base - allowance)) + max(0, spent - allowance)
        if today < end:
            return Week(start, end, allowance, spent, held, payments, debt)
        first = end


def slack_used(plan, kept, diary, since, month=""):
    paid_by = settled(kept, diary)
    return sum(paid_by[a.id].spent if a.id in paid_by else a.price for a in diary
               if a.bought and a.slack and a.line != HEALTH and a.at.startswith(month)
               and a.at[:10] >= str(since))


def slack_left(plan, kept, diary, now):
    return slack_month(plan) - slack_used(plan, kept, diary, first_day(plan["allowance"], now.date()), now.strftime("%Y-%m"))


def next_month(day):
    return (day.replace(day=1) + datetime.timedelta(days=32)).replace(day=1)


def food_reserve(plan, w, today):
    return round(food_week(plan) / 7 * ((w.end - today).days - 1))


def report(plan, kept, diary, now):
    rules = plan["allowance"]
    today = now.date()
    begin = first_day(rules, today)
    if today < begin:
        lines = [f"The weekly allowance starts on {begin:%a %d %b %Y}."]
        payments = [t for t in kept if t.spent and t.at[:10] >= str(monday(today))]
    else:
        w = week(plan, kept, diary, now)
        payments = w.payments
        left = f"{money(-w.left)} over {money(w.allowance)}" if w.left < 0 else f"{money(w.left)} left of {money(w.allowance)}"
        lines = [f"Week from {w.start:%a %d %b}: {left}" + (f", after {money(w.held)} promised" if w.held else "")]
        free = max(0, w.left - food_reserve(plan, w, today))
        lines.append(f"For anything but food: {money(free)}")
        if w.allowance < rules["week"] and w.start == monday(w.start):
            lines.append(f"The week pays back {money(rules['week'] - w.allowance)} of an earlier one.")
        lines.append(f"Slack this month: {money(max(0, slack_left(plan, kept, diary, now)))} of {money(slack_month(plan))}")
        if begin < rules["start"]:
            lines.append(f"Beta: the weeks start over on {rules['start']:%a %d %b %Y}.")
    unasked = [a for a in diary if a.say == UNASKED and a.at[:10] >= str(monday(today))]
    if unasked:
        times = ", ".join(f"{moment_of(a.at):%a %H:%M}" for a in unasked)
        lines.append(f"Ordered without asking this week: {len(unasked)}, {times}")
    if kept:
        lines.append(f"In the account: {money(kept[-1].balance)}")
    counted = sum(t.at.startswith(now.strftime("%Y-%m")) for t in kept)
    reader = plan.get("bank", {})
    if "free" in reader and counted >= reader["free"] * 0.8:
        lines.append(f"{reader.get('reader', 'The bank feed')} counted {counted} of its {reader['free']} free transactions this month.")
    if payments:
        rows = [(f"{moment_of(t.at):%a %H:%M}", money(t.spent), t.text) for t in payments]
        lines += ["", table(("When", "Out", "What"), rows, left=(0, 2))]
    return "\n".join(lines)
