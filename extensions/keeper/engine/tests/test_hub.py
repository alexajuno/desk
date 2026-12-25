import datetime
import io
import json
import os
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stderr
from unittest import mock
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import agenda
from ledger import bank
from ledger import days
import hub
from ledger import diary as diaries
from ledger import notifications
from ledger import store

FOOD = "0|com.example.meals|1|null|1"
PLAN = """
[notifications]
apps = ["com.example.meals"]

[notifications.order."com.example.meals"]
name = "MealBox"
placed = '^\\d{1,2}:\\d{2} - \\d{1,2}:\\d{2}$'
arrived = "Your order has arrived"
"""

CLUB = {"id": "a", "calendar": "primary", "title": "Club", "start": "2026-12-20T09:00", "end": "2026-12-20T11:00",
          "allDay": False, "busy": True, "location": "Cafe", "description": "", "link": "", "added": None, "by": None}


def phone(at, text, key=FOOD, app="com.example.meals", title="MealBox", gone=False):
    return {"source": "phone", "kind": "notification", "at": f"2026-12-11 {at}", "app": app, "key": key,
            "title": title, "text": text, "gone": gone}


def transaction(id, spent=0, received=0, balance=0, text="QR"):
    return {"source": "bank", "kind": "transaction", "id": id, "at": "2026-12-11 10:00:00", "spent": spent,
            "received": received, "balance": balance, "text": text}


def use(spans, touches):
    return {"source": "phone", "kind": "use", "at": "2026-12-11T15:00:00+07:00", "spans": spans, "touches": touches}


def calendar(action, **keys):
    return {"source": "calendar", "kind": "event", "action": action, "at": "2026-12-11T15:00:00+07:00", **{**CLUB, **keys}}


class Desk:
    def __init__(self):
        self.filed = []

    def file(self, title, why, due):
        self.filed.append((title, why, due))


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        (root / "plan.toml").write_text(PLAN)
        self.paths = hub.Paths(root / "plan.toml", root / "keeper.db")
        self.desk = Desk()
        self.slept = []

    def feed(self, *events):
        lines = [e if isinstance(e, str) else json.dumps(e) for e in events]
        with redirect_stderr(io.StringIO()) as err:
            code = hub.run(lines, hub.Hub(self.paths, self.desk, self.slept.append))
        self.err = err.getvalue()
        return code

    def kept(self):
        return notifications.load(self.paths.db)

    def days(self):
        db = store.opened(self.paths.db)
        self.addCleanup(db.close)
        return days.Store(db)

    def spans(self):
        store = self.days()
        return [(s.start, s.seconds, s.app) for s in store.between(0, 10**10)]


