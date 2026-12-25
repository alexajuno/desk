import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import agenda

CLUB = {"id": "a", "calendar": "primary", "title": "Book club #12", "start": "2026-12-20T09:00", "end": "2026-12-20T11:00",
          "allDay": False, "busy": True, "location": "Cafe", "description": "", "link": "", "added": None, "by": None}
STANDUP = {**CLUB, "id": "b", "title": "Standup", "start": "2026-12-20T11:00", "end": "2026-12-20T12:00"}
HOLIDAY = {**CLUB, "id": "c", "calendar": "Holidays", "title": "Holiday", "start": "2026-12-20", "end": "2026-12-20",
           "allDay": True, "busy": False}


def held(*found, path=None):
    folder = tempfile.TemporaryDirectory()
    path = Path(folder.name) / "keeper.db"
    for e in found:
        agenda.keep(e, path)
    return folder, path


class Reading(unittest.TestCase):
    def read(self, *found, start=datetime.date(2026, 12, 20), days=1):
        folder, path = held(*found)
        self.addCleanup(folder.cleanup)
        return agenda.events(start, days, path)

    def test_events_overlapping_the_window_come_back_in_desk_s_shape_by_start(self):
        late = {**CLUB, "id": "z", "start": "2026-12-21T09:00", "end": "2026-12-21T10:00"}
        before = {**CLUB, "id": "y", "start": "2026-12-18T09:00", "end": "2026-12-18T10:00"}
        found, note = self.read(STANDUP, late, CLUB, before, days=2)
        self.assertEqual((found, note), ([CLUB, STANDUP, late], None))

    def test_an_event_running_into_the_window_counts_and_one_ending_at_its_start_does_not(self):
        night = {**CLUB, "id": "n", "start": "2026-12-19T22:00", "end": "2026-12-20T00:00"}
        over = {**CLUB, "id": "o", "start": "2026-12-19T23:00", "end": "2026-12-20T01:00"}
        self.assertEqual(self.read(night, over)[0], [over])

    def test_an_all_day_event_covers_its_whole_last_day(self):
        self.assertEqual(self.read(HOLIDAY, start=datetime.date(2026, 12, 20))[0], [HOLIDAY])
        self.assertEqual(self.read(HOLIDAY, start=datetime.date(2026, 12, 21))[0], [])

    def test_no_calendar_yet_gives_no_events_and_a_reason_and_an_empty_one_no_reason(self):
        self.assertEqual(self.read(), ([], "no calendar has come from the hub yet"))
        folder, path = held(CLUB)
        self.addCleanup(folder.cleanup)
        agenda.drop("a", path)
        self.assertEqual(agenda.events(datetime.date(2026, 12, 20), 1, path), ([], None))

    def test_a_time_that_cannot_be_read_gives_no_events_and_a_reason(self):
        found, note = self.read({**CLUB, "start": "soon"})
        self.assertEqual(found, [])
        self.assertIn("not as expected", note)


if __name__ == "__main__":
    unittest.main()
