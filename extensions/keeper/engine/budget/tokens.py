import datetime
import json
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from budget import plan as planner
from budget import prices
from fmt import label, money, table, usd
from ledger import kinds
from paths import DATA

STORE = DATA / "tokens.db"
PROJECTS = Path.home() / ".claude/projects"
DESK = Path.home() / ".local/share/desk/.db/desk.sqlite"
METERS = Path.home() / ".local/state/seat/meters.json"
HOME = str(Path.home())
WEEKS_A_MONTH = 365.25 / 12 / 7
ASSISTANT = b'"type":"assistant"'
USAGE = b'"usage"'
SCHEMA = """
create table if not exists replies (
  id text primary key, ts real not null, session text not null, model text not null,
  short integer not null, fast integer not null,
  input integer not null, cache_read integer not null, cache_write integer not null, output integer not null);
create index if not exists replies_ts on replies (ts);
create table if not exists files (path text primary key, offset integer not null);
create table if not exists sessions (id text primary key, cwd text not null);
"""


def connect(path=STORE):
    db = sqlite3.connect(path, timeout=60)
    db.execute("pragma journal_mode=wal")
    db.executescript(SCHEMA)
    return db


def session_of(path):
    return path.parent.parent.name if path.parent.name == "subagents" else path.stem


def stamp(text):
    return datetime.datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()


def reply(raw):
    if ASSISTANT not in raw or USAGE not in raw:
        return None
    try:
        entry = json.loads(raw)
    except ValueError:
        return None
    message = entry.get("message") or {}
    usage = message.get("usage")
    if entry.get("type") != "assistant" or entry.get("isApiErrorMessage") or not usage or not message.get("id"):
        return None
    short = (usage.get("cache_creation") or {}).get("ephemeral_5m_input_tokens") or 0
    row = (message["id"], stamp(entry["timestamp"]), message.get("model") or "", int(short > 0),
           int(usage.get("speed") == "fast"), usage.get("input_tokens") or 0, usage.get("cache_read_input_tokens") or 0,
           usage.get("cache_creation_input_tokens") or 0, usage.get("output_tokens") or 0)
    return row, entry.get("cwd")


def read(db, path, start):
    session, offset, rows, cwd = session_of(path), start, [], None
    with open(path, "rb") as f:
        f.seek(start)
        for raw in f:
            if not raw.endswith(b"\n"):
                break
            offset += len(raw)
            found = reply(raw)
            if found:
                row, where = found
                rows.append((row[0], row[1], session, *row[2:]))
                cwd = cwd or where
    with db:
        db.executemany("insert into replies values (?,?,?,?,?,?,?,?,?,?) "
                       "on conflict(id) do update set output = max(output, excluded.output)", rows)
        if cwd:
            db.execute("insert or ignore into sessions values (?, ?)", (session, cwd))
        db.execute("insert into files values (?, ?) on conflict(path) do update set offset = excluded.offset",
                   (str(path), offset))


def sync(db, projects=PROJECTS):
    known = dict(db.execute("select path, offset from files"))
    for path in sorted(Path(projects).rglob("*.jsonl")):
        size = path.stat().st_size
        start = known.get(str(path), 0)
        if start != size:
            read(db, path, start if start < size else 0)


def rate(rates, model):
    if model in rates:
        return rates[model]
    for word, found in rates.items():
        if not word.startswith("claude-") and word in model:
            return found
    return max(rates.values(), key=lambda r: r[1])


def dollars(rates, model, short, fast, given, cache_read, cache_write, output):
    into, out, reread = rate(rates, model)
    cost = (given * into + cache_write * into * (1.25 if short else 2) + cache_read * reread + output * out) / 1e6
    return cost * (2 if fast else 1)


def spent(db, rates, since):
    rows = db.execute("select strftime('%Y-%m-%dT%H', ts, 'unixepoch', 'localtime'), session, model, short, fast, "
                      "sum(input), sum(cache_read), sum(cache_write), sum(output) "
                      "from replies where ts >= ? group by 1, 2, 3, 4, 5", (since,))
    out = defaultdict(float)
    for hour, session, *usage in rows:
        out[(hour, session)] += dollars(rates, *usage)
    return dict(out)


def expand(folder):
    return HOME if folder == "~" else folder.replace("~/", HOME + "/", 1)


