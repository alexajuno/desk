import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from decisions import allocation, capital, tonight
from ledger import picks
from ledger.hours import Night, midnight
from ledger.picks import Pick
from ledger.row import TIME, Row

DAY = datetime.date
PLAN = {"start": "2027-01", "end": "2027-12", "save_on_payday": 5_000_000, "income": {"salary": 30_000_000}, "spend": {"room": 12_000_000},
        "move": [{"name": "lead role", "from": "2027-08", "income": {"salary": 38_000_000}}],
        "time": {"subject": {"work": {"kind": "labour", "hours": 40}, "general": {"kind": "investment", "hours": 6}, "tools": {"kind": "investment", "hours": 3},
                             "job_search": {"kind": "investment", "hours": 2}, "sleep": {"kind": "sleep", "hours": 49}, "chess": {"kind": "leisure", "hours": 4}}}}


def night(day, slept_at, woke_at, guess=False):
    return Night(DAY(2026, 12, day), midnight(DAY(2026, 12, day), slept_at), midnight(DAY(2026, 12, day), woke_at), guess)


class Hours:
    def __init__(self, nights, awake=()):
        self.nights, self.awake = nights, list(awake)


def at(day, hour, minute=0):
    return datetime.datetime(2026, 12, day, hour, minute)


class Tonight(unittest.TestCase):
    nights = [night(19, 80, 510), night(20, 40, 510), night(21, -10, 350), night(22, 45, 350)]

    def weigh(self, now, events=(), nights=None):
        return tonight.weigh(PLAN, Hours(self.nights if nights is None else nights), list(events), now)

    def test_it_asks_half_an_hour_before_the_stop_that_keeps_the_sleep_planned(self):
        self.assertIsNone(self.weigh(at(22, 22, 29)))
        choice = self.weigh(at(22, 22, 30))
        self.assertEqual(choice.title, "Stop at 23:00 tonight")
        self.assertIn("gives you 6h 50m of sleep. Last night you stopped at 0:45 and got 5h 5m.", choice.why)
        self.assertEqual(choice.data["quiet_until"], midnight(DAY(2026, 12, 23), 350))

    def test_a_later_morning_leaves_a_later_stop(self):
        self.assertIsNone(self.weigh(at(25, 23)))
        self.assertEqual(self.weigh(datetime.datetime(2026, 12, 26, 0, 15)).title, "Stop at 0:30 tonight")

    def test_it_stays_silent_on_a_night_out(self):
        out = {"start": "2026-12-22T19:00", "end": "2026-12-22T22:45", "location": "a bar"}
        self.assertIsNone(self.weigh(at(22, 22, 30), [out]))
        self.assertIsNotNone(self.weigh(at(22, 22, 30), [{**out, "location": ""}]))

    def test_with_no_night_seen_it_says_nothing(self):
        self.assertIsNone(self.weigh(at(22, 23), nights=[]))

    def test_what_was_really_done_is_read_from_the_next_night(self):
        self.assertEqual(tonight.outcome(Pick(1, "tonight", "2026-12-21", "", ""), self.nights), {"stopped": 1485, "slept": 305})


def spent(day, minutes, use, name, subject=""):
    when = at(day, 12)
    return Row(TIME, when.date(), when, minutes * 60, use, name, subject=subject)


class Allocation(unittest.TestCase):
    rows = [spent(21, 41 * 60, "sleep", "Sleep"), spent(22, 760, "leisure", "YouTube"), spent(23, 160, "leisure", "Chess", "chess"),
            spent(23, 360, "investment", "desk", "general"), spent(23, 120, "investment", "desk", "job_search")]

    def test_it_comes_up_on_sunday_evening_and_stays_a_day(self):
        self.assertIsNone(allocation.week_of(at(27, 19)))
        self.assertEqual(allocation.week_of(at(27, 20)), DAY(2026, 12, 21))
        self.assertEqual(allocation.week_of(at(28, 9)), DAY(2026, 12, 21))
        self.assertIsNone(allocation.week_of(at(30, 9)))

    def test_it_moves_hours_from_the_biggest_overrun_to_the_sleep_that_was_short(self):
        choice = allocation.weigh(PLAN, self.rows, [], at(27, 20))
        self.assertEqual(choice.title, "Move 8h from YouTube to sleep next week")
        self.assertEqual((choice.data["limit"], choice.data["week"]), (280, "2026-12-28"))

    def test_with_sleep_paid_the_general_hours_come_next(self):
        rows = [spent(21, 49 * 60, "sleep", "Sleep"), spent(22, 20 * 60, "investment", "desk", "tools"), spent(23, 120, "investment", "x", "job_search")]
        self.assertEqual(allocation.weigh(PLAN, rows, [], at(27, 20)).title, "Move 6h from tools to general next week")

    def test_a_week_on_budget_has_nothing_to_move(self):
        self.assertIsNone(allocation.weigh(PLAN, [spent(21, 49 * 60, "sleep", "Sleep"), *self.rows[2:]], [], at(27, 20)))

    def test_it_says_how_the_last_cap_went(self):
        last = Pick(1, "allocation", "2026-12-20", "", "", {"from": "YouTube", "to": "sleep", "hours": 4, "limit": 300, "week": "2026-12-21"}, "accept")
        self.assertIn("You had capped YouTube at 5h, and it took 12h 40m.", allocation.weigh(PLAN, self.rows, [last], at(27, 20)).why)


