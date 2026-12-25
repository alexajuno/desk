import bisect
import datetime
import functools
from collections import Counter, defaultdict
from dataclasses import dataclass, replace

from ledger import days, kinds, told
from ledger.days import LAPTOP, PHONE
from ledger.row import TIME, Row

SLOT = 300
MORNING = 6 * 60
NEAR = 3600
SURE = 20
ASLEEP = 3 * 3600
EVENING, NOON = 20 * 60, 36 * 60
BRIEF = 60


@dataclass(frozen=True)
class Piece:
    device: str
    start: int
    end: int
    sort: kinds.Sort


@dataclass(frozen=True)
class Night:
    day: datetime.date
    start: int
    end: int
    guess: bool = False


@functools.lru_cache(maxsize=4096)
def started(day):
    return int(datetime.datetime.combine(day, datetime.time()).timestamp())


def midnight(day, minutes=0):
    return started(day) + minutes * 60


def day_of(at):
    return (datetime.datetime.fromtimestamp(at) - datetime.timedelta(minutes=MORNING)).date()


def pieces(used, sorter, facts):
    recounts = [f for f in facts if f.what == told.COUNT]
    out = []
    for u in used:
        if u.device == PHONE and u.app in sorter.skip:
            continue
        sort = sorter.phone(u.app) if u.device == PHONE else sorter.window(u.app, u.title)
        out.append(Piece(u.device, u.start, u.end, kinds.recount(sort, recounts, u.start) if recounts else sort))
    return settle(out)


def settle(found):
    sure = [p for p in found if p.device == LAPTOP and p.sort.use not in (None, kinds.LEISURE) and p.end - p.start >= SURE]
    starts = [p.start for p in sure]
    settled, out = {}, []
    for p in found:
        if not p.sort.use:
            i = bisect.bisect(starts, p.start)
            near = [(s.sort.use, s.sort.subject) for s in sure[max(0, i - 6):i + 6] if abs(s.start - p.start) < NEAR]
            use, subject = Counter(near).most_common(1)[0][0] if near else (kinds.INVESTMENT, "")
            key = p.sort, use, subject
            sort = settled.get(key) or settled.setdefault(key, replace(p.sort, use=use, subject=subject))
            p = Piece(p.device, p.start, p.end, sort)
        out.append(p)
    return out


def without(found, spans):
    for first, last in spans:
        kept = []
        for p in found:
            if p.end <= first or p.start >= last:
                kept.append(p)
                continue
            kept += [replace(p, start=a, end=b) for a, b in ((p.start, first), (last, p.end)) if b > a]
        found = kept
    return found


def slots_of(found):
    out = {LAPTOP: defaultdict(Counter), PHONE: defaultdict(Counter)}
    for p in found:
        at = p.start
        while at < p.end:
            slot = at - at % SLOT
            held = min(p.end, slot + SLOT) - at
            out[p.device][slot][p.sort] += held
            at += held
    return out


def longer(slots, slot):
    return max((LAPTOP, PHONE), key=lambda d: sum(slots[d][slot].values()) if slot in slots[d] else 0)


def once(slots):
    return {slot: slots[longer(slots, slot)][slot] for slot in {*slots[LAPTOP], *slots[PHONE]}}


def nights_of(used, first, last, now, phone_until):
    out = []
    busy = [u for u in used if u.seconds >= BRIEF]
    for i in range(-1, (last - first).days + 1):
        day = first + datetime.timedelta(days=i)
        since, until = midnight(day, EVENING), min(midnight(day, NOON), now)
        best, end = (0, 0, 0), None
        for u in busy:
            if u.end <= since or u.start >= until:
                continue
            if end is not None and u.start - end > best[0]:
                best = (u.start - end, end, u.start)
            end = max(end or 0, u.end)
        if best[0] > ASLEEP:
            out.append(Night(day + datetime.timedelta(days=1), best[1], best[2], phone_until < best[2]))
    return out


def told_day(fact):
    return (fact.end - datetime.timedelta(minutes=1)).date() if fact.use == "sleep" else day_of(fact.start.timestamp())


class Hours:
    def __init__(self, store, sorter, facts, first, now):
        self.first, self.now = first, now
        self.last = day_of(now)
        self.told = [f for f in facts if f.what == told.SPENT and self.first <= told_day(f) <= self.last]
        used = days.used(store, midnight(first, MORNING - 24 * 60), now, now)
        self.since = {device: store.first(device) for device in (LAPTOP, PHONE)}
        self.phone_read = store.last(PHONE)
        self.phone_until = max((u.end for u in used if u.device == PHONE), default=0)
        awake = [f for f in self.told if f.use != "sleep"]
        rests = [f for f in self.told if f.use == "sleep"]
        self.nights = [n for n in nights_of(used, first, self.last, now, self.phone_until)
                       if not any(f.start.timestamp() < n.end and f.end.timestamp() > n.start for f in rests)]
        self.nights += [Night(told_day(f), int(f.start.timestamp()), int(f.end.timestamp())) for f in rests]
        self.nights.sort(key=lambda n: n.start)
        found = pieces([u for u in used if u.end > midnight(first, MORNING)], sorter, facts)
        spans = [(int(f.start.timestamp()), int(f.end.timestamp())) for f in awake]
        self.seen, self.pieces = found, without(found, spans)
        self.slots = slots_of(self.pieces)
        self.awake = awake

    @property
    def days(self):
        return [self.first + datetime.timedelta(days=i) for i in range((self.last - self.first).days + 1)]

    @property
    def counted(self):
        return once(self.slots)

    def during(self, start, end):
        met = [replace(p, start=max(p.start, start), end=min(p.end, end)) for p in self.seen if p.start < end and p.end > start]
        return sum(once(slots_of(met)).values(), Counter())

    def rows(self):
        out = [Row(TIME, n.day, datetime.datetime.fromtimestamp(n.start), n.end - n.start, "sleep", "Sleep", guess=n.guess)
               for n in self.nights if self.first <= n.day <= self.last]
        for f in self.awake:
            out.append(Row(TIME, told_day(f), f.start, int((f.end - f.start).total_seconds()), f.use, f.name,
                           subject=f.subject, source="told", id=f"told:{f.id}", event=f.event))
        start = midnight(self.first, MORNING)
        for slot in sorted({*self.slots[LAPTOP], *self.slots[PHONE]}):
            if slot < start:
                continue
            device = longer(self.slots, slot)
            for sort, seconds in self.slots[device][slot].items():
                out.append(Row(TIME, day_of(slot), datetime.datetime.fromtimestamp(slot), seconds, sort.use, sort.app,
                               what=sort.name, subject=sort.subject, source=device))
        return sorted(out, key=lambda r: r.at)
