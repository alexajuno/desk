import datetime
import http.client
import json
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

import server
from decisions import outings
from doors import page
from doors.pages import Pages
from ledger import agenda, store, told
from ledger.days import LAPTOP, PHONE, Span, Store
from test_command import Door

NOW = datetime.datetime(2026, 12, 23, 22, 0)
WEDNESDAY = datetime.date(2026, 12, 23)


def at(day, hour, minute=0):
    return datetime.datetime(2026, 12, day, hour, minute)


def event(id, title, start, end, **more):
    return {"id": id, "calendar": "primary", "title": title, "start": start, "end": end, "allDay": False, "busy": True, "location": "", "added": None, **more}


class FakeDesk:
    def __init__(self):
        self.asked, self.dropped, self.dry = [], [], False

    def add_event(self, body):
        self.asked.append(body)
        made = event("made", body["title"], body["start"], body["end"], added=True, by=body["from"])
        return {"dryRun": True, "event": {**made, "id": None}} if self.dry else made

    def drop_event(self, id):
        if id == "theirs":
            raise ValueError("desk refused it: not one of desk's")
        self.dropped.append(id)


class Seen(Door):
    def setUp(self):
        super().setUp()
        self.desk = FakeDesk()

    def pages(self):
        return Pages(self.plan, self.paths, self.desk)

    def look(self, span="week", on=None, now=NOW):
        return self.pages().page(span, on, now)

    def day(self, day, **given):
        return next(d for d in self.look(**given)["days"] if d["day"] == f"2026-12-{day}")

    def used(self, start, minutes, device=PHONE, app="com.google.android.youtube", title=""):
        since = int(start.timestamp())
        with store.changing(self.paths.db) as db:
            Store(db).put([Span(device, since, minutes * 60, app, title)])
            Store(db).touched(device, range(since, since + minutes * 60 + 1, 600))

    def planned(self, *events):
        for e in events:
            agenda.keep(e, self.paths.db)


class Periods(Seen):
    def test_a_week_is_monday_to_sunday_with_the_days_still_to_come(self):
        found = self.look()
        self.assertEqual((found["from"], found["to"], found["today"], found["minute"]), ("2026-12-21", "2026-12-27", "2026-12-23", 22 * 60))
        self.assertEqual(len(found["days"]), 7)

    def test_a_month_is_its_own_days_and_a_day_is_one(self):
        self.assertEqual([len(self.look(span, WEDNESDAY)["days"]) for span in ("day", "month")], [1, 31])
        with self.assertRaisesRegex(ValueError, "no span"):
            self.look("year")

    def test_the_night_after_the_last_day_shows_on_it(self):
        self.used(at(20, 22), 60)
        self.used(at(21, 7), 60)
        found = self.look(on=datetime.date(2026, 12, 20))["days"][-1]["sleep"]
        self.assertEqual([(n["from"], n["to"]) for n in found], [(23 * 60, 31 * 60)])

    def test_both_screens_make_one_run_of_blocks_and_none_is_drawn_twice(self):
        self.used(at(23, 9), 120, LAPTOP, "chrome", "cats - YouTube")
        self.used(at(23, 10), 60)
        self.used(at(23, 11), 60)
        day = self.day(23)
        self.assertEqual([(b["from"], b["to"]) for b in day["phone"]], [(600, 720)])
        self.assertEqual([(b["from"], b["to"]) for b in day["both"]], [(540, 720)])

    def test_before_six_is_still_yesterday(self):
        self.assertEqual(self.look("day", now=at(24, 1))["from"], "2026-12-23")


