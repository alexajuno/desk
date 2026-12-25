import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import kinds, store, told
from ledger.days import LAPTOP, PHONE, Span, Store
from ledger.hours import Hours
from ledger.row import by

SUBJECTS = {"work": {"kind": "labour", "folders": ["projects/shop"]}, "general": {"kind": "investment", "folders": ["projects/compiler"]},
            "tools": {"kind": "investment", "folders": ["projects/desk", ".config"]}, "talk": {"kind": "leisure", "folders": ["~"]}}
RULES = {"work": r"\bSHOP-\d+", "words": {"general": "parsers"}, "phone_skip": ["launcher"], "phone": {"fb": ["Films", "leisure"], "slack": ["Slack", "labour"]},
         "window": [{"title": "youtube", "name": "YouTube", "use": "leisure"}, {"title": "github", "name": "GitHub"},
                    {"title": r"\bdocs\b", "name": "Reading", "use": "investment", "subject": "general"}]}
SORTER = kinds.Kinds(RULES, SUBJECTS, {"Faster checkout": "~/projects/shop/api", "Loops for the compiler": "~/projects/compiler", "Weekend": "~"})
DAY = datetime.date(2026, 12, 21)


def at(hour, minute=0, day=21):
    return datetime.datetime(2026, 12, day, hour, minute)


def ts(*when, **given):
    return int(at(*when, **given).timestamp())


class Kinds(unittest.TestCase):
    def sort(self, app, title):
        s = SORTER.window(app, title)
        return s.name, s.use, s.subject

    def test_a_chat_in_desk_counts_under_its_issues_folder(self):
        self.assertEqual(self.sort("chrome", "Chats · Faster checkout · desk"), ("Faster checkout", "labour", "work"))
        self.assertEqual(self.sort("chrome", "Loops for the compiler · desk"), ("Loops for the compiler", "investment", "general"))
        self.assertEqual(self.sort("chrome", "Weekend · desk"), ("Weekend", None, ""))

    def test_a_tickets_key_or_a_topics_words_win_over_the_folder(self):
        self.assertEqual(self.sort("chrome", "SHOP-12 slow page · desk")[1:], ("labour", "work"))
        self.assertEqual(self.sort("chrome", "Learn parsers · desk")[1:], ("investment", "general"))
        self.assertEqual(self.sort("chrome", "SHOP-12 by me · Pull request · GitHub")[1:], ("labour", "work"))
        self.assertEqual(self.sort("chrome", "SHOP-12 review - YouTube")[1:], ("leisure", ""))

    def test_a_terminals_shortened_path_is_spelled_out(self):
        for path, found in (("~/projects/desk/apps", "tools"), ("~/p/desk", "tools"), ("~/p/c/store", "general"), ("~/Music", ""), ("~/.c/nvim", "tools")):
            self.assertEqual(SORTER.window("kitty", f"nvim {path}").subject, found, path)

    def test_a_site_no_rule_knows_is_leisure(self):
        self.assertEqual(self.sort("chrome", "Cats"), ("Other sites", "leisure", ""))


class Day(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "keeper.db"
        store.make(self.path)
        db = store.opened(self.path)
        self.addCleanup(db.close)
        self.store = Store(db)

    def put(self, device, start, end, app, title=""):
        a, b = int(start.timestamp()), int(end.timestamp())
        self.store.put([Span(device, a, b - a, app, title)])
        self.store.touched(device, range(a, b + 1, 600))

    def hours(self, now=at(23), first=DAY):
        return Hours(self.store, SORTER, told.load(self.path), first, int(now.timestamp()))

    def uses(self, **given):
        return {use: round(seconds / 60) for use, seconds in by(self.hours(**given).rows(), lambda r: r.use).items()}

    def test_an_hour_on_both_screens_counts_once_for_the_one_used_more(self):
        self.put(LAPTOP, at(9), at(10), "chrome", "Faster checkout · desk")
        self.put(PHONE, at(9, 20), at(9, 21), "fb")
        self.assertEqual(self.uses(), {"labour": 60})

    def test_a_window_that_says_nothing_takes_the_use_around_it(self):
        self.put(LAPTOP, at(9), at(9, 30), "chrome", "Faster checkout · desk")
        self.put(LAPTOP, at(9, 30), at(9, 40), "chrome", "Pull requests - GitHub")
        self.assertEqual(self.uses(), {"labour": 40})

    def test_told_hours_replace_what_the_screens_said_and_keep_the_rest(self):
        self.put(PHONE, at(14), at(17), "fb")
        told.spent(self.path, at(22), at(14, 30), at(16, 30), "investment", "a course", "general")
        self.assertEqual(self.uses(), {"investment": 120, "leisure": 60})

    def test_an_app_counted_as_another_use_changes_the_past_too_until_undone(self):
        self.put(PHONE, at(14), at(15), "fb")
        told.count(self.path, at(22), "films", "investment", "general")
        self.assertEqual(self.uses(), {"investment": 60})
        told.undo(self.path, at(22))
        self.assertEqual(self.uses(), {"leisure": 60})

    def test_an_app_can_count_as_another_use_for_some_hours_only(self):
        self.put(PHONE, at(14), at(15), "fb")
        self.put(PHONE, at(18), at(19), "fb")
        told.count(self.path, at(22), "Films", "labour", start=at(17), end=at(20))
        self.assertEqual(self.uses(), {"leisure": 60, "labour": 60})

    def test_the_longest_silence_of_the_night_is_sleep_of_the_day_it_ends(self):
        self.put(PHONE, at(22, day=20), at(23, 40, day=20), "fb")
        self.put(PHONE, at(6, 40), at(7), "fb")
        nights = self.hours().nights
        self.assertEqual([(n.day, n.start, n.end, n.guess) for n in nights], [(DAY, ts(23, 40, day=20), ts(6, 40), False)])

    def test_a_night_the_phone_was_not_read_for_is_a_guess(self):
        self.put(LAPTOP, at(22, day=20), at(23, day=20), "chrome", "Cats")
        self.put(LAPTOP, at(9), at(10), "chrome", "Cats")
        self.assertTrue(self.hours().nights[0].guess)

    def test_told_sleep_wins_over_the_silence(self):
        self.put(PHONE, at(22, day=20), at(23, day=20), "fb")
        self.put(PHONE, at(9), at(10), "fb")
        told.spent(self.path, at(22), at(23, 30, day=20), at(6, 30), "sleep", "slept")
        self.assertEqual([(n.start, n.end) for n in self.hours().nights], [(ts(23, 30, day=20), ts(6, 30))])

    def test_after_midnight_still_belongs_to_the_evening(self):
        self.put(PHONE, at(0, 30, day=22), at(1, day=22), "fb")
        self.assertEqual([r.day for r in self.hours(now=at(2, day=22)).rows()][:1], [DAY])


if __name__ == "__main__":
    unittest.main()