class Notifications(Case):
    def test_a_listed_app_s_notification_is_kept(self):
        self.assertEqual(self.feed(phone("11:40:05", "12:10 - 12:20")), 0)
        self.assertEqual([(n.at, n.app, n.key, n.title, n.text, n.gone) for n in self.kept()],
                         [("2026-12-11 11:40:05", "com.example.meals", FOOD, "MealBox", "12:10 - 12:20", False)])

    def test_another_app_is_not_kept(self):
        self.feed(phone("11:40:05", "hi", app="com.Slack"))
        self.assertEqual(self.kept(), [])

    def test_the_same_words_again_keep_no_line(self):
        self.feed(phone("11:40:05", "12:10 - 12:20"), phone("11:41:00", "12:10 - 12:20"))
        self.feed(phone("11:42:00", "12:10 - 12:20"))
        self.assertEqual(len(self.kept()), 1)

    def test_new_words_and_a_removal_each_keep_a_line(self):
        self.feed(phone("11:40:05", "12:10 - 12:20"), phone("11:48:00", "12:15 - 12:25"),
                  phone("12:26:00", "12:15 - 12:25", gone=True))
        self.assertEqual([(n.text, n.gone) for n in self.kept()], [("12:10 - 12:20", False), ("12:15 - 12:25", False), ("12:15 - 12:25", True)])

    def test_an_order_with_no_yes_before_it_goes_in_the_diary_once(self):
        event = phone("11:40:05", "12:10 - 12:20")
        self.feed(event)
        self.feed(event)
        entries = diaries.load(self.paths.db)
        self.assertEqual([(e.say, e.portions) for e in entries], [(diaries.UNASKED, 1)])
        self.assertEqual(entries[0].at, "2026-12-11 11:40:05")

    def test_food_here_files_an_issue_to_pay_the_driver(self):
        self.feed(phone("11:40:05", "12:10 - 12:20"), phone("12:12:30", "Your order has arrived. Meet the rider", key="0|com.example.meals|0|null|1"))
        self.assertEqual(len(self.desk.filed), 1)
        self.assertEqual(self.desk.filed[0][0], "Pay the driver from the bank")
        self.assertEqual(self.desk.filed[0][2], "2026-12-11T12:12")

    def test_a_desk_back_after_a_restart_still_gets_the_issue(self):
        desk = self.desk

        class Restarting:
            tries = 0

            def file(self, title, why, due):
                Restarting.tries += 1
                if Restarting.tries <= 2:
                    raise ValueError("desk did not answer")
                desk.file(title, why, due)

        self.feed(phone("11:40:05", "12:10 - 12:20"))
        self.desk = Restarting()
        self.assertEqual(self.feed(phone("12:12:30", "Your order has arrived. Meet the rider", key="0|com.example.meals|0|null|1")), 0)
        self.assertEqual(self.slept, [1, 2])
        self.assertEqual(len(desk.filed), 1)
        self.assertEqual(len(self.kept()), 2)

    def test_a_desk_that_stays_down_fails_the_run_and_the_event_again_files_the_issue(self):
        class Down:
            def file(self, title, why, due):
                raise ValueError("desk did not answer")

        arrived = phone("12:12:30", "Your order has arrived. Meet the rider", key="0|com.example.meals|0|null|1")
        self.feed(phone("11:40:05", "12:10 - 12:20"))
        desk = self.desk
        self.desk = Down()
        self.assertEqual(self.feed(arrived), 1)
        self.assertIn("desk did not answer", self.err)
        self.assertEqual(self.slept, list(hub.PAUSES))
        self.assertEqual(len(self.kept()), 1)
        self.desk = desk
        self.assertEqual(self.feed(arrived), 0)
        self.assertEqual(len(desk.filed), 1)
        self.assertEqual(self.feed(arrived), 0)
        self.assertEqual(len(desk.filed), 1)
        self.assertEqual(len(self.kept()), 2)


class Use(Case):
    def test_spans_and_touches_are_put_into_the_days(self):
        self.assertEqual(self.feed(use([{"start": 100, "seconds": 30, "app": "fb"}, {"start": 200, "seconds": 60, "app": "maps"}], [100, 110, 900])), 0)
        self.assertEqual(self.spans(), [(100, 30, "fb"), (200, 60, "maps")])
        store = self.days()
        self.assertEqual(store.touches(days.PHONE, 0, 10**9), [100, 110, 900])

    def test_a_repeat_changes_nothing_and_a_later_dump_adds_only_what_is_new(self):
        first = use([{"start": 100, "seconds": 30, "app": "fb"}, {"start": 200, "seconds": 60, "app": "maps"}], [100])
        later = use([{"start": 100, "seconds": 30, "app": "fb"}, {"start": 200, "seconds": 60, "app": "maps"},
                     {"start": 300, "seconds": 10, "app": "fb"}], [100, 300])
        self.feed(first, first)
        self.feed(later)
        self.assertEqual(self.spans(), [(100, 30, "fb"), (200, 60, "maps"), (300, 10, "fb")])

    def test_a_dump_with_only_touches_keeps_them(self):
        self.feed(use([], [500]))
        store = self.days()
        self.assertEqual(store.touches(days.PHONE, 0, 10**9), [500])


class Bank(Case):
    def test_each_new_transaction_is_appended_with_its_fields(self):
        self.assertEqual(self.feed(transaction(100, spent=68_000, text="TAXI"), transaction(101, received=940_000, balance=940_000)), 0)
        self.assertEqual([(t.id, t.at, t.spent, t.received, t.balance, t.text) for t in bank.load(self.paths.db)],
                         [(100, "2026-12-11 10:00:00", 68_000, 0, 0, "TAXI"), (101, "2026-12-11 10:00:00", 0, 940_000, 940_000, "QR")])

    def test_one_it_holds_is_dropped(self):
        self.feed(transaction(100, spent=68_000), transaction(100, spent=68_000))
        self.feed(transaction(100, spent=68_000), transaction(101, spent=5))
        self.assertEqual([t.id for t in bank.load(self.paths.db)], [100, 101])

    def test_the_account_number_is_not_in_the_file(self):
        self.feed({**transaction(100), "account": "00001234567"})
        self.assertNotIn(b"00001234567", self.paths.db.read_bytes())


