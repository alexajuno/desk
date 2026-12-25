import datetime
import json
import math
import os
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from ledger import agenda, store
from budget import plan as planner
from fmt import duration, label

DESK = os.environ.get("DESK_URL", "http://127.0.0.1:8790")
BY = "keeper agenda"
REMIND = [10, 0]
EARTH_KM = 6371.0
MORE = 30
SETTINGS = {"office": ["09:00", "18:00"], "road": 1.4, "walk_km": 1.0, "walk_kmh": 4.5, "ready_minutes": 5, "ride_kmh": 20, "ride": "by road",
            "rush_kmh": 8, "rush": [], "unknown_minutes": 30, "home_for": 30}
LINK = re.compile(r"^\s*https?://|meet\.google\.|zoom\.us|teams\.microsoft", re.I)
CUT = re.compile(r"\s[-–—|]\s|[:#(]")
FIELDS = ("start", "end", "location", "description")
KEPT = ("day", "event", "title", "key", "start", "until", "minutes", "guess", "done", "said")


@dataclass(frozen=True)
class Place:
    key: str | None
    name: str
    at: tuple | None = None


@dataclass
class Trip:
    minutes: int
    how: str
    km: float | None
    rush: bool = False


@dataclass
class Guess:
    key: str
    kind: str | None
    low: int
    high: int
    minutes: int
    learned: int


@dataclass
class Stop:
    id: str
    title: str
    location: str
    place: Place
    start: datetime.datetime
    end: datetime.datetime
    guess: Guess | None = None
    until: datetime.datetime | None = None
    told: str | None = None
    others: list = field(default_factory=list)


@dataclass
class Leg:
    origin: Place
    dest: Place
    leave: datetime.datetime
    arrive: datetime.datetime
    trip: Trip
    to: Stop | None = None
    late: int = 0


@dataclass
class Day:
    on: datetime.date
    stops: list
    legs: list
    fixed: list
    all_day: list


@dataclass
class Change:
    act: str
    title: str
    was: dict | None
    now: dict | None


def reason_of(answer):
    text = answer.decode(errors="replace")
    try:
        return json.loads(text)["detail"]
    except (ValueError, KeyError, TypeError):
        return text[:200]


class Desk:
    def __init__(self, url=DESK):
        self.url = url

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode()
        request = urllib.request.Request(self.url + path, data, {"Content-Type": "application/json"}, method=method)
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise ValueError(f"desk refused it: {reason_of(error.read())}") from None
        except OSError as error:
            raise ValueError(f"desk did not answer: {error}") from None

    def todos(self):
        return self.call("GET", "/api/issues?label=kind:todo")

    def file(self, title, why, due):
        return self.call("POST", "/api/issues", {"title": title, "body": f"{why}\n\nFiled by the keeper.", "due": due,
                                                 "labels": {"kind": "todo"}})

    def day(self, on):
        found, note = agenda.fetch(self.url, on, 1)
        if note:
            raise ValueError(note)
        return [e for e in found if e.get("allDay") or e["start"][:10] == on.isoformat()]

    def add_event(self, body):
        return self.call("POST", "/api/calendar/events", body)

    def move_event(self, id, body):
        return self.call("PATCH", f"/api/calendar/events/{urllib.parse.quote(id)}", body)

    def drop_event(self, id):
        self.call("DELETE", f"/api/calendar/events/{urllib.parse.quote(id)}")


def settings(plan):
    return {**SETTINGS, **plan.get("agenda", {})}


def plain(text):
    text = unicodedata.normalize("NFD", (text or "").lower().replace("đ", "d"))
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text).split())


def holds(text, word):
    word = plain(word)
    return bool(word) and f" {word} " in f" {plain(text)} "


def best_match(table, text):
    best = None
    for key, entry in table.items():
        for word in entry.get("words", []):
            if holds(text, word) and (best is None or len(plain(word)) > best[0]):
                best = (len(plain(word)), key)
    return best[1] if best else None