def issue_folders(path=DESK):
    if not Path(path).exists():
        return {}
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
        try:
            rows = db.execute("select c.session, i.folder from chats c join issues i on i.slug = c.issue "
                              "where c.session != '' and i.folder is not null and i.folder != ''").fetchall()
        finally:
            db.close()
    except sqlite3.Error:
        return {}
    return {session: expand(folder) for session, folder in rows}


def places(db, desk):
    return {**dict(db.execute("select id, cwd from sessions")), **desk}


@dataclass
class Plan:
    name: str
    week: float
    price: int


def held(claude, book):
    out = []
    for name in claude.get("plans", []):
        entry = claude["plan"][name]
        out.append(Plan(name, entry["week"], prices.cost(book, entry["price"])))
    return out


def week_name(day):
    year, week, _ = day.isocalendar()
    return f"{year}-W{week:02d}"


def monday(day):
    return day - datetime.timedelta(days=day.weekday())


def seat_now(meters_path, account, now):
    try:
        meter = json.loads(Path(meters_path).read_text())[account]
    except (OSError, ValueError, KeyError):
        return None
    week = meter.get("week") or {}
    fetched = datetime.datetime.fromisoformat(meter["fetched_at"]).astimezone()
    if not week or now.astimezone() - fetched > datetime.timedelta(days=1):
        return None
    resets = datetime.datetime.fromisoformat(week["resets_at"].replace("Z", "+00:00")).astimezone()
    return {"percent": week["percent"], "resets": resets, "began": resets - datetime.timedelta(days=7)}


def week(plan, now, db=None, desk=None, book=None, meters=METERS, projects=PROJECTS):
    claude, time = plan["claude"], plan.get("time", {})
    own = db is None
    db = connect() if own else db
    try:
        sync(db, projects)
        today, back = now.date(), claude.get("need_weeks", 4)
        first = monday(today) - datetime.timedelta(weeks=back)
        since = datetime.datetime.combine(first, datetime.time()).timestamp()
        seat = seat_now(meters, claude.get("seat", "work"), now)
        if seat:
            since = min(since, seat["began"].timestamp())
        used = spent(db, claude["rate"], since)
        where = places(db, issue_folders() if desk is None else desk)
    finally:
        if own:
            db.close()
    folders = kinds.folders_of(time.get("subject", {}))
    weeks = defaultdict(lambda: defaultdict(float))
    for (hour, session), cost in used.items():
        place = where.get(session)
        name = kinds.subject(place, folders) if place else "other"
        weeks[week_name(datetime.date.fromisoformat(hour[:10]))][name] += cost
    this = week_name(today)
    full = [week_name(first + datetime.timedelta(weeks=k)) for k in range(back)]
    names = [n for n in time.get("subject", {}) if any(weeks[w].get(n) for w in (this, *full))]
    if any(weeks[w].get("other") for w in (this, *full)):
        names.append("other")
    subjects = [{"name": n, "thisWeek": weeks[this].get(n, 0), "lastWeek": weeks[full[-1]].get(n, 0),
                 "need": sum(weeks[w].get(n, 0) for w in full) / back} for n in names]
    totals = [sum(weeks[w].values()) for w in full]
    book = prices.load() if book is None else book
    plans = held(claude, book)
    seat_week = claude["seat_week"]
    share = seat_week / claude["seat_members"]
    budget = share + sum(p.week for p in plans)
    gone = (now - datetime.datetime.combine(monday(today), datetime.time())).total_seconds() / (7 * 86400)
    month = book.parts["usd"].amount * WEEKS_A_MONTH
    cost = plan["spend"][claude["cost"]]
    hour = planner.rate(plan)
    used_this, need = sum(weeks[this].values()), sum(totals) / back
    out = {
        "day": today.isoweekday(),
        "seatWeek": seat_week,
        "members": claude["seat_members"],
        "share": share,
        "plans": [{"name": p.name, "week": p.week, "price": p.price} for p in plans],
        "budget": budget,
        "subjects": subjects,
        "thisWeek": used_this,
        "lastWeek": totals[-1],
        "pace": used_this / gone if gone > 0 else 0,
        "weeks": [{"week": w, "spent": t} for w, t in zip(full, totals)],
        "need": need,
        "cost": cost,
        "costHours": cost / hour if hour else None,
        "shareMonth": share * month,
        "needMonth": need * month,
        "meter": None,
        "offer": offer(claude, book, totals, budget, month, hour),
    }
    if seat:
        began = seat["began"].strftime("%Y-%m-%dT%H")
        mine = sum(c for (hour, _), c in used.items() if hour >= began)
        out["meter"] = {"percent": seat["percent"], "resets": seat["resets"].isoformat(timespec="minutes"),
                        "mine": mine, "minePercent": mine / seat_week * 100}
    return out


