import datetime
from dataclasses import dataclass

TIME, MONEY = "time", "money"
USES = ("labour", "investment", "leisure", "sleep", "other")
LINES = ("food", "shopping", "going_out", "health")
MOVED = "moved"


@dataclass(frozen=True)
class Row:
    resource: str
    day: datetime.date
    at: datetime.datetime
    amount: int
    use: str | None
    name: str
    what: str = ""
    subject: str = ""
    source: str = ""
    id: str = ""
    event: str = ""
    guess: bool = False

    @property
    def minutes(self):
        return self.amount / 60 if self.resource == TIME else 0

    @property
    def paid(self):
        return self.amount if self.resource == MONEY else 0


def by(rows, key):
    out = {}
    for r in rows:
        out[key(r)] = out.get(key(r), 0) + r.amount
    return dict(sorted(out.items(), key=lambda i: -i[1]))