def place(plan, key):
    found = settings(plan).get("place", {}).get(key)
    if found is None:
        return Place(key, label(key))
    return Place(key, found.get("name", label(key)), tuple(found["at"]) if "at" in found else None)


def place_of(plan, location):
    if not location or LINK.search(location):
        return None
    key = best_match(settings(plan).get("place", {}), location)
    return place(plan, key) if key else Place(None, location.split(",")[0].strip())


def same(a, b):
    return a.key == b.key if a.key or b.key else a.name == b.name


def clock(text):
    hour, minute = text.strip().split(":")
    return datetime.time(int(hour), int(minute))


def rush(plan, moment):
    return moment.weekday() < 5 and any(clock(a) <= moment.time() < clock(b) for a, b in settings(plan)["rush"])


def base(plan, moment):
    s = settings(plan)
    start, end = (clock(t) for t in s["office"])
    working = moment.weekday() < 5 and start <= moment.time() < end and "office" in s.get("place", {})
    return place(plan, "office" if working else "home")


def km_between(a, b):
    (lat1, lon1), (lat2, lon2) = a, b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * EARTH_KM * math.asin(math.sqrt(h))


def up5(minutes):
    return int(math.ceil(minutes / 5 - 1e-9) * 5)


def round5(minutes):
    return int(math.floor(minutes / 5 + 0.5) * 5)


def travel(plan, origin, dest, moment):
    s = settings(plan)
    if same(origin, dest):
        return Trip(0, "staying", 0.0)
    if origin.at is None or dest.at is None:
        return Trip(s["unknown_minutes"], "a guess", None)
    km = km_between(origin.at, dest.at) * s["road"]
    if km <= s["walk_km"]:
        return Trip(up5(km / s["walk_kmh"] * 60), "on foot", km)
    busy = rush(plan, moment)
    return Trip(up5(s["ready_minutes"] + km / (s["rush_kmh"] if busy else s["ride_kmh"]) * 60), s["ride"], km, busy)


def title_key(title):
    return " ".join(w for w in plain(CUT.split(title)[0]).split() if not w.isdigit()) or plain(title)


def guess_of(plan, title, location, own, past):
    kinds = settings(plan).get("kind", {})
    kind = best_match(kinds, title) or best_match(kinds, location or "")
    low, high = planner.span(kinds[kind]["minutes"]) if kind else (own, own)
    key = kind or title_key(title)
    learned = [o["minutes"] for o in past if o.get("done") and o.get("key") == key]
    return Guess(key, kind, low, high, round5(((low + high) / 2 + sum(learned)) / (1 + len(learned))), len(learned))


def minutes(span):
    return round(span.total_seconds() / 60)


def mins(count):
    return datetime.timedelta(minutes=count)


def ours(e):
    return bool(e.get("added")) and e.get("by") == BY


def told_of(past, id, on):
    found = [o for o in past if o.get("event") == id and o.get("day") == on.isoformat()]
    return found[-1] if found else None


def plan_day(plan, found, past, on):
    day = on.isoformat()
    timed = sorted((e for e in found if not e.get("allDay") and not ours(e) and e["start"][:10] == day),
                   key=lambda e: (e["start"], e["title"]))
    stops, fixed = [], []
    for e in timed:
        where = place_of(plan, e.get("location"))
        if where is None:
            fixed.append(e)
            continue
        start, end = agenda.moment(e["start"]), agenda.moment(e["end"])
        joined = next((s for s in stops if same(s.place, where) and start < s.end and s.start < end), None)
        if joined:
            joined.others.append(e["title"])
            joined.end = max(joined.end, end)
            continue
        stops.append(Stop(e["id"], e["title"], e.get("location") or "", where, start, end))
    for s in stops:
        s.guess = guess_of(plan, s.title, s.location, minutes(s.end - s.start), past)
        said = told_of(past, s.id, on)
        until = agenda.moment(said["until"]) if said else None
        if until and until > s.start:
            s.until, s.told = until, "done" if said.get("done") else "long"
        else:
            s.until = s.start + mins(s.guess.minutes)
    all_day = [e["title"] for e in found if e.get("allDay") and e["start"][:10] <= day <= e["end"][:10]]
    return Day(on, stops, legs_of(plan, stops), fixed, all_day)


