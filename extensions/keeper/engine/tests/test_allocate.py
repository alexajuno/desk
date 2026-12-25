import datetime
import math
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from decisions import outings as allocate

AGENDA = {
    "office": ["08:30", "17:30"], "road": 1.3, "walk_km": 0.8, "walk_kmh": 5, "ready_minutes": 5, "ride_kmh": 24, "ride": "by bicycle",
    "rush_kmh": 10, "rush": [["07:30", "08:30"], ["17:00", "18:30"]], "unknown_minutes": 30, "home_for": 30,
    "place": {
        "home": {"name": "home", "at": [0.0, 0.0], "words": ["home", "phố nhà"]},
        "office": {"name": "the office", "at": [0.005, 0.0], "words": ["the office"]},
        "museum": {"name": "Bảo tàng Gốm", "at": [0.0, 0.013], "words": ["gốm"]},
        "cafe": {"name": "Quán Mây", "at": [0.02, 0.0], "words": ["quán mây - bờ hồ", "12 phố mẫu"]},
    },
    "kind": {"museum_visit": {"words": ["đi bảo tàng", "museum"], "minutes": [150, 180]}},
}
PLAN = {"agenda": AGENDA}
SATURDAY = datetime.date(2026, 12, 12)
MONDAY = datetime.date(2026, 12, 14)

VISIT = {"id": "visit", "calendar": "primary", "title": "Đi bảo tàng cùng lớp vẽ - Gốm cổ",
         "start": "2026-12-12T08:00", "end": "2026-12-12T09:00", "allDay": False, "busy": False,
         "location": "Bảo tàng Gốm, số 5 phố Mẫu", "added": False, "by": None}
CLUB = {**VISIT, "id": "club", "title": "Book club #12: Rivers and maps", "busy": True,
        "start": "2026-12-12T15:00", "end": "2026-12-12T17:00", "location": "Quán Mây - Bờ Hồ, 12 phố Mẫu"}
CLUB_TOO = {**CLUB, "id": "club2", "title": "Book club #12: Sea charts", "location": "Quán Mây - Bờ Hồ"}
FAIR = {**VISIT, "id": "fair", "calendar": "Holidays", "title": "Winter fair", "start": "2026-12-12",
        "end": "2026-12-12", "allDay": True, "location": None}
DINNER = {**VISIT, "id": "dinner", "title": "Dinner with Ada", "start": "2026-12-12T19:00", "end": "2026-12-12T21:00",
          "location": None, "added": True, "by": "keeper"}


def at(hour, minute=0, day=SATURDAY):
    return datetime.datetime.combine(day, datetime.time(hour, minute))


class Desk:
    def __init__(self, found=()):
        self.held = {}
        self.found = list(found)
        self.made = 0
        self.sent = []

    def todos(self):
        return [i for i in self.held.values() if i["state"] not in ("done", "dropped")]

    def day(self, on):
        return [e for e in self.found if e["start"][:10] == on.isoformat()]

    def add_event(self, body):
        self.made += 1
        event = {**body, "id": f"b{self.made}", "calendar": "primary", "allDay": False, "busy": True,
                 "added": True, "by": body["from"]}
        self.found.append(event)
        self.sent.append(("add", body["title"]))
        return event

    def move_event(self, id, body):
        event = next(e for e in self.found if e["id"] == id)
        event.update(body)
        self.sent.append(("move", event["title"]))
        return event

    def drop_event(self, id):
        event = next(e for e in self.found if e["id"] == id)
        self.found.remove(event)
        self.sent.append(("drop", event["title"]))

    def blocks(self):
        return [(e["title"], e["start"][11:], e["end"][11:]) for e in sorted(self.found, key=lambda e: e["start"])
                if e.get("by") == allocate.BY]