class Calendar(Case):
    def held(self):
        return {e["id"]: e for e in agenda.load(self.paths.db)}

    def test_added_and_changed_set_the_event_by_id_in_desk_s_keys(self):
        self.feed(calendar("added"))
        self.assertEqual(self.held(), {"a": CLUB})
        self.feed(calendar("changed", title="Book club", end="2026-12-20T12:00"))
        self.assertEqual(self.held()["a"]["title"], "Book club")
        self.assertEqual(self.held()["a"]["end"], "2026-12-20T12:00")
        self.assertEqual(sorted(self.held()["a"]), sorted(agenda.KEYS))

    def test_removed_drops_it_and_a_repeat_or_an_unknown_one_does_no_harm(self):
        self.feed(calendar("added"), calendar("added", id="b"))
        self.feed(calendar("removed"), calendar("removed"), calendar("removed", id="zzz"))
        self.assertEqual(list(self.held()), ["b"])

    def test_the_same_event_twice_is_one(self):
        self.feed(calendar("added"), calendar("added"))
        self.assertEqual(list(self.held()), ["a"])

    def test_agenda_reads_what_was_kept(self):
        self.feed(calendar("added"))
        found, note = agenda.events(datetime.date(2026, 12, 20), 1, self.paths.db)
        self.assertEqual((found, note), ([CLUB], None))

    def test_an_unknown_action_is_not_taken(self):
        self.assertEqual(self.feed(calendar("renamed")), 1)
        self.assertFalse(self.paths.db.exists())


def cloud(type, at, data, subject=None):
    event = {"specversion": "1.0", "id": "0193f5d2-7c1e-7000-8000-000000000001", "source": "/test", "type": type, "time": at,
             "data": data}
    return {**event, "subject": subject} if subject else event