def offer(claude, book, totals, budget, month, hour):
    name = claude.get("offer")
    if not name or name in claude.get("plans", []):
        return None
    entry = claude["plan"][name]
    price = prices.cost(book, entry["price"])
    over = [max(0.0, t - budget) for t in totals]
    weeks_over = sum(1 for o in over if o >= 1)
    gap = sum(over) / len(over)
    if weeks_over == 0:
        say = "no"
    elif weeks_over * 2 > len(over):
        say = "yes"
    else:
        say = "not yet"
    return {"name": name, "week": entry["week"], "price": price, "priceHours": price / hour if hour else None,
            "listMonth": entry["week"] * month, "say": say, "weeksOver": weeks_over, "weeks": len(over),
            "over": gap, "covers": min(gap, entry["week"])}


def hours_of(value):
    return f"{value:.0f} hours" if value >= 1.5 else "an hour"


def offer_lines(o):
    name, priced = label(o["name"]).capitalize(), f"{money(o['price'])} a month"
    if o["priceHours"]:
        priced += f", {hours_of(o['priceHours'])} of work"
    if o["say"] == "no":
        return (f"{name}: no. In none of the last {o['weeks']} weeks did you go past your budget, "
                f"so its {usd(o['week'])} a week would sit unused.")
    head = f"{name}: {o['say']}. You went past your budget in {o['weeksOver']} of the last {o['weeks']} weeks, " \
           f"by {usd(o['over'])} a week on average."
    tail = f" It adds about {usd(o['week'])} a week, {money(o['listMonth'])} a month, for {priced}, " \
           "and takes that use off the shared seat."
    if o["say"] == "not yet":
        tail += " Wait until going past it is the usual week."
    return head + tail


def report(plan, now, **given):
    if not plan.get("claude"):
        return "Claude: no [claude] in plan.toml yet."
    data = week(plan, now, **given)
    rows = [(label(s["name"]), usd(s["thisWeek"]), usd(s["lastWeek"]), usd(s["need"])) for s in data["subjects"]]
    rows.append(("total", usd(data["thisWeek"]), usd(data["lastWeek"]), usd(data["need"])))
    header = ("Claude, at API list price", "This week", "Last week", f"A week, last {len(data['weeks'])}")
    plans = "".join(f" and {label(p['name'])}'s {usd(p['week'])}" for p in data["plans"])
    lines = [
        table(header, rows),
        "What each reply would have cost on Anthropic's API, as Claude Code's /cost counts it, from the transcripts; "
        "each chat under its desk issue's subject, or its folder's when it has none.",
        "",
        f"Budget: {usd(data['budget'])} a week, your share of the seat's {usd(data['seatWeek'])}, "
        f"shared by {data['members']}{plans}. "
        f"This week, day {data['day']} of 7: {usd(data['thisWeek'])} used, on pace for {usd(data['pace'])}.",
        f"Need: about {usd(data['need'])} a week, the last {len(data['weeks'])} weeks' average"
        + (f", {usd(data['need'] - data['budget'])} over the budget." if data["need"] > data["budget"] else "."),
    ]
    if data["meter"]:
        m = data["meter"]
        resets = datetime.datetime.fromisoformat(m["resets"])
        lines.append(f"The seat now: {m['percent']}%, resets {resets:%a %H:%M}; your chats since its week began, "
                     f"{usd(m['mine'])}, about {m['minePercent']:.0f}% of it.")
    paid = f"{money(data['cost'])} a month"
    if data["costHours"]:
        paid += f", {hours_of(data['costHours'])} of work"
    lines += ["", f"The seat costs you {paid}. Your share is {money(data['shareMonth'])} a month at list price, "
              f"and your need {money(data['needMonth'])}."]
    if data["offer"]:
        lines.append(offer_lines(data["offer"]))
    return "\n".join(lines)
