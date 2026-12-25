from collections import Counter
from dataclasses import dataclass, field

from ledger.kinds import INVESTMENT, LABOUR

FOCUSED = (LABOUR, INVESTMENT)
LEAST = 25 * 60
SLIP = 2 * 60
GAP = 5 * 60
NEXT = 60
BACK = 2 * 3600


@dataclass
class Run:
    start: int
    end: int
    held: Counter = field(default_factory=Counter)

    @property
    def seconds(self):
        return self.end - self.start


@dataclass(frozen=True)
class Pause:
    start: int
    seconds: int
    name: str = ""
    use: str = ""


def runs_of(pieces, gap):
    out = []
    for p in sorted(pieces, key=lambda p: p.start):
        if not out or p.start - out[-1].end > gap:
            out.append(Run(p.start, p.end))
        out[-1].end = max(out[-1].end, p.end)
        out[-1].held[(p.sort.app, p.sort.use)] += p.end - p.start
    return out


def split(pieces):
    on, off = [], []
    for p in pieces:
        (on if p.sort.use in FOCUSED else off).append(p)
    return runs_of(on, GAP), [r for r in runs_of(off, NEXT) if r.seconds >= SLIP]


def stretches(on, off):
    out, i = [], 0
    for run in on:
        start = run.start
        while i < len(off) and off[i].end <= start:
            i += 1
        j = i
        while j < len(off) and off[j].start < run.end:
            out.append((start, off[j].start))
            start = max(start, off[j].end)
            j += 1
        out.append((start, run.end))
    return [(start, end) for start, end in out if end - start >= LEAST]


def pauses(found, off):
    pulled, rests = [], []
    for (_, end), (back, _) in zip(found, found[1:]):
        if back - end > BACK:
            continue
        held, last, seconds = Counter(), end, 0
        for r in off:
            if r.start < end or r.start >= back or r.start - last > GAP:
                continue
            held.update(r.held)
            seconds, last = seconds + r.seconds, r.end
        if held:
            name, use = held.most_common(1)[0][0]
            pulled.append(Pause(end, seconds, name, use))
        elif back - end >= GAP:
            rests.append(Pause(end, back - end))
    return pulled, rests


def by_hour(found):
    out = Counter()
    for start, end in found:
        while start < end:
            until = min(end, start - start % 3600 + 3600)
            out[start - start % 3600] += until - start
            start = until
    return out
