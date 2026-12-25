import contextlib
import datetime
import io
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from doors import command
from doors.pages import Pages
from ledger import bank, book, picks, store
from ledger.days import PHONE, Span, Store

SUNDAY = datetime.date(2026, 12, 20)


class Door(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.plan = root / "plan.toml"
        text = (ROOT / "examples" / "plan.toml").read_text()
        self.plan.write_text(text.replace("~/Documents/keeper", str(root)))
        self.paths = book.Paths(root / "keeper.db", ROOT / "examples" / "kinds.toml", root / "desk.sqlite")
        self.addCleanup(setattr, command.book, "Paths", book.Paths)
        command.book.Paths = lambda db: self.paths
        bank.append(self.paths.db, bank.Transaction(7, "2026-12-20 16:00:00", 95_000, 0, 400_000, "thanh toan QR"))
        self.root = root

    def run_it(self, *words, day="2026-12-21"):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            error = command.main(["--plan", str(self.plan), "--today", day, *words])
        return error or out.getvalue().strip()

    def pages(self):
        return Pages(self.plan, self.paths)


class Recording(Door):
    def test_one_outing_ties_its_hours_its_card_and_its_cash(self):
        said = self.run_it("add", "14:00-16:45", "leisure", "a", "film", "and", "dinner", "--on", "yesterday", "--event", "film")
        self.assertIn("Saved #1: Sun 20 Dec 14:00 to 16:45, 2h 45m of leisure, a film and dinner [film].", said)
        self.assertIn("Paid around then: 95k at 16:00, payment 7", said)
        self.run_it("name", "7", "going_out", "two tickets", "--event", "film")
        self.run_it("cash", "20k", "going_out", "parking", "--on", "yesterday", "--at", "14:00", "--event", "film")
        out = self.run_it("out")
        self.assertRegex(out, r"Sun 20 Dec\s+film\s+2h 45m\s+115k")
        self.assertIn("Going out in Dec: 115k of 1.6M.", out)
        self.run_it("undo")
        self.assertRegex(self.run_it("out"), r"film\s+2h 45m\s+95k")

    def test_the_time_page_draws_the_told_hours_with_what_they_cost(self):
        self.run_it("add", "14:00-16:45", "leisure", "film", "--on", "yesterday", "--event", "film")
        self.run_it("name", "7", "going_out", "two tickets", "--event", "film")
        view = self.pages().page("week", SUNDAY, datetime.datetime(2026, 12, 21, 12))
        day = next(d for d in view["days"] if d["day"] == str(SUNDAY))
        self.assertEqual(day["told"], [{"id": 1, "kind": "leisure", "from": 840, "to": 1005, "name": "film", "held": [], "rest": 0, "cost": 95_000}])
        self.assertEqual(day["total"]["leisure"], 165)

    def test_a_day_says_what_each_stretch_held(self):
        since = int(datetime.datetime(2026, 12, 20, 9).timestamp())
        with store.changing(self.paths.db) as db:
            Store(db).put([Span(PHONE, since, 1800, "com.google.android.youtube")])
            Store(db).touched(PHONE, [since, since + 1800])
        self.assertIn("  9:00-9:30  leisure  YouTube 30m", self.run_it("day", "yesterday"))

    def test_hours_past_midnight_end_the_next_day(self):
        self.assertIn("22:00 to 01:00, 3h of leisure", self.run_it("add", "22:00-1:00", "leisure", "karaoke", "--on", "2026-12-19"))

    def test_a_number_changed_changes_the_answers(self):
        self.assertIn("6 is now 11", self.run_it("set", "time.subject.general.hours", "11"))
        self.assertIn("general.hours: 11 is now 7", self.run_it("set", "time.subject.general.hours", "7"))
        self.assertEqual(self.run_it("set", "time.subject.nap.hours", "7"), "keeper: plan.toml has no time.subject.nap.hours")
        before = self.plan.read_text().splitlines()
        self.run_it("set", "spend.room", "8m")
        self.assertEqual([b for a, b in zip(before, self.plan.read_text().splitlines()) if a != b], ["room = 8_000_000"])
        self.assertEqual(self.pages().money(datetime.datetime(2026, 12, 21, 12))["salary"]["parts"][0]["amount"], 8_000_000)

    def test_what_cannot_be_read_is_said_plainly(self):
        self.assertIn("write it as 14:00-16:45", self.run_it("add", "2pm", "leisure", "film"))
        self.assertIn("no payment 99", self.run_it("name", "99", "food", "x"))

    def test_any_payment_is_found_and_put_right_and_the_change_is_taken_back(self):
        self.run_it("cash", "20k", "going_out", "parking", "--on", "yesterday", "--at", "14:00")
        self.assertRegex(self.run_it("payments"), r"(?s)told:1\s+Sun 20 Dec 2026 14:00\s+20k\s+going out\s+parking cash.*bank:7\s+Sun 20 Dec 2026 16:00\s+95k\s+unnamed\s+QR payment")
        self.assertEqual(self.run_it("fix", "7", "--line", "food", "--name", "dinner for two", "--amount", "50k", "--event", "birthday"),
                         "Saved #2: 50k on 20 Dec 16:00 is food, dinner for two, 95k before [birthday]. Take it back with undo 2.")
        self.assertEqual(self.run_it("fix", "told:1", "--at", "15:30"), "Saved #3: 20k on 20 Dec 15:30 is going out, parking. Take it back with undo 3.")
        self.assertRegex(self.run_it("payments", "dinner", "--line", "food"), r"^Payment.*\nbank:7.*50k\s+food\s+dinner for two\s+birthday$")
        self.assertEqual(self.run_it("fix", "7", "--drop"), "Saved #4: 50k on 20 Dec 16:00 is not spending, dinner for two [birthday]. Take it back with undo 4.")
        self.assertEqual(self.run_it("payments", "dinner"), "No payment fits.")
        self.run_it("undo", "4")
        self.run_it("undo", "2")
        self.assertRegex(self.run_it("payments", "--month", "2026-12", "--last", "1"), r"The last 1 of 2, 115k in all.\n.*\nbank:7.*95k\s+unnamed")

    def test_a_payment_that_is_not_there_or_a_banks_own_time_is_refused(self):
        self.assertIn("no payment 8", self.run_it("fix", "8", "--drop"))
        self.assertIn("the bank says when", self.run_it("fix", "7", "--at", "10:00"))
        self.assertIn("say what to change", self.run_it("fix", "7"))


class Deciding(Door):
    def sleep(self):
        with store.changing(self.paths.db) as db:
            for day in range(15, 22):
                for hour, minute in ((6, 0), (22, 30)):
                    at = int(datetime.datetime(2026, 12, day, hour, minute).timestamp())
                    Store(db).put([Span(PHONE, at, 600, "com.google.android.youtube")])
                    Store(db).touched(PHONE, [at, at + 600])

    def test_tonight_is_kept_once_asked_for_real_and_its_answer_too(self):
        self.sleep()
        at = datetime.datetime(2026, 12, 21, 22, 40)
        self.assertEqual(self.pages().decision(at, False)["decision"]["id"], 0)
        self.assertEqual(picks.load(self.paths.db), [])
        shown = self.pages().decision(at, True)["decision"]
        self.assertEqual((shown["id"], shown["title"], shown["done"]), (1, "Stop at 23:00 tonight", "Parked until 6:00"))
        self.assertEqual((shown["at"], shown["ends"] - shown["at"]), (at.timestamp(), 80 * 60))
        self.assertEqual(self.pages().decision(at + datetime.timedelta(minutes=5), True)["decision"]["at"], at.timestamp())
        self.pages().answer(1, "accept", at)
        self.assertEqual(self.pages().decision(at, True)["decision"]["said"], "accept")
        self.assertIn("Stop at 23:00 tonight: taken", self.run_it("decisions", day="2026-12-22"))

    def test_a_price_is_said_in_hours_of_work(self):
        self.assertRegex(self.run_it("ask", "450k", "shopping", "headphones"), r"#1 \w+.*: headphones, 450k, shopping\nThat is 2h of work\.")
        self.run_it("unask", "1")
        self.assertEqual(self.run_it("diary"), "Nothing asked yet.")

    def test_every_reading_command_runs_on_an_empty_ledger(self):
        for words in (["day"], ["week"], ["month"], ["left"], ["bank"], ["told"], ["tonight"], ["allocate"], ["capital"], ["wish"], ["plan"], ["real"], ["freedom"], ["life"], ["meals"], ["price"]):
            self.assertFalse(self.run_it(*words).startswith("keeper:"), words)


if __name__ == "__main__":
    unittest.main()