def legs_of(plan, stops):
    s = settings(plan)
    legs = []
    for i, stop in enumerate(stops):
        if i == 0:
            origin = base(plan, stop.start)
            trip = travel(plan, origin, stop.place, stop.start)
            legs.append(Leg(origin, stop.place, stop.start - mins(trip.minutes), stop.start, trip, stop))
            continue
        prev = stops[i - 1]
        between = base(plan, prev.until)
        out = travel(plan, prev.place, between, prev.until)
        back = travel(plan, between, stop.place, stop.start)
        if (not same(prev.place, between) and not same(between, stop.place)
                and out.minutes + back.minutes + s["home_for"] <= minutes(stop.start - prev.until)):
            legs.append(Leg(prev.place, between, prev.until, prev.until + mins(out.minutes), out))
            legs.append(Leg(between, stop.place, stop.start - mins(back.minutes), stop.start, back, stop))
            continue
        trip = travel(plan, prev.place, stop.place, stop.start)
        leave = max(prev.until, stop.start - mins(trip.minutes))
        arrive = leave + mins(trip.minutes)
        legs.append(Leg(prev.place, stop.place, leave, arrive, trip, stop, max(0, minutes(arrive - stop.start))))
    if stops:
        last = stops[-1]
        home = base(plan, last.until)
        trip = travel(plan, last.place, home, last.until)
        legs.append(Leg(last.place, home, last.until, last.until + mins(trip.minutes), trip))
    return [leg for leg in legs if leg.trip.minutes]


def length(count):
    hours_, rest = divmod(int(count), 60)
    if not hours_:
        return f"{rest} min"
    return f"{hours_}h{rest:02d}" if rest else f"{hours_}h"


def lengths(low, high):
    return length(low) if low == high else f"{length(low)}–{length(high)}"


def plural(count, word):
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def kind_name(guess):
    return f"a {label(guess.kind)}" if guess.kind else f"“{guess.key}”"


def leg_text(leg):
    if leg.trip.km is None:
        unknown = leg.dest if leg.dest.at is None else leg.origin
        return f"about {leg.trip.minutes} min, a guess, since {unknown.name} is not in plan.toml's [agenda.place]"
    busy = " at rush hour" if leg.trip.rush else ""
    return f"{leg.trip.minutes} min {leg.trip.how}, {leg.trip.km:.1f} km{busy}"


def stay_text(stop):
    g = stop.guess
    if stop.told == "done":
        return f"took {length(minutes(stop.until - stop.start))}"
    if stop.told == "long":
        return f"running long, now till about {stop.until:%H:%M}"
    if g.learned:
        return f"{kind_name(g)}, about {length(g.minutes)} from {plural(g.learned, 'past one')}"
    if g.kind:
        return f"{kind_name(g)}, about {length(g.minutes)} ({lengths(g.low, g.high)})"
    return f"{length(g.minutes)}, as the calendar has it"


def wanted(day):
    out = []
    for leg in day.legs:
        why = f"{leg_text(leg)}." + (f" For {leg.to.title} at {leg.to.start:%H:%M}." if leg.to else "")
        out.append({"title": f"Leave for {leg.dest.name}", "start": agenda.stamp(leg.leave), "end": agenda.stamp(leg.arrive),
                    "location": leg.to.location or None if leg.to else None, "description": why, "remind": REMIND})
    for stop in day.stops:
        if stop.until != stop.end:
            out.append({"title": f"At {stop.place.name}", "start": agenda.stamp(stop.start), "end": agenda.stamp(stop.until),
                        "location": stop.location or None, "description": f"{stop.title}: {stay_text(stop)}.", "remind": []})
    return sorted(out, key=lambda b: (b["start"], b["title"]))


