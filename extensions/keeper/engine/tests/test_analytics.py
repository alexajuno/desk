import datetime
import unittest

from ledger.days import LAPTOP, PHONE
from test_page import Seen

NOW = datetime.datetime(2026, 12, 23, 22, 0)


class Analytics(Seen):
    def look(self, span="week", on=None, now=NOW):
        return self.pages().analytics(span, on, now)

    def on(self, day, hour, minutes, title="WORK-1 release - Google Chrome", device=LAPTOP, app="chrome", minute=0):
        self.used(datetime.datetime(2026, 12, day, hour, minute), minutes, device, app, title)

    def use(self, found, use):
        return next(u for u in found["uses"] if u["use"] == use)

    def test_a_week_has_its_days_its_uses_and_their_plan(self):
        self.on(21, 9, 60)
        found = self.look()
        self.assertEqual([d["total"]["labour"] for d in found["days"]], [60, 0, 0, 0, 0, 0, 0])
        self.assertEqual(self.use(found, "labour")["minutes"], 60)
        self.assertEqual([p["name"] for p in self.use(found, "investment")["parts"]][:3], ["general", "tools", "job search"])
        with self.assertRaisesRegex(ValueError, "no span here"):
            self.look("day")

    def test_planned_hours_follow_the_length_of_the_month(self):
        self.assertEqual([self.use(self.look(span), "sleep")["of"] for span in ("week", "month")], [49 * 60, 31 * 7 * 60])

    def test_the_week_before_is_counted_only_to_the_same_moment(self):
        self.on(13, 9, 5)
        self.on(13, 9, 5, device=PHONE, app="com.Slack", title="")
        self.on(14, 9, 120)
        self.on(18, 9, 240)
        self.on(21, 9, 60)
        self.on(23, 21, 30, device=PHONE, app="com.google.android.youtube", title="")
        found = self.look()
        self.assertEqual((self.use(found, "labour")["minutes"], self.use(found, "labour")["was"]), (60, 120))
        self.assertEqual((found["focus"]["minutes"], found["focus"]["was"], found["phone"]), (60, 120, None))

    def test_a_week_before_that_was_not_recorded_whole_is_not_compared(self):
        self.on(16, 9, 120)
        self.on(21, 9, 60)
        found = self.look()
        self.assertEqual((self.use(found, "labour")["was"], found["focus"]["was"], found["since"]), (None, None, None))
        self.assertEqual(self.look("month")["since"], "2026-12-16")

    def test_a_phone_not_read_for_a_day_says_since_when(self):
        self.on(21, 9, 30, device=PHONE, app="com.Slack", title="")
        self.assertEqual(self.look()["phone"], "2026-12-21T09:00")
        self.assertIsNone(self.look(on=datetime.date(2026, 12, 14))["phone"])

    def test_the_best_hours_are_the_ones_beside_the_best(self):
        for day in (21, 22, 23):
            self.on(day, 9, 120)
            self.on(day, 15, 30)
        focus = self.look()["focus"]
        self.assertEqual((focus["best"]["from"], focus["best"]["to"], focus["best"]["share"]), (9, 11, 80))
        self.assertEqual((focus["count"], focus["usual"], focus["longest"]), (6, 75, {"minutes": 120, "at": "2026-12-21T09:00"}))

    def test_what_pulled_away_is_counted_and_a_break_is_not(self):
        self.on(21, 9, 30)
        self.on(21, 9, 15, "cats - YouTube", minute=30)
        self.on(21, 9, 45, minute=45)
        self.on(21, 11, 60)
        focus = self.look()["focus"]
        self.assertEqual([(p["name"], p["times"], p["minutes"]) for p in focus["pulls"]], [("YouTube", 1, 15)])
        self.assertEqual(focus["breaks"], {"count": 1, "usual": 30})

    def test_a_week_still_to_come_is_empty(self):
        found = self.look(on=datetime.date(2027, 1, 4))
        self.assertEqual((len(found["days"]), found["focus"], found["apps"]), (7, None, []))


if __name__ == "__main__":
    unittest.main()
