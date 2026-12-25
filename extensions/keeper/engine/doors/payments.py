import datetime
import unicodedata

from budget import allowance, spending
from fmt import label, money, table

UNNAMED = "unnamed"
DAY, WEEK, LINE, NONE = "day", "week", "line", "none"
NEWEST, LARGEST = "newest", "largest"
SHOWN = 60


def line_of(row):
    return row.use or UNNAMED


def picked(rows, lines, negate=False):
    return [r for r in rows if (line_of(r) in lines) != negate] if lines else rows


def plain(text):
    return "".join(c for c in unicodedata.normalize("NFD", text.casefold().replace("đ", "d")) if not unicodedata.combining(c))


def holds(text, asked):
    return all(word in text for word in asked)


def matching(rows, words):
    asked = plain(words).split()
    return [r for r in rows if holds(plain(f"{r.name} {r.what} {r.event} {label(line_of(r))} {r.amount // 1_000}k"), asked)] if asked else rows


def grouped(rows, group):
    if group == NONE:
        return [("", rows)] if rows else []
    key = line_of if group == LINE else lambda r: (r.day if group == DAY else allowance.monday(r.day)).isoformat()
    out = {}
    for r in rows:
        out.setdefault(key(r), []).append(r)
    return sorted(out.items(), key=lambda g: -sum(r.amount for r in g[1])) if group == LINE else list(out.items())


def said(row):
    return {"id": row.id, "at": f"{row.at:%Y-%m-%dT%H:%M}", "name": row.name, "what": row.what, "line": row.use, "amount": row.amount}


def view(rows, month=None, lines=(), negate=False, words="", group=DAY, order=NEWEST, show=SHOWN):
    if group not in (DAY, WEEK, LINE, NONE):
        raise ValueError(f"{group!r} is no way to group; use {DAY}, {WEEK}, {LINE} or {NONE}")
    if order not in (NEWEST, LARGEST):
        raise ValueError(f"{order!r} is no order; use {NEWEST} or {LARGEST}")
    found = matching(picked(spending.in_month(rows, month) if month else rows, lines, negate), words)[::-1]
    out, left = [], show
    for key, held in grouped(found, group):
        if left <= 0:
            break
        inside = sorted(held, key=lambda r: -r.amount) if order == LARGEST else held
        out.append({"key": key, "count": len(held), "total": sum(r.amount for r in held), "rows": [said(r) for r in inside[:left]]})
        left -= len(held)
    return {"count": len(found), "total": sum(r.amount for r in found), "more": len(found) > show, "groups": out, "months": months_in(rows)[::-1]}


def report(rows, month=None, lines=(), words="", last=SHOWN):
    found = matching(picked(spending.in_month(rows, month) if month else rows, lines), words)
    if not found:
        return "No payment fits."
    shown = found[-last:]
    before = f"The last {len(shown)} of {len(found)}, {money(sum(r.amount for r in found))} in all.\n" if len(found) > len(shown) else ""
    return before + table(("Payment", "When", "Paid", "Budget", "Name", "Outing"),
                          [(r.id, f"{r.at:%a %d %b %Y %H:%M}", money(r.amount), label(line_of(r)) + (", a guess" if r.guess and r.use else ""), " ".join(filter(None, (r.name, r.what))), r.event) for r in shown], left=(0, 1, 3, 4, 5))


def months_in(rows):
    return sorted({f"{r.day:%Y-%m}" for r in rows})


def places(rows, count):
    out = {}
    for r in rows:
        out.setdefault((r.name, r.use), []).append(r.amount)
    best = sorted(out.items(), key=lambda i: -sum(i[1]))[:count]
    return [{"name": name, "line": line, "times": len(paid), "total": sum(paid)} for (name, line), paid in best]


def month_of(text):
    datetime.date.fromisoformat(f"{text}-01")
    return text
