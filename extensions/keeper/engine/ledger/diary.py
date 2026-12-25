import datetime
from dataclasses import asdict, dataclass

from ledger import store

UNASKED = "unasked"


@dataclass
class Answer:
    id: int
    at: str
    what: str
    price: int
    line: str
    say: str
    why: str
    source: str | None = None
    until: str | None = None
    move: int = 0
    need: bool = False
    overruled: bool = False
    portions: int = 0
    wish: int = 0

    @property
    def bought(self):
        return self.say in ("yes", UNASKED) or self.overruled

    @property
    def slack(self):
        return self.source == "slack" and not self.overruled


def load(path=store.STORE):
    with store.reading(path) as db:
        return store.rows(db, "answer", Answer, "where not gone order by id")


def stamp(moment):
    return moment.strftime("%Y-%m-%d %H:%M:%S")


def moment_of(text):
    return datetime.datetime.fromisoformat(text)


def record(path, now, **fields):
    answer = Answer(id=0, at=stamp(now), **fields)
    with store.changing(path) as db:
        answer.id = store.insert(db, "answer", {k: v for k, v in asdict(answer).items() if k != "id"}).lastrowid
    return answer


def one(db, id):
    found = next((a for a in load(db) if a.id == id), None)
    if not found:
        raise ValueError(f"no answer {id} in the diary")
    return found


def overrule(path, id):
    with store.changing(path) as db:
        found = one(db, id)
        if found.say == "yes":
            raise ValueError(f"answer {id} was already a yes")
        db.execute("update answer set overruled = 1 where id = ?", (id,))
        found.overruled = True
        return found


def forget(path, id):
    with store.changing(path) as db:
        one(db, id)
        db.execute("update answer set gone = 1 where id = ?", (id,))
