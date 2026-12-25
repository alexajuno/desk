from dataclasses import asdict, dataclass

from ledger import store


@dataclass
class Transaction:
    id: int
    at: str
    spent: int
    received: int
    balance: int
    text: str


def feed(plan):
    return plan.get("bank", {}).get("feed", "the bank")


def savings(plan):
    return plan.get("bank", {}).get("savings", "savings")


def load(path=store.STORE):
    with store.reading(path) as db:
        return store.rows(db, "payment", Transaction, "order by at, id")


def append(path, transaction):
    with store.changing(path) as db:
        return store.insert(db, "payment", asdict(transaction), "on conflict (id) do nothing").rowcount > 0
