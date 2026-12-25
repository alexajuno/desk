import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import days, store
from ledger.days import LAPTOP, PHONE, Span, Store


class Kept(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "keeper.db"
        store.make(path)
        db = store.opened(path)
        self.addCleanup(db.close)
        self.store = Store(db)

    def all(self):
        return [(s.start, s.seconds, s.app) for s in self.store.between(0, 10**12)]


class LeftOn(Kept):
    HOUR = 3600

    def test_a_film_counts_and_a_night_left_on_does_not(self):
        film, night = Span(PHONE, 0, 2 * self.HOUR, "video"), Span(PHONE, 2 * self.HOUR, 9 * self.HOUR, "video")
        touches = [0, 2 * self.HOUR, 2 * self.HOUR + 600, 11 * self.HOUR]
        self.assertEqual([(s.start, s.seconds) for s in days.in_use([film, night], touches, 12 * self.HOUR)],
                         [(0, 2 * self.HOUR), (2 * self.HOUR, 600)])

    def test_a_stretch_still_open_with_nobody_there_is_cut_at_the_last_touch(self):
        left = Span(LAPTOP, 0, 8 * self.HOUR, "chrome")
        self.assertEqual([(s.start, s.seconds) for s in days.in_use([left], [0, 900], 8 * self.HOUR)], [(0, 900)])

    def test_one_device_left_on_does_not_cut_the_other(self):
        self.store.put([Span(LAPTOP, 0, 8 * self.HOUR, "chrome"), Span(PHONE, 0, self.HOUR, "fb")])
        self.store.touched(LAPTOP, [0])
        self.store.touched(PHONE, [0, self.HOUR])
        self.assertEqual([(s.device, s.seconds) for s in days.used(self.store, 0, 9 * self.HOUR, 9 * self.HOUR)], [(PHONE, self.HOUR)])


if __name__ == "__main__":
    unittest.main()
