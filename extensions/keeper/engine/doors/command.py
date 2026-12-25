import argparse
import datetime
import re
from collections import Counter
from pathlib import Path

from budget import allowance, change, endowment, meals, prices, real, spending, timeline, tokens
from budget import plan as planner
from decisions import allocation, capital, outings, wishes
from decisions import price as pricing
from doors import inbox, payments, time_page
from doors.pages import ledger_for
from fmt import amount, label, length, money, month_name, table
from ledger import book, orders, picks, store, told
from ledger import diary as diaries
from ledger.row import LINES, MOVED, USES

DAY_HELP = "the day: today, yesterday, tomorrow or a date such as 2026-12-19; today by default"
RANGE = re.compile(r"(\d{1,2}):(\d{2})\s*(?:-|–|to)\s*(\d{1,2}):(\d{2})")


def plan_of(args):
    return planner.load(args.plan)


def ledger_of(args):
    return ledger_for(plan_of(args), args.paths)


def today(args):
    return datetime.date.fromisoformat(args.today) if args.today else datetime.date.today()


def moment(args):
    clock = datetime.datetime.now()
    return datetime.datetime.combine(today(args), clock.time()) if args.today else clock


def day_in(args, text):
    text = (text or "today").strip().lower()
    away = {"today": 0, "yesterday": -1, "tomorrow": 1}
    return today(args) + datetime.timedelta(days=away[text]) if text in away else datetime.date.fromisoformat(text)


def on_day(args):
    return day_in(args, getattr(args, "on", None))


def after(text):
    return f"\n{text}" if text else ""


def end_of(args, day):
    morning = datetime.datetime.combine(day + datetime.timedelta(days=1), datetime.time(6))
    return min(moment(args), morning)


def show_day(args):
    ledger, day = ledger_of(args), on_day(args)
    hours = ledger.hours(day, end_of(args, day))
    paid = ledger.money(moment(args))
    return time_page.day_report(hours, hours.rows(), day, paid, time_page.paid_by_event(paid))


def week_from(args):
    return endowment.monday(on_day(args))


def show_week(args):
    plan, ledger, first = plan_of(args), ledger_of(args), week_from(args)
    last = min(first + datetime.timedelta(days=6), today(args))
    hours = ledger.hours(first, end_of(args, last))
    rows = hours.rows()
    lines = [endowment.report(plan, rows, first, last, f"{first:%d %b} to {last:%d %b}, day {(last - first).days + 1} of 7")]
    apps = Counter()
    for r in rows:
        if r.use == "leisure":
            apps[r.name] += r.minutes
    if apps:
        lines.append("Leisure went to " + ", ".join(f"{name} {length(m)}" for name, m in apps.most_common(5)) + ".")
    limit = allocation.limit_of(ledger.picks, first)
    if limit:
        lines.append(f"This week's cap: {limit.data['from']} at most {length(limit.data['limit'])}, and {limit.data['hours']}h more for {label(limit.data['to'])}.")
    return "\n".join(lines + phone_line(hours) + outings_lines([*rows, *in_days(ledger.money(moment(args)), first, last)]))


def in_days(rows, first, last):
    return [r for r in rows if first <= r.day <= last]


def phone_line(hours):
    if not hours.phone_until:
        return ["The phone's use has not been read for these days."]
    read = datetime.datetime.fromtimestamp(hours.phone_until)
    late = hours.now - hours.phone_until > 6 * 3600
    return [f"The phone was last read {read:%a %d %b %H:%M}, so what it was used for since is missing."] if late else []


def month_of(args):
    return args.month or today(args).strftime("%Y-%m")


def month_days(args, month):
    first = datetime.date.fromisoformat(f"{month}-01")
    last = datetime.date.fromisoformat(f"{planner.next_month(month)}-01") - datetime.timedelta(days=1)
    return first, min(last, today(args))


def show_month(args):
    plan, ledger, month = plan_of(args), ledger_of(args), month_of(args)
    first, last = month_days(args, month)
    paid = ledger.money(moment(args))
    hours = ledger.hours(first, end_of(args, last))
    rows = hours.rows()
    done = endowment.spent(rows, first, last)
    since = min((r.day for r in rows), default=first)
    lines = [spending.report(plan, paid, last), "",
             f"Hours since {since:%d %b}: " + ", ".join(f"{use} {length(done[use])}" for use in USES if done[use])]
    return "\n".join(lines + outings_lines([*rows, *in_days(paid, first, last)]))


