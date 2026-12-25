import time
from dataclasses import dataclass, replace

from ledger import store

LEFT_ON = 3 * 3600
LAPTOP, PHONE = "laptop", "phone"


@dataclass(frozen=True)
class Span:
    device: str
    start: int
    seconds: int
    app: str
    title: str = ""

    @property
    def end(self):
        return self.start + self.seconds


class Store:
    def __init__(self, db):
        self.db = db

    def name(self, text):
        if not text:
            return None
        self.db.execute("insert or ignore into name (text) values (?)", (text,))
        return self.db.execute("select id from name where text = ?", (text,)).fetchone()[0]

    def put(self, spans):
        with store.changing(self.db):
            for s in spans:
                self.db.execute("insert or replace into span (device, start, seconds, app, title) values (?, ?, ?, ?, ?)",
                                (self.name(s.device), s.start, s.seconds, self.name(s.app), self.name(s.title)))

    def touched(self, device, moments):
        with store.changing(self.db):
            key = self.name(device)
            self.db.executemany("insert or ignore into touch (device, at) values (?, ?)", [(key, at) for at in moments])

    def touches(self, device, since, until):
        return [at for at, in self.db.execute(
            "select at from touch where device = (select id from name where text = ?) and at >= ? and at < ? order by at",
            (device, since, until))]

    def edge(self, which, device):
        return self.db.execute(f"select {which}(start) from span where device = (select id from name where text = ?)", (device,)).fetchone()[0]

    def first(self, device):
        return self.edge("min", device)

    def last(self, device):
        return self.edge("max", device)

    def between(self, since, until):
        rows = self.db.execute(
            "select d.text, s.start, s.seconds, a.text, coalesce(t.text, '') from span s join name d on d.id = s.device "
            "join name a on a.id = s.app left join name t on t.id = s.title "
            "where s.start < ? and s.start + s.seconds > ? order by s.start", (until, since))
        out = []
        for device, start, seconds, app, title in rows:
            first, last = max(start, since), min(start + seconds, until)
            out.append(Span(device, first, last - first, app, title))
        return out


def in_use(spans, touches, now, limit=LEFT_ON):
    gaps = [(a, b) for a, b in zip(touches, [*touches[1:], now]) if b - a > limit]
    out = []
    for s in spans:
        met = [(a, b) for a, b in gaps if a < s.end and b > s.start]
        if not met:
            if s.end > s.start:
                out.append(s)
            continue
        pieces = [(s.start, s.end)]
        for a, b in met:
            pieces = [p for first, last in pieces for p in ((first, min(last, a)), (max(first, b), last)) if p[1] > p[0]]
        out += [replace(s, start=first, seconds=last - first) for first, last in pieces]
    return out


def used(store, since, until, now=None):
    now = now or int(time.time())
    out = []
    for device in (LAPTOP, PHONE):
        spans = [s for s in store.between(since, until) if s.device == device]
        out += in_use(spans, store.touches(device, since - 86400, until + 86400), now)
    return sorted(out, key=lambda s: s.start)
