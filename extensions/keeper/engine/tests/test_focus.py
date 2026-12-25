import unittest

from ledger import focus
from ledger.hours import Piece
from ledger.kinds import Sort

M = 60


def piece(start, end, use="labour", app="desk", device="laptop"):
    return Piece(device, start * M, end * M, Sort(app, app, use))


class Focus(unittest.TestCase):
    def look(self, *pieces):
        on, off = focus.split(pieces)
        found = focus.stretches(on, off)
        return [(a // M, b // M) for a, b in found], focus.pauses(found, off)

    def test_a_glance_away_does_not_end_a_stretch_and_two_minutes_do(self):
        self.assertEqual(self.look(piece(0, 20), piece(20, 21, "leisure", "YouTube"), piece(21, 60))[0], [(0, 60)])
        self.assertEqual(self.look(piece(0, 30), piece(30, 33, "leisure", "YouTube"), piece(33, 60))[0], [(0, 30), (33, 60)])

    def test_less_than_twenty_five_minutes_is_no_focus(self):
        self.assertEqual(self.look(piece(0, 24))[0], [])

    def test_work_and_investment_are_one_stretch(self):
        self.assertEqual(self.look(piece(0, 20), piece(22, 45, "investment"))[0], [(0, 45)])

    def test_the_phone_in_hand_cuts_a_window_left_open(self):
        self.assertEqual(self.look(piece(0, 90), piece(30, 40, "leisure", "YouTube", "phone"))[0], [(0, 30), (40, 90)])

    def test_what_came_between_two_stretches_took_you_away_for_as_long_as_it_ran(self):
        _, (pulled, rests) = self.look(piece(0, 30), piece(30, 34, "leisure", "Chess"), piece(34, 50, "leisure", "YouTube"), piece(60, 90))
        self.assertEqual([(p.name, p.use, p.seconds // M) for p in pulled], [("YouTube", "leisure", 20)])
        self.assertEqual(rests, [])

    def test_nothing_on_either_screen_is_a_break_unless_it_ends_the_day(self):
        _, (pulled, rests) = self.look(piece(0, 30), piece(60, 90), piece(300, 330))
        self.assertEqual(([(r.start // M, r.seconds // M) for r in rests], pulled), ([(30, 30)], []))

    def test_an_hours_share_is_what_fell_in_it(self):
        self.assertEqual({at // 3600: s // M for at, s in focus.by_hour([(50 * M, 130 * M)]).items()}, {0: 10, 1: 60, 2: 10})


if __name__ == "__main__":
    unittest.main()