def outings_of(rows):
    out = {}
    for r in rows:
        if r.event:
            held = out.setdefault(r.event, [r.day, 0, 0])
            held[0] = min(held[0], r.day)
            held[1] += r.minutes
            held[2] += r.paid
    return out


def outings_lines(rows):
    found = outings_of(rows)
    if not found:
        return []
    lines = [(f"{on:%a %d %b}", name, length(minutes), money(paid)) for name, (on, minutes, paid) in sorted(found.items(), key=lambda i: i[1][0])]
    lines.append(("", "in all", length(sum(m for _, m, _ in found.values())), money(sum(p for _, _, p in found.values()))))
    return ["", table(("When", "Outing", "Hours", "Money"), lines, left=(0, 1))]


def show_out(args):
    ledger, month = ledger_of(args), month_of(args)
    first, last = month_days(args, month)
    paid = in_days(ledger.money(moment(args)), first, last)
    rows = [r for r in ledger.hours(first, end_of(args, last)).rows() if r.event]
    lines = outings_lines([*rows, *paid])
    loose = [r for r in paid if r.use == "going_out" and not r.event]
    if loose:
        lines.append(f"Going out with no hours told: {', '.join(f'{r.name} {money(r.amount)} on {r.day:%d %b}' for r in loose)}.")
    plan = plan_of(args)
    going = sum(r.amount for r in paid if r.use == "going_out")
    lines.append(f"Going out in {month_name(month)}: {money(going)} of {money(planner.middle(plan['spend']['going_out']))}.")
    return "\n".join(lines).strip("\n")


def show_left(args):
    plan, ledger, now = plan_of(args), ledger_of(args), moment(args)
    rows = ledger.hours(endowment.monday((now - datetime.timedelta(hours=6)).date()), now).rows()
    left = endowment.left(plan, rows, now)
    owed = ", ".join(f"{use} {length(m)}" for use, m in left["owed"].items() if m >= 30)
    lines = [f"{length(left['ahead'])} until Monday morning. Still owed to the budget: {owed or 'nothing'}."]
    free = left["free"]
    lines.append(f"That leaves {length(free)} for anything else." if free >= 0 else f"That is {length(-free)} more than there is, so something gives.")
    return "\n".join(lines) + "\n\n" + show_bank(args)


def show_bank(args):
    ledger = ledger_of(args)
    return allowance.report(plan_of(args), ledger.counted, ledger.diary, moment(args))


def times(args):
    found = RANGE.fullmatch(args.when.strip())
    if not found:
        raise ValueError(f"can't read {args.when!r}, write it as 14:00-16:45")
    a, b, c, d = map(int, found.groups())
    day = on_day(args)
    start = datetime.datetime.combine(day, datetime.time(a, b))
    end = datetime.datetime.combine(day, datetime.time(c % 24, d))
    return start, end if end > start else end + datetime.timedelta(days=1)


def subject_in(args, use):
    given = args.subject or ""
    if given:
        found = endowment.subjects(plan_of(args)).get(given)
        if not found or found["kind"] != use:
            raise ValueError(f"no {use} subject {given!r}")
    return given


def saved(fact, text):
    return f"Saved #{fact.id}: {text} Take it back with undo {fact.id}."


def add_time(args):
    start, end = times(args)
    fact = told.spent(args.paths.db, moment(args), start, end, args.use, " ".join(args.name), subject_in(args, args.use), args.event or "")
    gap = length((end - start).total_seconds() / 60)
    near = [r for r in ledger_of(args).money(moment(args)) if not r.event and r.id.startswith("bank:")
            and start - datetime.timedelta(minutes=30) <= r.at <= end + datetime.timedelta(minutes=60)]
    text = f"{start:%a %d %b} {start:%H:%M} to {end:%H:%M}, {gap} of {args.use}, {fact.name}" + (f" [{fact.event}]." if fact.event else ".")
    return saved(fact, text) + "".join(f"\nPaid around then: {money(r.amount)} at {r.at:%H:%M}, payment {r.id.removeprefix('bank:')}, "
                                       f"now {r.name}{' (a guess)' if r.guess else ''}." for r in near)


