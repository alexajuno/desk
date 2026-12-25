import datetime

from budget import meals
from budget import plan as planner
from budget.allowance import HEALTH, HOLD, first_day, food_reserve, food_week, next_month, slack_left, slack_month, week
from fmt import label, money, table
from ledger import bank
from ledger import diary as diaries
from ledger import store
from ledger.diary import UNASKED, moment_of

SAME = 0.1
STALE = datetime.timedelta(days=30)


def waited(diary, price, line, today):
    until = None
    for a in diary:
        if a.line != line or abs(a.price - price) > a.price * SAME:
            continue
        if a.bought:
            until = None
        elif a.say == "wait" and a.source == "slack" and not until:
            day = datetime.date.fromisoformat(a.until)
            until = day if today <= day + STALE else None
    return until


def judge(plan, kept, diary, price, line, what, now, need, portions):
    rules = plan["allowance"]
    today = now.date()
    if line == "food" and "meals" in plan:
        refusal = meals.refusal(plan["meals"], diary, what, portions, now)
        if refusal:
            return "no", None, None, refusal
    begin = first_day(rules, today)
    if today < begin:
        return "yes", None, None, f"The weekly allowance starts on {begin:%a %d %b %Y}, so money is not held back yet."
    if line == HEALTH:
        return "yes", "slack", None, "Health never needs asking."
    w = week(plan, kept, diary, now)
    spare = slack_left(plan, kept, diary, now)
    reserve = 0 if line == "food" else food_reserve(plan, w, today)
    free = w.left - reserve
    big = price >= plan.get("rules", {}).get("wait_a_week_over", float("inf"))
    if price <= free and (not big or need):
        return "yes", "week", None, f"The week keeps {money(free - price)} after it" + (", with its food set aside." if reserve else ".")
    if line == "food":
        eaten = sum(a.price for a in diary if a.bought and a.line == "food" and str(w.start) <= a.at[:10] < str(w.end))
        if eaten + price <= food_week(plan):
            return "yes", "slack", None, f"The week is used up, and food is never cut below {money(rules['food_month'])} a month."
        room = max(w.left, food_week(plan) - eaten, 0)
        return "no", None, None, f"Food ordered this week is {money(eaten)}, and the week has {money(max(w.left, 0))} left. Something up to {money(room)} fits."
    if need:
        if price <= spare:
            return "yes", "slack", None, f"It can't wait, and slack has {money(spare)} this month."
        return "no", None, None, f"Slack has {money(spare)} left this month, so savings would pay the rest. Overrule it if it can't wait."
    kept_back = f"The week has {money(max(w.left, 0))} left and {money(reserve)} of it is the food of the days to come."
    ahead = max(food_week(plan), rules["week"] - w.debt) - food_week(plan)
    if price <= ahead and not big:
        return "wait", "week", w.end, f"{kept_back} Next week has {money(ahead)} for things like this."
    if price > slack_month(plan):
        saving = round(price / plan["save_on_payday"], 1)
        return "no", None, None, f"It is more than a month's slack, {money(slack_month(plan))}, and costs {saving:g} months of saving. Put it on the wish list first."
    until = waited(diary, price, line, today) or today + HOLD
    if price > spare:
        return "wait", "slack", max(until, next_month(today)), f"Slack has {money(max(spare, 0))} left this month."
    if until <= today:
        return "yes", "slack", None, f"It waited its week, and slack has {money(spare)} this month."
    return "wait", "slack", until, "It is more than a week can carry, so it waits a week. If you still want it then, slack pays."


def ask(plan, kept, path, price, line, what, now, need=False, portions=0):
    lines = (*plan["allowance"]["lines"], HEALTH)
    if line not in lines:
        raise ValueError(f"{line} is not paid from the week; the lines are {', '.join(lines)}")
    with store.changing(path) as db:
        diary = diaries.load(db)
        say, source, until, why = judge(plan, kept, diary, price, line, what, now, need, portions)
        move = 0
        if say == "yes" and source == "slack":
            move = price
        elif say == "yes" and source == "week" and kept:
            move = max(0, price + week(plan, kept, diary, now).held - kept[-1].balance)
        return diaries.record(db, now, what=what, price=price, line=line, say=say, why=why, source=source,
                              until=str(until) if until else None, move=move, need=need, portions=portions)


def day_name(text):
    return f"{datetime.date.fromisoformat(text):%a %d %b}"


def labour(plan, price):
    wage = planner.rate(plan)
    if not wage or price <= 0:
        return ""
    hours = price / wage
    said = f"{hours:.0f}h of work" if hours >= 1.5 else "an hour of work" if hours >= 0.75 else f"{round(hours * 60 / 5) * 5}m of work"
    runway = price / planner.spend_in(plan)
    return f"{said} and {runway:.1f} months of runway" if runway >= 0.25 else said


def answer_report(plan, a):
    far = f" {a.until[:4]}" if a.until and a.until[:4] > str(int(a.at[:4]) + 1) else ""
    head = {"yes": "YES", "no": "NO"}.get(a.say) or f"WAIT until {day_name(a.until)}{far}"
    lines = [f"#{a.id} {head}: {a.what}, {money(a.price)}, {label(a.line)}", f"That is {labour(plan, a.price)}. {a.why}"]
    if a.move:
        lines.append(f"Move {money(a.move)} from {bank.savings(plan)} first.")
    return "\n".join(lines)


def overrule_report(a):
    return f"#{a.id} overruled: {a.what}, {money(a.price)}. It comes out of this week and the weeks after."


def diary_report(diary, last=20):
    if not diary:
        return "Nothing asked yet."
    rows = [(a.id, f"{moment_of(a.at):%a %d %b %H:%M}", "overruled" if a.overruled else a.say,
             "?" if a.say == UNASKED else money(a.price), a.what, a.why)
            for a in diary[-last:]]
    return table(("#", "When", "Answer", "Price", "What", "Why"), rows, left=(1, 2, 4, 5))
