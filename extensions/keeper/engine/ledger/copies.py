import contextlib
import datetime
import os
import sqlite3
import threading
from pathlib import Path

FOLDER = "copies"
KEPT = 14


def held(path):
    path = Path(path)
    return sorted((path.parent / FOLDER).glob(f"{path.stem}-????-??-??.db"))


def daily(path, on=None):
    path, on = Path(path), on or datetime.date.today()
    copy = path.parent / FOLDER / f"{path.stem}-{on}.db"
    if copy.exists():
        return None
    copy.parent.mkdir(mode=0o700, exist_ok=True)
    make(path, copy)
    for old in held(path)[:-KEPT]:
        old.unlink(missing_ok=True)
    return copy


def make(path, copy):
    fresh = copy.with_name(f"{copy.name}.{os.getpid()}.{threading.get_ident()}")
    os.close(os.open(fresh, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    try:
        with contextlib.closing(sqlite3.connect(path, timeout=10)) as db, contextlib.closing(sqlite3.connect(fresh)) as whole:
            db.backup(whole)
            whole.execute("pragma journal_mode = delete")
            said = whole.execute("pragma quick_check").fetchone()[0]
            if said != "ok":
                raise sqlite3.DatabaseError(f"the copy is not whole: {said}")
        fresh.replace(copy)
    finally:
        fresh.unlink(missing_ok=True)