def count_as(args):
    start, end = times(args) if args.when else (None, None)
    fact = told.count(args.paths.db, moment(args), args.app, args.use, subject_in(args, args.use), start, end)
    when = f" on {start:%a %d %b} {start:%H:%M} to {end:%H:%M}" if start else ", past and future"
    return saved(fact, f"{fact.of} counts as {args.use}{' for ' + label(fact.subject) if fact.subject else ''}{when}.")


def name_payment(args):
    found = next((t for t in ledger_of(args).bank if str(t.id) == args.payment.removeprefix("bank:")), None)
    if not found or not found.spent:
        raise ValueError(f"no payment {args.payment}; day and bank list them")
    fact = told.name(args.paths.db, moment(args), found.id, args.line, " ".join(args.name), args.event or "")
    where = "is not spending" if args.line == MOVED else f"is {label(args.line)}"
    return saved(fact, f"{money(found.spent)} on {datetime.datetime.fromisoformat(found.at):%-d %b %H:%M} {where}, {fact.name or found.text}" + (f" [{fact.event}]." if fact.event else "."))


def show_payments(args):
    month = payments.month_of(args.month) if args.month else None
    return payments.report(ledger_of(args).money(moment(args)), month, args.line or (), " ".join(args.words), args.last)


def payment_in(args, id):
    return next((r for r in ledger_of(args).money(moment(args), dropped=True) if r.id == id), None)


def fix_payment(args):
    id = f"bank:{args.payment}" if args.payment.isdigit() else args.payment
    was = payment_in(args, id)
    if not was:
        raise ValueError(f"no payment {args.payment}; keeper payments lists them")
    if id.startswith("bank:") and (args.on or args.at):
        raise ValueError("the bank says when it was paid; --event puts it with its outing")
    clock = datetime.time.fromisoformat(args.at.zfill(5)) if args.at else was.at.time()
    at = datetime.datetime.combine(on_day(args) if args.on else was.day, clock) if args.on or args.at else None
    fact = told.fix(args.paths.db, moment(args), id, MOVED if args.drop else args.line, args.name or "", amount(args.amount) if args.amount else 0, at, args.event or "")
    now = payment_in(args, id)
    budget = "not spending" if now.use == MOVED else label(now.use) if now.use else "in no budget yet"
    before = f", {money(was.amount)} before" if now.amount != was.amount else ""
    return saved(fact, f"{money(now.amount)} on {now.at:%-d %b %H:%M} is {budget}, {now.name}{before}" + (f" [{now.event}]." if now.event else "."))


def spend_cash(args):
    at = args.at or "12:00"
    hour, minute = map(int, at.split(":"))
    when = datetime.datetime.combine(on_day(args), datetime.time(hour, minute))
    if not args.at and when > moment(args):
        when = moment(args).replace(second=0, microsecond=0)
    fact = told.cash(args.paths.db, moment(args), when, amount(args.price), args.line, " ".join(args.name), args.event or "")
    return saved(fact, f"{money(fact.amount)} in cash, {label(args.line)}, {fact.name}, {when:%a %d %b %H:%M}" + (f" [{fact.event}]." if fact.event else "."))


def set_balance(args):
    fact = told.balance(args.paths.db, moment(args), args.account, amount(args.price), on_day(args))
    return saved(fact, f"{fact.name} holds {money(fact.amount)}.")


def undo(args):
    gone = told.undo(args.paths.db, moment(args), args.id)
    what = gone.name or gone.of or gone.what
    return f"Took back #{gone.id}, {what}." if gone.what != told.UNDO else f"Put back #{gone.of}."


def show_told(args):
    facts = told.load(args.paths.db)[-20:]
    if not facts:
        return "Nothing told yet."
    rows = [(f.id, f.said, f.what, (f.at or "")[:16], f.use or "", money(f.amount) if f.amount else "", f.name or f.of, f.event) for f in facts]
    return table(("#", "Told", "What", "When", "As", "Paid", "Name", "Outing"), rows, left=(1, 2, 3, 4, 6, 7))


def set_number(args):
    value = args.value.strip()
    was = change.read(plan_of(args), args.name)
    new = float(value) if re.fullmatch(r"\d+\.\d+", value) else amount(value)
    change.put(args.plan, args.name, new)
    show = lambda v: money(v) if isinstance(v, int) and v >= 10_000 else f"{v:g}" if isinstance(v, (int, float)) else str(v)
    return f"{args.name}: {show(was)} is now {show(new)}. Every answer uses it from now on."


