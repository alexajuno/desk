import datetime
from collections import Counter

from fmt import length
from ledger.days import LAPTOP, PHONE
from ledger.hours import MORNING, SLOT, midnight, told_day
from ledger.row import USES

SLOTS = 288
SEEN = 90
SMALL = 3
BRIEF = 60
SHOWN = 6
PAGES = {"desk": "Elsewhere in desk"}
MINE = {"labour": "desk, for work", "investment": "desk, my own"}


def runs_of(slots, base):
    runs = []
    for n in range(SLOTS):
        held = slots.get(base + n * SLOT)
        if not held or sum(held.values()) < SEEN:
            continue
        uses = Counter()
        for sort, seconds in held.items():
            uses[sort.use] += seconds
        use = uses.most_common(1)[0][0]
        if runs and runs[-1]["use"] == use and n - runs[-1]["to"] <= 2:
            runs[-1]["to"] = n + 1
            runs[-1]["held"].update(held)
        else:
            runs.append({"use": use, "from": n, "to": n + 1, "held": Counter(held)})
    return runs


def joined(runs):
    i = 1
    while i < len(runs) - 1:
        a, b, c = runs[i - 1:i + 2]
        if b["to"] - b["from"] < SMALL and a["use"] == c["use"] and b["from"] - a["to"] <= 1 and c["from"] - b["to"] <= 1:
            a["to"] = c["to"]
            a["held"].update(b["held"])
            a["held"].update(c["held"])
            del runs[i:i + 2]
            i = max(1, i - 1)
        else:
            i += 1
    return runs


def holding(held):
    names = Counter()
    for sort, seconds in held.items():
        names[(PAGES.get(sort.name, sort.name), sort.use)] += seconds
    return {"held": [{"name": name, "use": use, "minutes": round(s / 60)} for (name, use), s in names.most_common() if s >= BRIEF],
            "rest": round(sum(s for s in names.values() if s < BRIEF) / 60)}


def blocks(slots, base):
    return [{"kind": r["use"], "from": MORNING + r["from"] * 5, "to": MORNING + r["to"] * 5, **holding(r["held"])}
            for r in joined(runs_of(slots, base)) if r["to"] - r["from"] >= 2]


def told_blocks(hours, day, paid):
    out = []
    for f in hours.awake:
        if told_day(f) != day:
            continue
        since, until = int(f.start.timestamp()), int(f.end.timestamp())
        cost = paid.get(f.event) if f.event else None
        out.append({"id": f.id, "kind": f.use, "from": round((since - midnight(day)) / 60), "to": round((until - midnight(day)) / 60), "name": f.name,
                    **holding(hours.during(since, until)), **({"cost": cost} if cost else {})})
    return out


def day_view(hours, rows, day, paid):
    base = midnight(day, MORNING)
    total, apps = Counter(), Counter()
    for r in rows:
        if r.day != day:
            continue
        total[r.use] += r.amount
        if r.source in (LAPTOP, PHONE):
            apps[(MINE.get(r.use, r.name) if r.name == "desk" else r.name, r.use, r.source)] += r.amount
    minutes = lambda at: round((at - midnight(day)) / 60)
    return {
        "day": day.isoformat(),
        "laptop": blocks(hours.slots[LAPTOP], base), "phone": blocks(hours.slots[PHONE], base),
        "sleep": [{"from": minutes(n.start), "to": minutes(n.end)} for n in hours.nights if n.day in (day, day + datetime.timedelta(days=1))],
        "told": told_blocks(hours, day, paid),
        "total": {use: round(total[use] / 60) for use in USES},
        "apps": [{"name": name, "kind": use, "device": device, "minutes": round(s / 60)} for (name, use, device), s in apps.most_common() if s >= 60],
    }


def paid_by_event(money):
    out = Counter()
    for r in money:
        if r.event:
            out[r.event] += r.amount
    return out


def listed(block):
    more = len(block["held"]) - SHOWN
    return ", ".join([f"{h['name']} {length(h['minutes'])}" for h in block["held"][:SHOWN]] + ([f"{more} more"] if more > 0 else []))


def day_report(hours, rows, day, money, paid):
    v = day_view(hours, rows, day, paid)
    clock = lambda m: f"{m // 60 % 24}:{m % 60:02d}"
    lines = [f"{day:%a %d %b}: " + ", ".join(f"{use} {length(v['total'][use])}" for use in USES if v["total"][use])]
    if v["sleep"]:
        night = next((n for n in hours.nights if n.day == day), None)
        if night:
            lines.append(f"Slept {clock(v['sleep'][0]['from'] % 1440)} to {clock(v['sleep'][0]['to'])}" + (", at most: the phone was not read since" if night.guess else ""))
    for f in hours.awake:
        if told_day(f) == day:
            lines.append(f"  told #{f.id}  {f.start:%H:%M}-{f.end:%H:%M}  {f.use}  {f.name}" + (f"  [{f.event}]" if f.event else ""))
    for device in (LAPTOP, PHONE):
        lines.append(f"{device}:" + ("" if v[device] else " nothing"))
        lines += [f"  {clock(b['from'])}-{clock(b['to'])}  {b['kind']}  {listed(b)}" for b in v[device]]
    lines.append("apps: " + ", ".join(f"{a['name']} {length(a['minutes'])}" for a in v["apps"][:12]))
    paid = [r for r in money if r.day == day]
    if paid:
        lines.append("paid:")
        lines += [f"  {r.at:%H:%M}  {r.amount:,}đ  {r.use or 'unnamed'}  {r.name}{', ' + r.what if r.what else ''}  ({r.id}{', a guess' if r.guess else ''})" + (f"  [{r.event}]" if r.event else "")
                  for r in paid]
    return "\n".join(lines)
