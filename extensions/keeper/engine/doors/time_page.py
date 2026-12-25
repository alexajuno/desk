import datetime
from collections import Counter

from fmt import length
from ledger.days import LAPTOP, PHONE
from ledger.hours import MORNING, SLOT, midnight, told_day
from ledger.row import USES

SLOTS = 288
SEEN = 90
SMALL = 3
PLAIN = ("desk", "Terminal", "Other sites")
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


def blocks(slots, base):
    out = []
    for r in joined(runs_of(slots, base)):
        if r["to"] - r["from"] < 2:
            continue
        names = Counter()
        for sort, seconds in r["held"].items():
            if sort.use == r["use"]:
                names[sort.name] += seconds
        top = [name for name, seconds in names.most_common() if seconds >= 60]
        said = [name for name in top if name not in PLAIN] or top or ["desk"]
        out.append({"kind": r["use"], "from": MORNING + r["from"] * 5, "to": MORNING + r["to"] * 5,
                    "name": said[0], "more": said[1] if len(said) > 1 else ""})
    return out


def told_blocks(facts, day, paid):
    out = []
    for f in facts:
        start = (f.start.timestamp() - midnight(day)) / 60
        end = (f.end.timestamp() - midnight(day)) / 60
        cost = paid.get(f.event) if f.event else None
        out.append({"id": f.id, "kind": f.use, "from": round(start), "to": round(end), "name": f.name, "more": "", **({"cost": cost} if cost else {})})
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
        "told": told_blocks([f for f in hours.awake if told_day(f) == day], day, paid),
        "total": {use: round(total[use] / 60) for use in USES},
        "apps": [{"name": name, "kind": use, "device": device, "minutes": round(s / 60)} for (name, use, device), s in apps.most_common() if s >= 60],
    }


def paid_by_event(money):
    out = Counter()
    for r in money:
        if r.event:
            out[r.event] += r.amount
    return out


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
        lines += [f"  {clock(b['from'])}-{clock(b['to'])}  {b['kind']}  {b['name']}" + (f", {b['more']}" if b["more"] else "") for b in v[device]]
    lines.append("apps: " + ", ".join(f"{a['name']} {length(a['minutes'])}" for a in v["apps"][:12]))
    paid = [r for r in money if r.day == day]
    if paid:
        lines.append("paid:")
        lines += [f"  {r.at:%H:%M}  {r.amount:,}đ  {r.use or 'unnamed'}  {r.name}{', ' + r.what if r.what else ''}  ({r.id}{', a guess' if r.guess else ''})" + (f"  [{r.event}]" if r.event else "")
                  for r in paid]
    return "\n".join(lines)
