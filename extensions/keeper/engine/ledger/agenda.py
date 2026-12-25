import datetime
import json
import urllib.error
import urllib.request

from ledger import store

KEYS = ("id", "calendar", "title", "start", "end", "allDay", "busy", "location", "description", "link", "added", "by")
FLAGS = ("allDay", "busy", "added")


def fetch(url, start, days):
    path = f"/api/calendar/events?from={start.isoformat()}&days={days}"
    try:
        with urllib.request.urlopen(url + path, timeout=10) as response:
            return json.load(response)["events"], None
    except urllib.error.HTTPError as error:
        if error.code == 503:
            return [], "desk's calendar is not set up"
        if error.code == 404:
            return [], "this desk has no calendar yet"
        return [], f"desk's calendar refused it: {error.code}"
    except (OSError, ValueError, KeyError) as error:
        return [], f"desk did not answer: {error}"


def window_of(event):
    start, end = moment(event["start"]), moment(event["end"])
    if event.get("allDay"):
        end += datetime.timedelta(days=1)
    return start, end


def load(path=store.STORE):
    with store.reading(path) as db:
        return [{k: store.read(bool if k in FLAGS else object, row[k]) for k in KEYS} for row in db.execute("select * from event where not gone")]


def heard(path=store.STORE):
    with store.reading(path) as db:
        return db.execute("select exists (select 1 from event)").fetchone()[0] == 1


def events(start, days, path=store.STORE):
    held = load(path)
    if not held and not heard(path):
        return [], "no calendar has come from the hub yet"
    first = datetime.datetime.combine(start, datetime.time())
    last = first + datetime.timedelta(days=days)
    try:
        found = [e for e in held if window_of(e)[0] < last and window_of(e)[1] > first]
    except ValueError as error:
        return [], f"the calendar is not as expected: {error}"
    return sorted(found, key=lambda e: (e["start"], e["end"], e["id"])), None


def keep(event, path=store.STORE):
    with store.changing(path) as db:
        store.put(db, "event", "id", {**{k: event.get(k) for k in KEYS}, "gone": False})


def drop(id, path=store.STORE):
    with store.changing(path) as db:
        db.execute("update event set gone = 1 where id = ?", (id,))


def moment(text):
    return datetime.datetime.fromisoformat(text)


def stamp(moment):
    return moment.strftime("%Y-%m-%dT%H:%M")
