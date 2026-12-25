import contextlib
import datetime
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import copies, store

WRITER = """
import sys, time
sys.path.insert(0, sys.argv[1])
from ledger import store
"""
HOLDS = WRITER + """
with store.changing(sys.argv[2]) as db:
    for n in range(50):
        store.insert(db, "told", {"said": "s", "what": "cash", "name": "half"})
    print("written", flush=True)
    time.sleep(60)
"""
MANY = WRITER + """
for n in range(int(sys.argv[3])):
    with store.changing(sys.argv[2]) as db:
        print(store.insert(db, "told", {"said": "s", "what": "cash", "name": sys.argv[4]}).lastrowid)
"""


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "data" / "keeper.db"

    def write(self, name="a"):
        with store.changing(self.path) as db:
            return store.insert(db, "told", {"said": "s", "what": "cash", "name": name}).lastrowid

    def names(self, path=None):
        with contextlib.closing(sqlite3.connect(path or self.path)) as db:
            return [name for name, in db.execute("select name from told order by id")]

    def run_it(self, code, *args):
        started = subprocess.Popen([sys.executable, "-c", code, str(ROOT), str(self.path), *map(str, args)], stdout=subprocess.PIPE, text=True)
        self.addCleanup(started.stdout.close)
        return started


class Opening(Case):
    def test_the_file_and_its_folder_are_the_users_alone(self):
        self.write()
        self.write()
        modes = {p.name: p.stat().st_mode & 0o777 for p in (self.path.parent, self.path, self.path.parent / "copies", *copies.held(self.path))}
        self.assertEqual(modes, {"data": 0o700, "keeper.db": 0o600, "copies": 0o700, f"keeper-{datetime.date.today()}.db": 0o600})

    def test_reading_what_is_not_there_finds_nothing_and_makes_nothing(self):
        with store.reading(self.path) as db:
            self.assertEqual(db.execute("select count(*) from told").fetchone()[0], 0)
        self.assertFalse(self.path.parent.exists())
        self.assertIn("installed in desk", store.missing(self.path))

    def test_it_is_read_while_another_writes(self):
        self.write()
        with store.changing(self.path) as db:
            store.insert(db, "told", {"said": "s", "what": "cash", "name": "b"})
            with store.reading(self.path) as other:
                self.assertEqual(other.execute("select count(*) from told").fetchone()[0], 1)
            self.assertEqual(db.execute("pragma journal_mode").fetchone()[0], "wal")
            self.assertEqual(db.execute("pragma foreign_keys").fetchone()[0], 1)

    def test_a_file_that_is_no_database_is_an_error_and_not_an_empty_one(self):
        self.path.parent.mkdir()
        self.path.write_text("not a database, though long enough to be read as one" * 20)
        with self.assertRaises(sqlite3.DatabaseError), store.reading(self.path):
            pass

    def test_a_change_of_the_tables_is_made_once_and_whole(self):
        first, broken, second = ("create table a (x)",), ("create table b (x)", "create table a (x)"), ("create table b (x)",)
        with contextlib.closing(store.connect(":memory:")) as db:
            store.upgrade(db, (first,))
            with self.assertRaises(sqlite3.OperationalError):
                store.upgrade(db, (first, broken))
            self.assertEqual(store.version(db), 1)
            store.upgrade(db, (first, second))
            store.upgrade(db, (first, second))
            self.assertEqual((store.version(db), db.execute("select count(*) from b").fetchone()[0]), (2, 0))
            with self.assertRaisesRegex(ValueError, "newer than this keeper"):
                store.upgrade(db, (first,))


class Changing(Case):
    def test_a_change_that_fails_leaves_nothing(self):
        self.write()
        with self.assertRaisesRegex(ValueError, "no"), store.changing(self.path) as db:
            store.insert(db, "told", {"said": "s", "what": "cash", "name": "b"})
            raise ValueError("no")
        self.assertEqual(self.names(), ["a"])

    def test_a_change_inside_a_change_is_one_change(self):
        self.write()
        with self.assertRaises(ValueError), store.changing(self.path) as db:
            with store.changing(db) as same:
                store.insert(same, "told", {"said": "s", "what": "cash", "name": "b"})
            raise ValueError
        self.assertEqual(self.names(), ["a"])

    def test_what_happened_is_never_changed_or_deleted(self):
        self.write()
        for act in ("delete from told", "update told set name = 'b'"):
            with self.assertRaisesRegex(sqlite3.IntegrityError, "never changed or deleted"), store.changing(self.path) as db:
                db.execute(act)
        self.assertEqual(self.names(), ["a"])

    def test_writers_at_once_never_take_the_same_number(self):
        writers = [self.run_it(MANY, 40, name) for name in ("server", "hub", "command")]
        taken = [int(line) for w in writers for line in w.communicate(timeout=60)[0].split()]
        self.assertEqual([w.returncode for w in writers], [0, 0, 0])
        self.assertEqual(sorted(taken), list(range(1, 121)))
        self.assertEqual(sorted(self.names()), sorted(["server", "hub", "command"] * 40))

    def test_a_writer_killed_halfway_leaves_nothing_and_holds_up_nobody(self):
        self.write()
        writer = self.run_it(HOLDS)
        self.assertEqual(writer.stdout.readline(), "written\n")
        os.kill(writer.pid, signal.SIGKILL)
        writer.wait()
        self.assertEqual((self.write("b"), self.names()), (2, ["a", "b"]))
        with store.reading(self.path) as db:
            self.assertEqual(db.execute("pragma integrity_check").fetchone()[0], "ok")


class Copies(Case):
    def test_the_first_change_of_a_day_copies_what_was_there_before_it(self):
        self.write()
        self.write("b")
        self.write("c")
        copy, = copies.held(self.path)
        self.assertEqual((self.names(copy), self.names()), (["a"], ["a", "b", "c"]))

    def test_a_copy_put_back_in_its_place_goes_on_from_there(self):
        self.write()
        self.write("b")
        copy, = copies.held(self.path)
        for path in self.path.parent.glob("keeper.db*"):
            path.unlink()
        shutil.copyfile(copy, self.path)
        self.assertEqual((self.names(), self.write("c"), self.names()), (["a"], 2, ["a", "c"]))
        with store.reading(self.path) as db:
            self.assertEqual(db.execute("pragma journal_mode").fetchone()[0], "wal")

    def test_the_last_fourteen_are_kept_and_nothing_else_is_touched(self):
        self.write()
        other = self.path.parent / "copies" / "mine.db"
        first = datetime.date(2026, 1, 1)
        for n in range(16):
            copies.daily(self.path, first + datetime.timedelta(days=n))
        other.write_text("")
        copies.daily(self.path, first + datetime.timedelta(days=16))
        self.assertEqual([p.name for p in copies.held(self.path)], [f"keeper-2026-01-{n:02d}.db" for n in range(4, 18)])
        self.assertTrue(other.exists())
        self.assertEqual(len(list(other.parent.iterdir())), 15)

    def test_a_copy_that_fails_does_not_stop_the_change(self):
        self.write()
        (self.path.parent / "copies").write_text("a file in its place")
        with contextlib.redirect_stderr(open(os.devnull, "w")) as err:
            self.addCleanup(err.close)
            self.write("b")
        self.assertEqual(self.names(), ["a", "b"])


if __name__ == "__main__":
    unittest.main()
