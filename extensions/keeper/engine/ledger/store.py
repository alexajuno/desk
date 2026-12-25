import contextlib
import json
import os
import sqlite3
import sys
import threading
from dataclasses import fields
from pathlib import Path

from ledger import copies
from ledger.schema import MIGRATIONS
from paths import DATA

STORE = DATA / "keeper.db"
WAIT = 10


def connect(path):
    db = sqlite3.connect(path, timeout=WAIT, isolation_level=None)
    db.row_factory = sqlite3.Row
    try:
        db.execute("pragma foreign_keys = on")
        db.execute("pragma synchronous = full")
    except BaseException:
        db.close()
        raise
    return db


@contextlib.contextmanager
def transaction(db):
    db.execute("begin immediate")
    try:
        yield db
    except BaseException:
        db.execute("rollback")
        raise
    db.execute("commit")


def version(db):
    return db.execute("pragma user_version").fetchone()[0]


def upgrade(db, migrations=MIGRATIONS):
    if version(db) > len(migrations):
        raise ValueError(f"this database is at version {version(db)}, newer than this keeper, which knows {len(migrations)}")
    if version(db) == len(migrations):
        return
    with transaction(db):
        for number, steps in list(enumerate(migrations, 1))[version(db):]:
            for step in steps:
                db.execute(step)
            db.execute(f"pragma user_version = {number}")


def opened(path):
    db = connect(path)
    try:
        if db.execute("pragma journal_mode").fetchone()[0] == "delete":
            db.execute("pragma journal_mode = wal")
        upgrade(db)
    except BaseException:
        db.close()
        raise
    return db


def make(path):
    path = Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fresh = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}")
    os.close(os.open(fresh, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    try:
        with contextlib.closing(connect(fresh)) as db:
            db.execute("pragma journal_mode = wal")
            upgrade(db)
        os.link(fresh, path)
    finally:
        fresh.unlink()


def missing(path):
    return None if Path(path).exists() else f"no database at {path} yet; Keeper makes one when it is installed in desk"


@contextlib.contextmanager
def reading(at):
    if isinstance(at, sqlite3.Connection):
        yield at
        return
    with contextlib.closing(opened(at if Path(at).exists() else ":memory:")) as db:
        yield db


@contextlib.contextmanager
def changing(at):
    if isinstance(at, sqlite3.Connection):
        with contextlib.nullcontext() if at.in_transaction else transaction(at):
            yield at
        return
    if Path(at).exists():
        copied(at)
    else:
        with contextlib.suppress(FileExistsError):
            make(at)
    with contextlib.closing(opened(at)) as db, transaction(db):
        yield db


def copied(path):
    try:
        copies.daily(path)
    except (OSError, sqlite3.Error) as error:
        print(f"keeper: could not make today's copy of {path}: {error}", file=sys.stderr, flush=True)


def read(type, value):
    if value is None:
        return None
    if type in (dict, list):
        return json.loads(value)
    return bool(value) if type is bool else value


def written(value):
    return json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list)) else value


def rows(db, table, kind, rest="order by id"):
    names = ", ".join(f'"{f.name}"' for f in fields(kind))
    return [kind(**{f.name: read(f.type, row[f.name]) for f in fields(kind)}) for row in db.execute(f"select {names} from {table} {rest}")]


def insert(db, table, values, rest=""):
    names, marks = ", ".join(f'"{name}"' for name in values), ", ".join("?" * len(values))
    return db.execute(f"insert into {table} ({names}) values ({marks}) {rest}", [written(v) for v in values.values()])


def put(db, table, key, values):
    changed = ", ".join(f'"{name}" = excluded."{name}"' for name in values if name != key)
    insert(db, table, values, f'on conflict ("{key}") do update set {changed}')