def show_tonight(args):
    return show_decision(args, "Nothing to decide tonight yet: it comes up half an hour before it is time to stop.")


def show_decision(args, none):
    at = datetime.datetime.fromisoformat(args.at) if getattr(args, "at", None) else moment(args)
    d = inbox.view(plan_of(args), ledger_of(args), real.load(args.paths.db), at, keep=not getattr(args, "at", None))
    if not d:
        return none
    head = f"#{d['id']} " if d["id"] else ""
    said = {"accept": "\nYou took it.", "refuse": "\nYou refused it."}.get(d["said"], f"\nAnswer with: decided {d['id']} accept, or refuse." if d["id"] else "")
    return f"{head}{d['title']}.\n{d['why']}{said}"


def decided(args):
    said = inbox.answer(ledger_of(args), args.id, None if args.answer == "undo" else args.answer, moment(args))
    return f"#{said['id']}: {said['said'] or 'not answered'}."


def show_decisions(args):
    return inbox.report(plan_of(args), ledger_of(args), real.load(args.paths.db), moment(args))


def show_capital(args):
    plan, ledger, now = plan_of(args), ledger_of(args), moment(args)
    first = min(now.date().replace(day=1), now.date() - datetime.timedelta(days=6))
    rows = ledger.hours(first, now).rows()
    log, applied = real.load(args.paths.db), capital.sent(plan["decision"]["capital"]["applied"])
    choice = capital.weigh(plan, log, rows, applied, now)
    pick = picks.show(args.paths.db, choice.kind, choice.on, choice.title, choice.why, choice.data, now)
    return capital.report(plan, log, rows, applied, now) + f"\nAnswer with: decided {pick.id} accept, or refuse."


def show_plan(args):
    return planner.report(plan_of(args))


def show_real(args):
    return real.report(plan_of(args), real.load(args.paths.db))


def checkin(args):
    plan = plan_of(args)
    entry = {"month": args.month, "savings": amount(args.savings), "wallet": amount(args.wallet)}
    if args.month >= plan["start"]:
        entry["income"] = amount(args.income) if args.income else planner.paid_in(plan, args.month)
    if args.note:
        entry["note"] = args.note
    real.record(args.paths.db, entry)
    return real.report(plan, real.load(args.paths.db))


def book_of(args):
    return prices.load(args.paths.db)


def quoted(args, text):
    return prices.quote(book_of(args), text, today(args))


def ask(args):
    quote = quoted(args, args.price)
    kept = ledger_of(args).counted
    answer = pricing.ask(plan_of(args), kept, args.paths.db, quote.amount, args.line,
                        " ".join(args.what), moment(args), args.need, args.portions)
    return pricing.answer_report(plan_of(args), answer) + after(quote.recheck)


def show_portions(args):
    return meals.sizes_report(plan_of(args)["meals"], amount(args.price), moment(args), args.voucher)


def show_meals(args):
    plan = plan_of(args)
    return meals.log_report(plan["meals"], orders.orders(plan["logs"]["food"]))


def overrule(args):
    with store.changing(args.paths.db) as db:
        answer = diaries.overrule(db, args.id)
        if answer.wish:
            wishes.close(db, answer.wish, "bought", today(args))
    return pricing.overrule_report(answer)


def wish_list(args):
    book = book_of(args)
    return wishes.report(plan_of(args), wishes.load(args.paths.db, book), ledger_of(args).counted, ledger_of(args).diary,
                         moment(args), book)


def wish_answers(args):
    read = {"worth": amount, "saves": amount, "lasts": float, "hours": float, "why": str}
    given = {key: getattr(args, key) for key in read}
    answers = {key: read[key](value) for key, value in given.items() if value is not None}
    if args.price is not None:
        quote = quoted(args, args.price)
        answers.update(price=quote.amount, book=quote.name)
    return answers


def wished(args, wish, how):
    return f"Wish {wish.id} {how}: {wish.name}, {money(wish.price)}.\n\n{wish_list(args)}"


def add_wish(args):
    since = datetime.date.fromisoformat(args.since) if args.since else today(args)
    return wished(args, wishes.add(args.paths.db, args.name, since=since, **wish_answers(args)), "is on the list")


