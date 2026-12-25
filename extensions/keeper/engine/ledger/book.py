from dataclasses import dataclass
from pathlib import Path

from ledger import agenda, bank, days, diary, hours, kinds, money, notifications, orders, picks, store, told


RULES, DESK = kinds.RULES, kinds.DESK


@dataclass
class Paths:
    db: Path = store.STORE
    kinds: Path = RULES
    desk: Path = DESK


class Ledger:
    def __init__(self, subjects, logs, deliveries=None, paths=None):
        self.subjects, self.logs, self.deliveries = subjects, logs, deliveries or {}
        self.paths = paths or Paths()

    @property
    def told(self):
        return told.load(self.paths.db)

    @property
    def bank(self):
        return bank.load(self.paths.db)

    @property
    def counted(self):
        return money.counted(self.bank, self.told)

    @property
    def diary(self):
        return diary.load(self.paths.db)

    @property
    def picks(self):
        return picks.load(self.paths.db)

    def hours(self, first, now):
        sorter = kinds.sorter(self.paths.kinds, self.subjects, self.paths.desk)
        with store.reading(self.paths.db) as db:
            return hours.Hours(days.Store(db), sorter, told.load(db), first, int(now.timestamp()))

    def money(self, now, dropped=False):
        logs = {line: orders.orders(path) for line, path in self.logs.items()}
        delivered = notifications.orders(self.deliveries, notifications.load(self.paths.db))
        app = next((rule["name"] for rule in self.deliveries.values()), money.DELIVERED)
        found = money.rows(logs, self.bank, self.diary, delivered, self.told, dropped, app)
        return [r for r in found if r.at <= now]

    def events(self, on, count=1):
        return agenda.events(on, count, self.paths.db)