class Holding(Seen):
    def held(self, block):
        return [(h["name"], h["use"], h["minutes"]) for h in block["held"]]

    def test_a_block_lists_everything_in_front_during_it_the_longest_first(self):
        self.used(at(23, 9), 20, LAPTOP, "chrome", "cats - YouTube")
        self.used(at(23, 9, 20), 40, LAPTOP, "chrome", "dogs - Netflix")
        day = self.day(23)
        self.assertEqual([(b["kind"], b["from"], b["to"]) for b in day["both"]], [("leisure", 540, 600)])
        self.assertEqual(self.held(day["both"][0]), [("Films", "leisure", 40), ("YouTube", "leisure", 20)])
        self.assertEqual(self.held(day["laptop"][0]), self.held(day["both"][0]))

    def test_what_took_under_a_minute_is_one_sum(self):
        self.used(at(23, 9), 30, LAPTOP, "chrome", "cats - YouTube")
        since = int(at(23, 9, 30).timestamp())
        with store.changing(self.paths.db) as db:
            Store(db).put([Span(LAPTOP, since, 50, "chrome", "dogs - Netflix"), Span(LAPTOP, since + 50, 45, "chrome", "Threads"), Span(LAPTOP, since + 95, 205, "chrome", "cats - YouTube")])
            Store(db).touched(LAPTOP, [since + 300])
        block = self.day(23)["both"][0]
        self.assertEqual((self.held(block), block["rest"]), ([("YouTube", "leisure", 33)], 2))

    def test_an_hour_on_both_screens_is_listed_once_for_the_one_used_more(self):
        self.used(at(23, 9), 60, LAPTOP, "chrome", "dogs - Netflix")
        self.used(at(23, 9, 10), 2)
        self.assertEqual(self.held(self.day(23)["both"][0]), [("Films", "leisure", 60)])

    def test_told_hours_keep_what_the_screens_showed_meanwhile(self):
        self.used(at(23, 9), 120, LAPTOP, "chrome", "cats - YouTube")
        self.pages().tell({"start": "2026-12-23T09:32", "end": "2026-12-23T10:30", "use": "labour", "name": "a meeting"}, NOW)
        day = self.day(23)
        self.assertEqual(self.held(day["told"][0]), [("YouTube", "leisure", 58)])
        self.assertEqual(day["total"]["leisure"], 62)


class Calendar(Seen):
    def test_an_event_shows_until_the_same_thing_is_told(self):
        self.planned(event("a", "Dinner with Ada", "2026-12-23T19:00", "2026-12-23T21:00", location="Cafe"))
        found = self.day(23)["events"]
        self.assertEqual([(e["id"], e["from"], e["to"], e["where"], e["added"]) for e in found], [("a", 19 * 60, 21 * 60, "Cafe", False)])
        self.pages().tell({"start": "2026-12-23T19:10", "end": "2026-12-23T21:30", "use": "leisure", "name": "dinner with ada"}, NOW)
        self.assertEqual(self.day(23)["events"], [])

    def test_one_past_midnight_belongs_to_the_evening_and_one_before_six_is_named_above(self):
        self.planned(event("a", "Film", "2026-12-24T00:15", "2026-12-24T02:00"), event("b", "Flight", "2026-12-24T04:00", "2026-12-24T05:30"),
                     event("c", "Lễ hội", "2026-12-24", "2026-12-25", allDay=True))
        self.assertEqual([(e["name"], e["from"]) for e in self.day(23)["events"]], [("Film", 24 * 60 + 15)])
        self.assertEqual((self.day(24)["events"], self.day(24)["allDay"], self.day(25)["allDay"]), ([], ["Lễ hội", "4:00 Flight"], ["Lễ hội"]))

    def test_the_way_to_an_outing_shows_only_until_it_is_made(self):
        self.planned(event("a", "Leave for the lake", "2026-12-23T08:00", "2026-12-23T08:30", by="keeper agenda"),
                     event("b", "Leave for the lake", "2026-12-24T08:00", "2026-12-24T08:30", by="keeper agenda"))
        self.assertEqual([len(self.day(day)["events"]) for day in (23, 24)], [0, 1])

    def test_one_added_is_seen_at_once_and_one_dropped_is_gone(self):
        self.assertEqual(self.pages().add_event({"start": "2026-12-25T09:00", "end": "2026-12-25T10:00", "name": " Run "}), {"id": "made"})
        self.assertEqual(self.desk.asked, [{"title": "Run", "start": "2026-12-25T09:00", "end": "2026-12-25T10:00", "from": "keeper"}])
        self.assertEqual([(e["name"], e["added"]) for e in self.day(25)["events"]], [("Run", True)])
        self.pages().drop_event({"id": "made"})
        self.assertEqual((self.day(25)["events"], self.desk.dropped), ([], ["made"]))

    def test_one_desk_did_not_take_is_not_kept(self):
        self.desk.dry = True
        with self.assertRaisesRegex(ValueError, "only tries things out"):
            self.pages().add_event({"start": "2026-12-25T09:00", "end": "2026-12-25T10:00", "name": "Run"})
        self.planned(event("theirs", "Standup", "2026-12-25T11:00", "2026-12-25T11:30"))
        with self.assertRaisesRegex(ValueError, "refused"):
            self.pages().drop_event({"id": "theirs"})
        self.assertEqual([e["name"] for e in self.day(25)["events"]], ["Standup"])