class Places(unittest.TestCase):
    def test_a_location_finds_its_place_by_words_without_case_or_accents(self):
        self.assertEqual(allocate.place_of(PLAN, VISIT["location"]).key, "museum")
        self.assertEqual(allocate.place_of(PLAN, CLUB["location"]).key, "cafe")
        self.assertEqual(allocate.place_of(PLAN, "QUAN MAY - BO HO").key, "cafe")

    def test_the_longest_word_wins(self):
        plan = {"agenda": {**AGENDA, "place": {**AGENDA["place"], "shop": {"name": "the shop", "at": [0.1, 0.1], "words": ["gốm shop"]}}}}
        self.assertEqual(allocate.place_of(plan, "Gốm Shop, tầng 2").key, "shop")

    def test_a_word_matches_whole_words_only(self):
        self.assertIsNone(allocate.place_of(PLAN, "Homestay Ven Sông").key)

    def test_a_link_or_nothing_is_no_place(self):
        self.assertIsNone(allocate.place_of(PLAN, "https://meet.google.com/abc-defg-hij"))
        self.assertIsNone(allocate.place_of(PLAN, None))

    def test_an_unknown_place_is_named_by_its_first_part(self):
        found = allocate.place_of(PLAN, "Quán Trà Đá, 3 phố Chợ")
        self.assertEqual((found.key, found.name), (None, "Quán Trà Đá"))


class Travel(unittest.TestCase):
    def place(self, key):
        return allocate.place(PLAN, key)

    def test_a_ride_is_getting_ready_and_the_road_at_its_speed_rounded_up_to_5_minutes(self):
        trip = allocate.travel(PLAN, self.place("home"), self.place("museum"), at(7))
        self.assertEqual((trip.minutes, trip.how), (10, "by bicycle"))
        self.assertAlmostEqual(trip.km, math.radians(0.013) * 6371 * 1.3, places=6)

    def test_a_weekday_rush_hour_is_slower_and_a_weekend_has_none(self):
        home, cafe = self.place("home"), self.place("cafe")
        self.assertEqual(allocate.travel(PLAN, home, cafe, at(8, day=MONDAY)).minutes, 25)
        self.assertEqual(allocate.travel(PLAN, home, cafe, at(8)).minutes, 15)
        self.assertEqual(allocate.travel(PLAN, home, cafe, at(10, day=MONDAY)).minutes, 15)

    def test_a_short_way_is_on_foot(self):
        trip = allocate.travel(PLAN, self.place("home"), self.place("office"), at(9, day=MONDAY))
        self.assertEqual((trip.minutes, trip.how), (10, "on foot"))

    def test_the_same_place_takes_nothing(self):
        self.assertEqual(allocate.travel(PLAN, self.place("home"), self.place("home"), at(9)).minutes, 0)

    def test_an_unknown_place_takes_the_plan_s_guess(self):
        trip = allocate.travel(PLAN, self.place("home"), allocate.Place(None, "Quán Trà Đá"), at(9))
        self.assertEqual((trip.minutes, trip.how, trip.km), (30, "a guess", None))

    def test_the_user_is_at_the_office_in_work_hours_and_home_otherwise(self):
        self.assertEqual(allocate.base(PLAN, at(10, day=MONDAY)).key, "office")
        self.assertEqual(allocate.base(PLAN, at(18, 30, day=MONDAY)).key, "home")
        self.assertEqual(allocate.base(PLAN, at(10)).key, "home")


class Guessing(unittest.TestCase):
    def test_a_kind_gives_its_middle(self):
        guess = allocate.guess_of(PLAN, VISIT["title"], VISIT["location"], 60, [])
        self.assertEqual((guess.key, guess.kind, guess.minutes, guess.low, guess.high), ("museum_visit", "museum_visit", 165, 150, 180))

    def test_no_kind_keeps_the_calendar_s_length_under_the_title_s_first_words(self):
        guess = allocate.guess_of(PLAN, CLUB["title"], CLUB["location"], 120, [])
        self.assertEqual((guess.key, guess.kind, guess.minutes), ("book club", None, 120))

    def test_each_real_length_counts_as_much_as_the_first_guess(self):
        past = [{"key": "museum_visit", "minutes": 180, "done": True}, {"key": "museum_visit", "minutes": 200, "done": False},
                {"key": "other", "minutes": 30, "done": True}]
        guess = allocate.guess_of(PLAN, VISIT["title"], VISIT["location"], 60, past)
        self.assertEqual((guess.minutes, guess.learned), (175, 1))