def change_wish(args):
    return wished(args, wishes.change(args.paths.db, args.id, **wish_answers(args)), "is changed")


def drop_wish(args):
    return wished(args, wishes.close(args.paths.db, args.id, "dropped", today(args)), "is off the list")


def buy_wish(args):
    book = book_of(args)
    given = quoted(args, args.price) if args.price else None
    linked = given.name if given else wishes.open_one(wishes.load(args.paths.db, book), args.id).book
    kept = ledger_of(args).counted
    answer = wishes.buy(plan_of(args), args.paths.db, kept, args.id, moment(args),
                        given.amount if given else None, given.name if given else None)
    return pricing.answer_report(plan_of(args), answer) + after(prices.recheck(book, linked, today(args)) if linked else "")


def show_prices(args):
    return prices.report(book_of(args), today(args))


def checked_on(args):
    return datetime.date.fromisoformat(args.on) if args.on else today(args)


def set_price(args):
    price = prices.put(args.paths.db, args.name, checked_on(args), args.base, args.currency, args.parts, args.source, args.fresh)
    book = book_of(args)
    return f"{label(price.name)}: {money(prices.cost(book, price.name))}, {prices.made_of(book, price)}"


def set_part(args):
    changed = prices.put_part(args.paths.db, args.name, checked_on(args), args.value, args.source, args.fresh)
    part = book_of(args).parts[prices.key(args.name)]
    return f"{label(part.name)}: {prices.part_text(part)}" + after(prices.repriced_report(changed))


def drop_price(args):
    prices.drop(args.paths.db, args.name)
    return f"Dropped {label(prices.key(args.name))} from the price book."


def price_fields(parser):
    parser.add_argument("--source", help="where it came from: a page's address, or who said it and where")
    parser.add_argument("--on", help="the day it was looked up, such as 2026-12-18; today by default")
    parser.add_argument("--fresh", type=int, help=f"days before it should be looked up again, {prices.FRESH} by default")


def wish_fields(parser):
    parser.add_argument("--lasts", help="years it will be used, 3 when left out")
    parser.add_argument("--worth", help="what you would pay a month to have it, such as 200k")
    parser.add_argument("--hours", help="hours it saves a month")
    parser.add_argument("--saves", help="money it saves a month, below 0 when it costs more to run")
    parser.add_argument("--why", help="what it is for")


def show_diary(args):
    return pricing.diary_report(ledger_of(args).diary)


def show_agenda(args):
    on = on_day(args)
    found = outings.Desk().day(on)
    day = outings.plan_day(plan_of(args), found, outings.load(args.paths.db), on)
    return outings.report(day, outings.differ(day, found))


def block_agenda(args):
    on = on_day(args)
    changes = outings.block(plan_of(args), outings.Desk(), on, outings.load(args.paths.db))
    head = "\n".join(["Blocked in the calendar:"] + [outings.change_line(c, on) for c in changes]) if changes \
        else "The calendar already has it."
    return head + "\n\n" + show_agenda(args)


def long_agenda(args):
    return outings.long(plan_of(args), outings.Desk(), args.paths.db, args.event, args.amount,
                         on_day(args), moment(args))


def done_agenda(args):
    return outings.done(plan_of(args), outings.Desk(), args.paths.db, args.event, args.end, on_day(args),
                         moment(args))


def show_life(args):
    return timeline.report(plan_of(args))


def show_tokens(args):
    return tokens.report(plan_of(args), moment(args))


def show_headline(args):
    plan = plan_of(args)
    log = real.load(args.paths.db)
    if log:
        return planner.headline(plan, log[-1]["savings"], f"check-in {log[-1]['month']}")
    return planner.headline(plan, plan.get("savings", 0), "the plan's start")


def say_event(parser):
    parser.add_argument("--event", help="the outing it belongs to, the same words for its hours and its money")


def say_on(parser, **given):
    parser.add_argument("--on", help=DAY_HELP, **given)


