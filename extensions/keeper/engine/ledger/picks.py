from dataclasses import asdict, dataclass, field

from ledger import store

TONIGHT, ALLOCATION, CAPITAL = "tonight", "allocation", "capital"
ACCEPT, REFUSE = "accept", "refuse"
TRIAL = {TONIGHT: 14, ALLOCATION: 2, CAPITAL: 2}


@dataclass
class Pick:
    id: int
    kind: str
    on: str
    title: str
    why: str
    data: dict = field(default_factory=dict)
    said: str | None = None
    at: str | None = None
    shown: float | None = None


def load(path=store.STORE):
    with store.reading(path) as db:
        return store.rows(db, "pick", Pick)


def of(picks, kind, on):
    return next((p for p in reversed(picks) if p.kind == kind and p.on == str(on)), None)


def show(path, kind, on, title, why, data=None, now=None):
    found = of(load(path), kind, on)
    if found:
        return found
    pick = Pick(0, kind, str(on), title, why, data or {}, shown=now.timestamp() if now else None)
    with store.changing(path) as db:
        found = of(load(db), kind, on)
        if not found:
            pick.id = store.insert(db, "pick", {k: v for k, v in asdict(pick).items() if k != "id"}).lastrowid
    return found or pick


def answer(path, id, said, now):
    if said not in (ACCEPT, REFUSE, None):
        raise ValueError(f"answer {ACCEPT} or {REFUSE}")
    with store.changing(path) as db:
        found = next((p for p in load(db) if p.id == id), None)
        if not found:
            raise ValueError(f"no decision {id}")
        found.said, found.at = said, now.isoformat(sep=" ", timespec="minutes") if said else None
        db.execute("update pick set said = ?, at = ? where id = ?", (found.said, found.at, id))
        return found


def ignored(picks, kind):
    last = [p for p in picks if p.kind == kind][-TRIAL[kind]:]
    return len(last) == TRIAL[kind] and not any(p.said == ACCEPT for p in last)