class Day(unittest.TestCase):
    def test_the_day_of_the_museum(self):
        day = allocate.plan_day(PLAN, [FAIR, VISIT, CLUB, CLUB_TOO, DINNER], [], SATURDAY)
        self.assertEqual([(s.title, s.until.time()) for s in day.stops],
                         [(VISIT["title"], datetime.time(10, 45)), (CLUB["title"], datetime.time(17))])
        self.assertEqual(day.stops[1].others, [CLUB_TOO["title"]])
        self.assertEqual([(leg.origin.key, leg.dest.key, f"{leg.leave:%H:%M}", f"{leg.arrive:%H:%M}") for leg in day.legs],
                         [("home", "museum", "07:50", "08:00"), ("museum", "home", "10:45", "10:55"),
                          ("home", "cafe", "14:45", "15:00"), ("cafe", "home", "17:00", "17:15")])
        self.assertEqual([e["title"] for e in day.fixed], ["Dinner with Ada"])
        self.assertEqual(day.all_day, ["Winter fair"])

    def test_a_short_gap_goes_straight_and_says_how_late(self):
        near = {**CLUB, "start": "2026-12-12T10:50", "end": "2026-12-12T12:00"}
        day = allocate.plan_day(PLAN, [VISIT, near], [], SATURDAY)
        straight = day.legs[1]
        self.assertEqual((straight.origin.key, straight.dest.key, f"{straight.leave:%H:%M}", straight.late), ("museum", "cafe", "10:45", 10))

    def test_what_the_user_said_sets_its_end(self):
        said = [{"event": "visit", "day": "2026-12-12", "until": "2026-12-12T11:30", "done": False, "key": "museum_visit", "minutes": 210}]
        day = allocate.plan_day(PLAN, [VISIT], said, SATURDAY)
        self.assertEqual((day.stops[0].until, day.stops[0].told), (at(11, 30), "long"))
        self.assertEqual(day.legs[1].leave, at(11, 30))

    def test_the_report_walks_the_day(self):
        day = allocate.plan_day(PLAN, [VISIT, CLUB, CLUB_TOO], [], SATURDAY)
        text = allocate.report(day, allocate.differ(day, []))
        self.assertIn("07:50  Leave home for Bảo tàng Gốm: 10 min by bicycle", text)
        self.assertIn("a museum visit, about 2h45 (2h30–3h)", text)
        self.assertIn("Not in the calendar yet", text)


class Blocking(unittest.TestCase):
    def test_blocks_are_the_ways_and_a_stay_whose_length_is_a_guess(self):
        desk = Desk([VISIT, CLUB, CLUB_TOO, DINNER])
        allocate.block(PLAN, desk, SATURDAY)
        self.assertEqual(desk.blocks(), [
            ("Leave for Bảo tàng Gốm", "07:50", "08:00"), ("At Bảo tàng Gốm", "08:00", "10:45"),
            ("Leave for home", "10:45", "10:55"), ("Leave for Quán Mây", "14:45", "15:00"), ("Leave for home", "17:00", "17:15")])
        leave = next(e for e in desk.found if e["title"] == "Leave for Bảo tàng Gốm")
        self.assertEqual((leave["remind"], leave["location"]), ([10, 0], VISIT["location"]))
        self.assertIn(VISIT["title"], leave["description"])

    def test_blocking_again_changes_nothing_and_leaves_other_events_alone(self):
        desk = Desk([VISIT, CLUB, DINNER])
        allocate.block(PLAN, desk, SATURDAY)
        desk.sent.clear()
        self.assertEqual(allocate.block(PLAN, desk, SATURDAY), [])
        self.assertEqual(desk.sent, [])

    def test_a_block_no_longer_wanted_goes(self):
        desk = Desk([VISIT, CLUB])
        allocate.block(PLAN, desk, SATURDAY)
        desk.found.remove(CLUB)
        allocate.block(PLAN, desk, SATURDAY)
        self.assertEqual([t for t, _, _ in desk.blocks()], ["Leave for Bảo tàng Gốm", "At Bảo tàng Gốm", "Leave for home"])