def add_reading(commands):
    day = commands.add_parser("day", help="one day: hours by use, what was in front, what was told and paid, with each payment's number")
    day.add_argument("on", nargs="?", help=DAY_HELP)
    day.set_defaults(run=show_day)
    week = commands.add_parser("week", help="the week's 168 hours against their budget, and each outing in hours and money")
    say_on(week)
    week.set_defaults(run=show_week)
    month = commands.add_parser("month", help="the month's money by line against its budget, its hours, and each outing")
    month.add_argument("month", nargs="?", help="such as 2026-12; this month by default")
    month.set_defaults(run=show_month)
    out = commands.add_parser("out", help="what going out cost this month, in hours and money")
    out.add_argument("month", nargs="?", help="such as 2026-12; this month by default")
    out.set_defaults(run=show_out)
    commands.add_parser("left", help="what is left of this week: its hours and its money").set_defaults(run=show_left)
    commands.add_parser("bank", help="this week's allowance, what is left of it and each payment").set_defaults(run=show_bank)
    listed = commands.add_parser("payments", help="payments of every month with the number fix takes, found by a word, a price, a budget or a month")
    listed.add_argument("words", nargs="*", help="such as noodles or 45k; accents don't matter")
    listed.add_argument("--month", help="such as 2026-12")
    listed.add_argument("--line", nargs="+", choices=(*LINES, payments.UNNAMED), help="only these budgets")
    listed.add_argument("--last", type=int, default=30, help="how many, the newest; 30 by default")
    listed.set_defaults(run=show_payments)
    commands.add_parser("told", help="what the user told, with the number that takes each back").set_defaults(run=show_told)


def add_recording(commands):
    new = commands.add_parser("add", help="hours the laptop and the phone did not see, such as an outing or a class")
    new.add_argument("when", help="from and to, such as 14:00-16:45")
    new.add_argument("use", choices=USES)
    new.add_argument("name", nargs="+", help="what it was, such as a film and dinner")
    new.add_argument("--subject", help="for investment: general, tools or job_search")
    say_on(new)
    say_event(new)
    new.set_defaults(run=add_time)
    recount = commands.add_parser("count", help="count an app or a site as another use, always or for the hours given")
    recount.add_argument("app", help="its name as day prints it, such as YouTube")
    recount.add_argument("use", choices=USES)
    recount.add_argument("--subject", help="for investment: general, tools or job_search")
    recount.add_argument("--when", help="only these hours, such as 14:00-16:45")
    say_on(recount)
    recount.set_defaults(run=count_as)
    named = commands.add_parser("name", help="say what a bank payment was")
    named.add_argument("payment", help="its number, as day prints it")
    named.add_argument("line", choices=(*LINES, MOVED), help=f"{MOVED} is money moved between the user's own accounts or into cash, not spending")
    named.add_argument("name", nargs="*", help="who or what was paid")
    say_event(named)
    named.set_defaults(run=name_payment)
    fix = commands.add_parser("fix", help="change what is wrong about any payment: its name, budget, amount, time or outing, or that it is no spending")
    fix.add_argument("payment", help="its number, as day and payments print it; quote one with a space")
    fix.add_argument("--name", help="who or what was paid")
    fix.add_argument("--line", choices=LINES, help="its budget")
    fix.add_argument("--amount", help="what it really cost the user, such as 90k when a friend paid half back")
    fix.add_argument("--at", help="when, such as 20:30; not for a bank payment")
    fix.add_argument("--drop", action="store_true", help="it is no spending: written twice, or money moved between the user's own accounts")
    say_on(fix)
    say_event(fix)
    fix.set_defaults(run=fix_payment)
    cash = commands.add_parser("cash", help="spending no bank saw")
    cash.add_argument("price", help="such as 120k")
    cash.add_argument("line", choices=LINES)
    cash.add_argument("name", nargs="+")
    cash.add_argument("--at", help="when, such as 20:30")
    say_on(cash)
    say_event(cash)
    cash.set_defaults(run=spend_cash)
    held = commands.add_parser("balance", help="what an account the bank feed cannot see holds, such as a savings account")
    held.add_argument("account")
    held.add_argument("price", help="such as 2.5m")
    say_on(held)
    held.set_defaults(run=set_balance)
    back = commands.add_parser("undo", help="take back the last thing told, or the one with this number; undoing an undo puts it back")
    back.add_argument("id", type=int, nargs="?")
    back.set_defaults(run=undo)
    number = commands.add_parser("set", help="change a number of the budget in plan.toml")
    number.add_argument("name", help="its place, such as spend.room, allowance.week or time.subject.general.hours")
    number.add_argument("value", help="such as 6m or 10")
    number.set_defaults(run=set_number)
    record = commands.add_parser("checkin", help="record the balances the day before payday")
    record.add_argument("month", help="the month whose pay this closes, such as 2027-01; the month before the plan starts is the baseline")
    record.add_argument("--savings", required=True, help="savings balance, such as 3m, 3.2M, 900k or 3.200.000")
    record.add_argument("--wallet", required=True, help="spending account balance")
    record.add_argument("--income", help="what came in that month, when it was not the plan's salary")
    record.add_argument("--note")
    record.set_defaults(run=checkin)