class CloudEvents(Case):
    def setUp(self):
        super().setUp()
        zone = mock.patch.dict(os.environ, {"TZ": "Asia/Bangkok"})
        zone.start()
        self.addCleanup(time.tzset)
        self.addCleanup(zone.stop)
        time.tzset()

    def notification(self, at, text, gone=False):
        return cloud("phone.notification", at, {"key": FOOD, "title": "MealBox", "text": text, "gone": gone}, "com.example.meals")

    def test_a_phone_notification_is_kept_at_the_laptop_s_time(self):
        self.assertEqual(self.feed(self.notification("2026-12-11T04:40:05Z", "12:10 - 12:20")), 0)
        self.assertEqual([(n.at, n.app, n.key, n.title, n.text, n.gone) for n in self.kept()],
                         [("2026-12-11 11:40:05", "com.example.meals", FOOD, "MealBox", "12:10 - 12:20", False)])
        self.assertEqual([e.say for e in diaries.load(self.paths.db)], [diaries.UNASKED])

    def test_the_same_notification_brought_twice_is_one_line(self):
        self.feed(phone("11:40:05", "12:10 - 12:20"), self.notification("2026-12-11T11:40:06+07:00", "12:10 - 12:20"))
        self.feed(self.notification("2026-12-11T12:26:00+07:00", "12:10 - 12:20", gone=True))
        self.assertEqual([(n.text, n.gone) for n in self.kept()], [("12:10 - 12:20", False), ("12:10 - 12:20", True)])

    def test_a_transaction_is_kept_by_its_id_whichever_bank_it_is_from(self):
        paid = {"spent": 68_000, "received": 0, "balance": 0, "text": "TAXI"}
        self.assertEqual(self.feed(cloud("first.transaction", "2026-12-11T10:00:00+07:00", {"id": 7, **paid}), cloud("other.transaction", "2026-12-11T10:00:00+07:00", {"id": 8, **paid})), 0)
        self.assertEqual([t.id for t in bank.load(self.paths.db)], [7, 8])

    def test_a_transaction_is_kept_by_its_sepay_id(self):
        paid = cloud("bank.transaction", "2026-12-11T10:00:00+07:00",
                     {"sepay_id": 100, "spent": 68_000, "received": 0, "balance": 760_000, "text": "TAXI"})
        self.assertEqual(self.feed(paid, transaction(100, spent=68_000)), 0)
        self.assertEqual([(t.id, t.at, t.spent, t.received, t.balance, t.text) for t in bank.load(self.paths.db)],
                         [(100, "2026-12-11 10:00:00", 68_000, 0, 760_000, "TAXI")])

    def test_phone_use_puts_its_spans_and_touches_into_the_days(self):
        spans = [{"start": 100, "seconds": 30, "app": "fb"}, {"start": 200, "seconds": 60, "app": "maps"}]
        self.assertEqual(self.feed(cloud("phone.use", "2026-12-11T08:00:00Z", {"spans": spans, "touches": [100, 110]}),
                                   cloud("phone.use", "2026-12-11T08:15:00Z", {"spans": [], "touches": [500]})), 0)
        self.assertEqual(self.spans(), [(100, 30, "fb"), (200, 60, "maps")])
        store = self.days()
        self.assertEqual(store.touches(days.PHONE, 0, 10**9), [100, 110, 500])

    def test_laptop_use_keeps_its_titles_and_the_open_stretch_grows_in_place(self):
        first = {"start": 100, "seconds": 170, "app": "chrome", "title": "Inbox"}
        self.feed(cloud("laptop.use", "2026-12-11T08:00:00Z", {"spans": [first], "touches": [100]}),
                  cloud("laptop.use", "2026-12-11T08:05:00Z", {"spans": [{**first, "seconds": 400}], "touches": []}),
                  cloud("phone.use", "2026-12-11T08:05:00Z", {"spans": [{"start": 90, "seconds": 5, "app": "fb"}], "touches": []}))
        store = self.days()
        self.assertEqual([(s.device, s.start, s.seconds, s.app, s.title) for s in store.between(0, 10**9)],
                         [(days.PHONE, 90, 5, "fb", ""), (days.LAPTOP, 100, 400, "chrome", "Inbox")])

    def test_a_calendar_event_is_kept_by_the_action_its_type_ends_in(self):
        at = "2026-12-11T08:00:00Z"
        self.feed(cloud("calendar.event.added", at, CLUB, "a"), cloud("calendar.event.added", at, {**CLUB, "id": "b"}, "b"))
        self.feed(cloud("calendar.event.changed", at, {**CLUB, "title": "Book club"}, "a"),
                  cloud("calendar.event.removed", at, {**CLUB, "id": "b"}, "b"))
        self.assertEqual({e["id"]: e for e in agenda.load(self.paths.db)}, {"a": {**CLUB, "title": "Book club"}})

    def test_a_calendar_event_with_an_unknown_action_fails_the_run(self):
        self.assertEqual(self.feed(cloud("calendar.event.renamed", "2026-12-11T08:00:00Z", CLUB, "a")), 1)
        self.assertFalse(self.paths.db.exists())

    def test_another_type_is_skipped_and_a_broken_one_fails_the_run(self):
        self.assertEqual(self.feed(cloud("mail.github", "2026-12-11T10:00:00+07:00", {"subject": "hi"})), 0)
        self.assertEqual(self.feed(cloud("bank.transaction", "2026-12-11T10:00:00+07:00", {"spent": 5})), 1)
        self.assertFalse(self.paths.db.exists())


class Unknown(Case):
    def test_an_unknown_source_or_kind_is_skipped_without_failing(self):
        code = self.feed({"source": "github", "mail": "1"}, {"source": "phone", "kind": "battery"}, {"source": "bank"},
                         phone("11:40:05", "12:10 - 12:20"))
        self.assertEqual(code, 0)
        self.assertEqual(len(self.kept()), 1)

    def test_an_event_that_cannot_be_taken_fails_the_run_but_not_the_others(self):
        code = self.feed("not json", {"source": "bank", "kind": "transaction", "id": 1}, transaction(2, spent=5))
        self.assertEqual(code, 1)
        self.assertEqual([t.id for t in bank.load(self.paths.db)], [2])
        self.assertIn("could not take", self.err)

    def test_blank_lines_and_no_lines_are_fine(self):
        self.assertEqual(self.feed("", "  "), 0)
        self.assertEqual(self.feed(), 0)


class Command(Case):
    def test_paths_come_from_the_command_line(self):
        line, given = json.dumps(transaction(7, spent=1)), [f"--{name}={getattr(self.paths, name)}" for name in ("plan", "db")]
        self.assertIn("no database", hub.main(given, io.StringIO(line + "\n")))
        self.assertFalse(self.paths.db.exists())
        store.make(self.paths.db)
        self.assertEqual(hub.main(given, io.StringIO(line + "\n")), 0)
        self.assertEqual([t.id for t in bank.load(self.paths.db)], [7])


if __name__ == "__main__":
    unittest.main()