class Long(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.outings = Path(folder.name) / "keeper.db"
        self.desk = Desk([VISIT, CLUB, DINNER])

    def long(self, amount, now=at(10, 40)):
        return allocate.long(PLAN, self.desk, self.outings, "bảo tàng", amount, SATURDAY, now)

    def test_running_long_moves_the_way_home_and_says_what_comes_next(self):
        allocate.block(PLAN, self.desk, SATURDAY)
        text = self.long("11:30")
        self.assertIn(("At Bảo tàng Gốm", "08:00", "11:30"), self.desk.blocks())
        self.assertIn(("Leave for home", "11:30", "11:40"), self.desk.blocks())
        self.assertIn("till about 11:30, 45 min past the plan", text)
        self.assertIn("Leave for home: 11:30, was 10:45", text)
        self.assertIn("Next: Book club #12: Rivers and maps at 15:00; leave home at 14:45.", text)

    def test_more_minutes_count_from_the_planned_end_and_none_means_half_an_hour_from_now(self):
        self.long("45m")
        self.assertEqual(allocate.load(self.outings)[-1]["until"], "2026-12-12T11:30")
        self.long(None, now=at(11, 40))
        self.assertEqual(allocate.load(self.outings)[-1]["until"], "2026-12-12T12:10")

    def test_without_blocks_it_only_tells(self):
        text = self.long("11:30")
        self.assertEqual(self.desk.sent, [])
        self.assertIn("Not in the calendar", text)

    def test_it_names_what_it_runs_into(self):
        self.desk.held["DESK-1"] = {"id": "DESK-1", "title": "Call the bank", "why": "", "due": "2026-12-12T11:00", "state": "backlog"}
        text = self.long("14:55")
        self.assertIn("Call the bank, due at 11:00", text)
        self.assertIn("you reach Book club #12: Rivers and maps at 15:10, 10 min late", text)

    def test_an_unknown_event_says_what_the_day_has(self):
        with self.assertRaisesRegex(ValueError, "Book club"):
            allocate.long(PLAN, self.desk, self.outings, "opera", "10:30", SATURDAY, at(9))


class Done(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.outings = Path(folder.name) / "keeper.db"
        self.desk = Desk([VISIT, CLUB])

    def test_a_real_end_is_learned_and_corrects_the_next_guess(self):
        text = allocate.done(PLAN, self.desk, self.outings, "bảo tàng", "11:00", SATURDAY, at(11, 5))
        self.assertEqual(allocate.load(self.outings)[-1]["minutes"], 180)
        self.assertIn("took 3h", text)
        self.assertIn("a museum visit is now guessed at 2h55, from 1 past one", text)
        nextyear = {**VISIT, "id": "visit27", "start": "2027-12-11T08:00", "end": "2027-12-11T09:00"}
        day = allocate.plan_day(PLAN, [nextyear], allocate.load(self.outings), datetime.date(2027, 12, 11))
        self.assertEqual(day.stops[0].guess.minutes, 175)

    def test_a_length_counts_from_its_start(self):
        allocate.done(PLAN, self.desk, self.outings, "club", "2h30", SATURDAY, at(18))
        row = allocate.load(self.outings)[-1]
        self.assertEqual((row["until"], row["minutes"], row["key"]), ("2026-12-12T17:30", 150, "book club"))


if __name__ == "__main__":
    unittest.main()