class Capital(unittest.TestCase):
    def tried(self, count, reached):
        return [capital.Sent(str(i), DAY(2026, 12, 1), i < reached) for i in range(count)]

    def title(self, tried, rows=()):
        return capital.weigh(PLAN, [], list(rows), tried, at(31, 18)).title

    def test_many_applications_and_few_rounds_point_at_the_cv(self):
        choice = capital.weigh(PLAN, [{"month": "2026-12", "savings": 30_000_000}], [], self.tried(45, 3), at(31, 18))
        self.assertIn("on the CV, not on sending more", choice.title)
        self.assertEqual(choice.why, "Savings hold 2.5 months of your spending. 45 applications in 90 days, 3 reached a round, so the first round is "
                                     "where it stops. The next step is the lead role, 8 months away.")

    def test_then_the_general_hours_then_more_applications_then_interviews(self):
        self.assertIn("general skills", self.title(self.tried(30, 6), [spent(1, 60, "investment", "x", "general")]))
        self.assertIn("applications a week", self.title(self.tried(3, 0)))
        self.assertIn("interviews", self.title(self.tried(30, 6)))

    def test_the_general_hours_say_what_they_are_for_in_the_plans_own_words(self):
        rows = [spent(1, 60, "investment", "x", "general")]
        for given, said in (({}, "They got 14m a week this month."), ({"for": "skills"}, "They got 14m a week this month. They are for skills."),
                            ({"for": "skills", "why": "those raise your pay"}, "They got 14m a week this month, and those raise your pay.")):
            subjects = PLAN["time"]["subject"]
            plan = {**PLAN, "time": {"subject": {**subjects, "general": {**subjects["general"], **given}}}}
            self.assertEqual(capital.focus_of(plan, capital.general_week(plan, rows, at(31, 18)), self.tried(30, 6), "2027-01")[2], said)

    def test_the_log_of_applications_is_read_with_who_answered(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "applied.md"
            path.write_text("| Company | Role | Sent | State now | Next |\n|---|---|---|---|---|\n| A | Dev | 2026-12-01 09:00 | Sent | none |\n"
                            "| B | Dev | 2026-12-02 | Take-home done | none |\n")
            self.assertEqual([(s.company, s.reached) for s in capital.sent(path)], [("A", False), ("B", True)])


class Picks(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "keeper.db"

    def show(self, day, why="w"):
        return picks.show(self.path, picks.TONIGHT, f"2026-12-{day:02d}", "Stop", why)

    def test_a_decision_shown_twice_is_kept_once_with_its_first_words(self):
        self.show(22)
        self.assertEqual((self.show(22, "other").why, len(picks.load(self.path))), ("w", 1))

    def test_the_answer_is_kept_and_can_be_taken_back(self):
        pick = self.show(22)
        picks.answer(self.path, pick.id, "accept", at(22, 22, 31))
        self.assertEqual((picks.load(self.path)[0].said, picks.load(self.path)[0].at), ("accept", "2026-12-22 22:31"))
        picks.answer(self.path, pick.id, None, at(22, 22, 32))
        self.assertIsNone(picks.load(self.path)[0].said)

    def test_fourteen_evenings_with_no_yes_are_ignored(self):
        for day in range(1, 14):
            self.show(day)
        self.assertFalse(picks.ignored(picks.load(self.path), picks.TONIGHT))
        last = self.show(14)
        self.assertTrue(picks.ignored(picks.load(self.path), picks.TONIGHT))
        picks.answer(self.path, last.id, "accept", at(14, 23))
        self.assertFalse(picks.ignored(picks.load(self.path), picks.TONIGHT))


if __name__ == "__main__":
    unittest.main()