def differ(day, have):
    pool = {}
    for e in sorted((e for e in have if ours(e)), key=lambda e: e["start"]):
        pool.setdefault(e["title"], []).append(e)
    out = []
    for block in wanted(day):
        left = pool.get(block["title"])
        old = left.pop(0) if left else None
        if old is None:
            out.append(Change("add", block["title"], None, block))
        elif any((old.get(f) or None) != (block.get(f) or None) for f in FIELDS):
            out.append(Change("move", block["title"], dict(old), block))
    for rest in pool.values():
        out += [Change("drop", e["title"], dict(e), None) for e in rest]
    return out


def apply(desk, changes):
    for c in changes:
        if c.act == "add":
            desk.add_event({**c.now, "from": BY})
        elif c.act == "move":
            desk.move_event(c.was["id"], {f: c.now[f] for f in FIELDS})
        else:
            desk.drop_event(c.was["id"])
    return changes


def block(plan, desk, on, past=()):
    found = desk.day(on)
    return apply(desk, differ(plan_day(plan, found, list(past), on), found))


def load(path=store.STORE):
    with store.reading(path) as db:
        return [{k: store.read(bool if k == "done" else object, row[k]) for k in KEPT} for row in db.execute("select * from outing order by id")]


def record(path, row):
    with store.changing(path) as db:
        store.insert(db, "outing", row)


def outing(stop, until, done, now):
    return {"day": stop.start.date().isoformat(), "event": stop.id, "title": stop.title, "key": stop.guess.key,
            "start": agenda.stamp(stop.start), "until": agenda.stamp(until), "minutes": minutes(until - stop.start),
            "guess": stop.guess.minutes, "done": done, "said": agenda.stamp(now)}


def pick(day, words, now):
    found = [s for s in day.stops if any(holds(t, words) for t in (s.title, *s.others, s.place.name))]
    if not found:
        names = ", ".join(f"{s.title} at {s.start:%H:%M}" for s in day.stops) or "nothing with a place"
        raise ValueError(f"nothing on {day.on:%a %d %b} matches {words!r}; that day has {names}")
    going = [s for s in found if s.start <= now < s.until]
    return (going or found)[0]


def end_of(text, stop, more):
    text = text.strip()
    if re.fullmatch(r"\d{1,2}:\d{2}", text):
        return datetime.datetime.combine(stop.start.date(), clock(text))
    return (stop.until if more else stop.start) + mins(round(duration(text) * 60))


def stop_in(day, id):
    return next(s for s in day.stops if s.id == id)


def free_after(day, stop):
    leg = next((leg for leg in day.legs if leg.leave == stop.until and same(leg.origin, stop.place)), None)
    return leg.arrive if leg else stop.until


def when(moment, on):
    return f"{moment:%H:%M}" if moment.date() == on else f"{moment:%a %d %b %H:%M}"


def change_line(c, on):
    if c.act == "add":
        return f"  {c.title}: {when(agenda.moment(c.now['start']), on)}, added"
    if c.act == "drop":
        return f"  {c.title} at {when(agenda.moment(c.was['start']), on)}: removed"
    if c.was["start"] == c.now["start"]:
        return f"  {c.title}: till {when(agenda.moment(c.now['end']), on)}, was till {when(agenda.moment(c.was['end']), on)}"
    return f"  {c.title}: {when(agenda.moment(c.now['start']), on)}, was {when(agenda.moment(c.was['start']), on)}"


def touches(desk, after, stop, found, low, high):
    out = []
    for t in desk.todos():
        due = t.get("due")
        if not due or "T" not in due:
            continue
        if low <= agenda.moment(due) < high:
            out.append(f"  {t['title']}, due at {when(agenda.moment(due), after.on)}")
    for e in after.fixed:
        if low <= agenda.moment(e["start"]) < high:
            out.append(f"  {e['title']} at {agenda.moment(e['start']):%H:%M}, while you are still out")
    for leg in after.legs:
        if leg.late and leg.to and leg.to.start >= stop.start and leg.to.id != stop.id:
            out.append(f"  you reach {leg.to.title} at {leg.arrive:%H:%M}, {leg.late} min late")
    return out