class Telling(Seen):
    COFFEE = {"start": "2026-12-23T14:00", "end": "2026-12-23T15:00", "use": "leisure", "name": "coffee"}

    def test_told_hours_show_with_their_number_and_can_be_taken_back(self):
        id = self.pages().tell(self.COFFEE, NOW)["id"]
        self.assertEqual([(t["id"], t["name"]) for t in self.day(23)["told"]], [(id, "coffee")])
        self.assertEqual(self.pages().take_back({"id": id}, NOW), {**self.COFFEE, "subject": "", "event": ""})
        self.assertEqual(self.day(23)["told"], [])
        with self.assertRaisesRegex(ValueError, "no told hours"):
            self.pages().take_back({"id": id}, NOW)

    def test_told_sleep_carries_its_number_too(self):
        id = self.pages().tell({"start": "2026-12-21T23:00", "end": "2026-12-22T07:00", "use": "sleep", "name": "Sleep"}, NOW)["id"]
        self.assertEqual([n["id"] for n in self.day(21)["sleep"]], [id])

    def test_only_what_has_ended_is_told_and_only_hours_are_taken_back(self):
        with self.assertRaisesRegex(ValueError, "not ended"):
            self.pages().tell({**self.COFFEE, "end": "2026-12-23T22:30"}, NOW)
        cash = told.cash(self.paths.db, NOW, at(23, 12), 20_000, "food", "tea").id
        with self.assertRaisesRegex(ValueError, "no told hours"):
            self.pages().take_back({"id": cash}, NOW)


class Serving(unittest.TestCase):
    def setUp(self):
        handler = type("Handler", (server.Handler,), {"pages": None, "agent": None})
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def ask(self, path, method="GET", **headers):
        line = http.client.HTTPConnection("127.0.0.1", self.http.server_port)
        line.request(method, path, "{}" if method == "POST" else None, headers)
        answer = line.getresponse()
        said, self.leads = (answer.status, answer.read().decode()), answer.headers["Location"]
        line.close()
        return said

    def test_a_page_address_leads_to_the_same_page_in_desk(self):
        for old, new in {"/": "", "/keeper": "", "/keeper/": "", "/month/2026-12-01?a=1": "month/2026-12-01?a=1", "/keeper/week/2026-12-21": "week/2026-12-21",
                         "//example.com/money": "example.com/money", "/keepers": "keepers"}.items():
            self.assertEqual(self.ask(old)[0], 302, old)
            self.assertEqual(self.leads, f"{outings.DESK}/keeper/{new}")
        self.assertEqual(self.ask("/money", Host="laptop.example.ts.net:8444")[0], 302)
        self.assertEqual(self.leads, "https://laptop.example.ts.net/keeper/money")
        self.assertEqual(self.ask("/api/nothing")[0], 404)

    def test_only_this_laptop_and_the_tailnet_are_answered(self):
        for path in ("/keeper/", "/api/keeper/page"):
            for host in ("example.com", "example.com:8768", "ts.net.example.com"):
                self.assertEqual(self.ask(path, Host=host)[0], 403, (path, host))

    def test_another_site_cannot_post(self):
        self.assertEqual(self.ask("/api/nothing", "POST", Origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("/api/nothing", "POST", Origin=f"http://127.0.0.1:{self.http.server_port}")[0], 404)
        self.assertEqual(self.ask("/api/nothing", "POST")[0], 404)


if __name__ == "__main__":
    unittest.main()