def add_deciding(commands):
    tonight = commands.add_parser("tonight", help="A, the marginal hour: when to stop tonight")
    tonight.add_argument("--at", help="as it would be then, such as 2026-12-22T22:30; keeps nothing")
    tonight.set_defaults(run=show_tonight)
    share = commands.add_parser("allocate", help="B, Sunday's allocation: the one move of hours for next week")
    share.add_argument("--at", help="as it would be then, such as 2026-12-27T20:00; keeps nothing")
    share.set_defaults(run=lambda args: show_decision(args, "The allocation comes up on Sunday at 20:00, or has nothing to move."))
    asked = commands.add_parser("ask", help="C, the price: yes, wait or no before buying, in hours of work")
    asked.add_argument("price", help="what will be paid, such as 90k or 1.2m, or a name in the price book")
    asked.add_argument("line", help="food, going_out, shopping or health")
    asked.add_argument("what", nargs="+", help="what it is, such as noodles x2")
    asked.add_argument("--need", action="store_true", help="it can't wait, such as a broken phone")
    asked.add_argument("--portions", type=int, default=0, help="how many meals the food is; none for groceries")
    asked.set_defaults(run=ask)
    over = commands.add_parser("overrule", help="buy it anyway; the weeks after pay for it")
    over.add_argument("id", type=int, help="the answer's number")
    over.set_defaults(run=overrule)
    gone = commands.add_parser("unask", help="take an answer out of the diary, such as for something never bought")
    gone.add_argument("id", type=int, help="the answer's number")
    gone.set_defaults(run=unask)
    commands.add_parser("diary", help="the last answers about buying").set_defaults(run=show_diary)
    commands.add_parser("capital", help="D, the month's capital: runway, general skills, job search and the one focus for next month")\
        .set_defaults(run=show_capital)
    said = commands.add_parser("decided", help="write down the user's answer to a decision")
    said.add_argument("id", type=int)
    said.add_argument("answer", choices=(picks.ACCEPT, picks.REFUSE, "undo"))
    said.set_defaults(run=decided)
    commands.add_parser("decisions", help="each decision, what was answered and what was really done").set_defaults(run=show_decisions)


def add_wishes(commands):
    wished = commands.add_parser("wish", help="things the user may want, the best value for money first")
    wished.set_defaults(run=wish_list)
    acts = wished.add_subparsers(title="commands")
    new = acts.add_parser("add", help="put a thing on the list")
    new.add_argument("name")
    new.add_argument("price", help="such as 1.2m or 450k, or a name in the price book, which it then follows")
    new.add_argument("--since", help="the day it was first wanted; today by default")
    wish_fields(new)
    new.set_defaults(run=add_wish)
    edit = acts.add_parser("set", help="change a wish, such as --worth once you know it")
    edit.add_argument("id", type=int)
    edit.add_argument("--price", help="an amount, or a name in the price book, which it then follows")
    wish_fields(edit)
    edit.set_defaults(run=change_wish)
    take = acts.add_parser("buy", help="ask to buy it: yes, wait or no, written to the diary")
    take.add_argument("id", type=int)
    take.add_argument("--price", help="what will be paid, when it is not the list's price; an amount or a name in the price book")
    take.set_defaults(run=buy_wish)
    gone = acts.add_parser("drop", help="take it off the list")
    gone.add_argument("id", type=int)
    gone.set_defaults(run=drop_wish)


def add_food(commands):
    commands.add_parser("meals", help="the last food orders with a rough kcal each").set_defaults(run=show_meals)
    size = commands.add_parser("portions", help="how many portions of a dish to order, by the price of one")
    size.add_argument("price", help="one portion's menu price, such as 60k")
    size.add_argument("--voucher", action="append", help="one on the checkout page: 20%%, 30k/100k or 20%%/0/50k (off, minimum, cap)")
    size.set_defaults(run=show_portions)