def next_line(day, stop):
    later = [leg for leg in day.legs if leg.to and leg.to.start > stop.start]
    if not later:
        return f"Nothing after it on {day.on:%a %d %b}."
    leg = later[0]
    return f"Next: {leg.to.title} at {leg.to.start:%H:%M}; leave {leg.origin.name} at {leg.leave:%H:%M}."


def retell(desk, before, after, id, found):
    old, new = stop_in(before, id), stop_in(after, id)
    lines = []
    if any(ours(e) for e in found):
        changes = apply(desk, differ(after, found))
        if changes:
            lines += ["Moved in the calendar:"] + [change_line(c, after.on) for c in changes]
    else:
        lines.append("Not in the calendar, so nothing there moved.")
    if new.until > old.until:
        low, high = old.until, max(free_after(after, new), free_after(before, old))
        hit = touches(desk, after, new, found, low, high)
        if hit:
            lines += ["It runs into:"] + hit
    lines.append(next_line(after, new))
    return lines


def told(plan, desk, path, words, on, now, end, done):
    found = desk.day(on)
    before = plan_day(plan, found, load(path), on)
    stop = pick(before, words, now)
    until = end(stop)
    if until <= stop.start:
        raise ValueError(f"{stop.title} starts at {stop.start:%H:%M}, so it cannot end at {until:%H:%M}")
    record(path, outing(stop, until, done, now))
    after = plan_day(plan, found, load(path), on)
    return stop, until, retell(desk, before, after, stop.id, found)


def long(plan, desk, path, words, amount, on, now):
    def end(stop):
        return end_of(amount, stop, more=True) if amount else max(stop.until, now) + mins(MORE)
    stop, until, lines = told(plan, desk, path, words, on, now, end, False)
    shift = minutes(until - stop.until)
    head = f"{stop.title} now runs till about {until:%H:%M}, " + \
        (f"{length(shift)} past the plan." if shift >= 0 else f"{length(-shift)} before the plan.")
    return "\n".join([head, *lines])


def done(plan, desk, path, words, end, on, now):
    stop, until, lines = told(plan, desk, path, words, on, now, lambda s: end_of(end, s, more=False), True)
    guess = guess_of(plan, stop.title, stop.location, minutes(stop.end - stop.start), load(path))
    head = (f"{stop.title} took {length(minutes(until - stop.start))}; {kind_name(guess)} is now guessed at "
            f"{length(guess.minutes)}, from {plural(guess.learned, 'past one')}.")
    return "\n".join([head, *lines])


def calendar_line(day, changes):
    count = len(wanted(day))
    if not changes:
        return "In the calendar." if count else ""
    adds = sum(c.act == "add" for c in changes)
    if adds == len(changes) == count:
        return f"Not in the calendar yet: blocking adds {plural(count, 'block')}, each way with a reminder 10 minutes before it."
    return f"In the calendar, but {plural(len(changes), 'block')} out of date: blocking again sets them right."


def report(day, changes):
    head = f"{day.on:%a %d %b}" + (f", all day: {', '.join(day.all_day)}" if day.all_day else "")
    rows = []
    for leg in day.legs:
        late = f", {leg.late} min late" if leg.late else ""
        rows.append((leg.leave, f"Leave {leg.origin.name} for {leg.dest.name}: {leg_text(leg)}{late}"))
    for stop in day.stops:
        more = f" (and {plural(len(stop.others), 'more')} there)" if stop.others else ""
        rows.append((stop.start, f"{stop.title}{more}, till about {stop.until:%H:%M}: {stay_text(stop)}"))
    for e in day.fixed:
        rows.append((agenda.moment(e["start"]), f"{e['title']}, till {agenda.moment(e['end']):%H:%M}"))
    if not rows:
        return f"{head}: nothing with a time."
    lines = [head] + [f"  {moment:%H:%M}  {text}" for moment, text in sorted(rows, key=lambda r: r[0])]
    unknown = sorted({p.name for s in day.stops for p in [s.place] if p.at is None})
    if unknown:
        lines.append(f"Not in plan.toml's [agenda.place], so their way is a guess: {', '.join(unknown)}.")
    state = calendar_line(day, changes)
    if state:
        lines.append(state)
    return "\n".join(lines)