def add_agenda(commands):
    planned = commands.add_parser("agenda", help="a day's events, each with the way there and back and its guessed length")
    say_on(planned)
    planned.set_defaults(run=show_agenda)
    acts = planned.add_subparsers(title="commands")
    blocking = acts.add_parser("block", help="put the ways there and back, and each stay whose length is a guess, in the calendar; with the user's yes")
    say_on(blocking, default=argparse.SUPPRESS)
    blocking.set_defaults(run=block_agenda)
    running = acts.add_parser("long", help="an event is running long: move what comes after and say what it runs into")
    running.add_argument("event", help="a word of its title or place, such as dinner or coffee")
    running.add_argument("amount", nargs="?", help=f"till when, such as 11:30, or how much longer, such as 45m; {outings.MORE} minutes past now when left out")
    say_on(running, default=argparse.SUPPRESS)
    running.set_defaults(run=long_agenda)
    ended = acts.add_parser("done", help="an event ended: keep its real length, which corrects the next guess of its kind")
    ended.add_argument("event", help="a word of its title or place, such as dinner or coffee")
    ended.add_argument("end", help="when it ended, such as 10:40, or how long it took, such as 2h50")
    say_on(ended, default=argparse.SUPPRESS)
    ended.set_defaults(run=done_agenda)


def add_prices(commands):
    book = commands.add_parser("price", help="the price book: each price looked up, what it is made of and when to check it again")
    book.set_defaults(run=show_prices)
    acts = book.add_subparsers(title="commands")
    priced = acts.add_parser("set", help="keep a price looked up, or say it was checked again today")
    priced.add_argument("name", help="such as music_app")
    priced.add_argument("base", nargs="?", help="the price before the parts, such as 12 for $12 or 450k; left out, it is the same as before")
    priced.add_argument("--in", dest="currency", help="its currency when not đồng, such as usd; the book needs a part of that name, its rate")
    priced.add_argument("--with", dest="parts", nargs="*", help="the parts added on top, in order, such as vat card_fee")
    price_fields(priced)
    priced.set_defaults(run=set_price)
    shared = acts.add_parser("part", help="a part shared by prices: a rate, a tax or a fee; changing it reprices them all")
    shared.add_argument("name", help="such as vat, card_fee, or usd for the dollar's rate")
    shared.add_argument("value", nargs="?", help="a share, such as 10%%, or đồng, such as 25k or 25,400; left out, it is the same as before")
    price_fields(shared)
    shared.set_defaults(run=set_part)
    struck = acts.add_parser("drop", help="take a price or an unused part out of the book")
    struck.add_argument("name")
    struck.set_defaults(run=drop_price)


def add_years(commands):
    commands.add_parser("plan", help="the budget: the rough month, the year and the moves").set_defaults(run=show_plan)
    commands.add_parser("real", help="the check-ins against the plan").set_defaults(run=show_real)
    commands.add_parser("freedom", help="months of runway and the hours the user chooses").set_defaults(run=show_headline)
    commands.add_parser("life", help="the years ahead: savings, items bought, the year each life is free").set_defaults(run=show_life)
    commands.add_parser("tokens", help="the week's Claude use by subject against its budget, and what the seat buys").set_defaults(run=show_tokens)


def unask(args):
    diaries.forget(args.paths.db, args.id)
    return f"Took answer #{args.id} out of the diary."


def main(argv=None):
    parser = argparse.ArgumentParser(prog="keeper", description="The user's hours and money: what happened, the budget, and what to decide. "
                                                                "With no command, what is left of this week.")
    parser.add_argument("--plan", type=Path, default=planner.PLAN, help=argparse.SUPPRESS)
    parser.add_argument("--db", type=Path, default=store.STORE, help=argparse.SUPPRESS)
    parser.add_argument("--today", help="answer as of this date, such as 2027-01-15")
    parser.set_defaults(run=show_left)
    commands = parser.add_subparsers(title="commands", metavar="command")
    for part in (add_reading, add_recording, add_deciding, add_wishes, add_food, add_agenda, add_prices, add_years):
        part(commands)
    args = parser.parse_args(argv)
    args.paths = book.Paths(args.db)
    if store.missing(args.paths.db):
        return f"keeper: {store.missing(args.paths.db)}"
    try:
        print(args.run(args))
    except ValueError as error:
        return f"keeper: {error}"
