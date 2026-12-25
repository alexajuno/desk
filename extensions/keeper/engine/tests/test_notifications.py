import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ledger import diary as diaries
from ledger import notifications
from ledger.notifications import Notification

FOOD = "0|com.example.meals|1|null|1"
CHAT = "0|com.example.chat|1|null|2"

RULES = {"com.example.meals": {"name": "MealBox", "placed": r"^\d{1,2}:\d{2} - \d{1,2}:\d{2}$", "arrived": "Your order has arrived",
                             "under_way": "^Rider is heading|has been picked up"}}
HERE = "Order A1 - Your order has arrived. Please meet the rider at the door."
SHOP = "Order at Bếp Xanh - Cơm Rang & Cơm Gà"
ARRIVAL = "0|com.example.meals|0|null|1"
PLAN = {"bank": {"feed": "Blue Bank"}, "notifications": {"apps": ["com.example.meals"], "order": RULES}}
LATER = "0|com.example.meals|2|null|1"


def seen(at, text, key=FOOD, gone=False, title="MealBox"):
    return Notification(f"2026-12-11 {at}:00", "com.example.meals", key, title, text, gone)


class Desk:
    def __init__(self):
        self.filed = []

    def file(self, title, why, due):
        self.filed.append((title, why, due))


class Orders(unittest.TestCase):
    def found(self, *notes):
        return [(o.placed.at[11:16], o.arrived.at[11:16] if o.arrived else None) for o in notifications.orders(RULES, notes)]

    def test_an_order_starts_with_its_delivery_window_and_ends_when_the_food_is_here(self):
        self.assertEqual(self.found(seen("11:30", "12:20 - 12:30"), seen("11:50", "12:25 - 12:35"),
                                    seen("12:15", HERE, key=ARRIVAL, title=SHOP)), [("11:30", "12:15")])

    def test_a_new_window_after_the_food_came_is_a_new_order(self):
        self.assertEqual(self.found(seen("11:30", "12:20 - 12:30"), seen("12:25", HERE, key=ARRIVAL, title=SHOP),
                                    seen("18:00", "18:40 - 18:50")), [("11:30", "12:25"), ("18:00", None)])

    def test_a_removed_window_ends_the_order(self):
        self.assertEqual(self.found(seen("11:30", "12:20 - 12:30"), seen("12:50", "12:20 - 12:30", gone=True),
                                    seen("13:10", "13:45 - 13:55")), [("11:30", None), ("13:10", None)])

    def test_food_is_here_from_another_notification_goes_to_the_oldest_order_waiting(self):
        self.assertEqual(self.found(seen("11:30", "12:20 - 12:30"), seen("11:40", "12:40 - 12:50", key=LATER),
                                    seen("12:25", HERE, key=ARRIVAL, title=SHOP)),
                         [("11:30", "12:25"), ("11:40", None)])

    def test_an_order_unheard_of_for_hours_is_not_waiting_any_more(self):
        self.assertEqual(self.found(seen("08:00", "08:40 - 08:50"), seen("12:05", HERE, key=ARRIVAL, title=SHOP)),
                         [("08:00", None), ("12:05", "12:05")])

    def test_an_order_first_heard_of_on_its_way_is_an_order(self):
        self.assertEqual(self.found(seen("18:10", "Your order is on its way to you soon.", title="Your order has been picked up!"),
                                    seen("18:20", HERE, key=ARRIVAL, title=SHOP)), [("18:10", "18:20")])

    def test_an_arrival_told_twice_is_one_order(self):
        self.assertEqual(self.found(seen("18:20", HERE, key=ARRIVAL, title=SHOP), seen("18:25", HERE, key=CHAT, title=SHOP)), [("18:20", "18:20")])

    def test_another_apps_words_and_promotions_are_not_orders(self):
        self.assertEqual(self.found(seen("10:00", "Giảm 0đ hôm nay!"),
                                    Notification("2026-12-11 10:01:00", "com.example.chat", CHAT, "a", "12:20 - 12:30")), [])


class Heard(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.diary = Path(folder.name) / "keeper.db"
        self.desk = Desk()
        self.notes = []

    def ask(self, at, price=96_500, say="yes"):
        diaries.record(self.diary, datetime.datetime.fromisoformat(f"2026-12-11 {at}:00"), what="cơm rang x2", price=price,
                      line="food", say=say, why="", portions=2)

    def hear(self, n):
        self.notes.append(n)
        notifications.heard(PLAN, self.notes, n, self.diary, self.desk, datetime.datetime.fromisoformat(n.at))

    def test_an_order_after_a_yes_is_left_as_asked(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.assertEqual([a.say for a in diaries.load(self.diary)], ["yes"])

    def test_an_order_with_no_yes_before_it_counts_as_one_portion(self):
        self.ask("11:25", say="no")
        self.hear(seen("11:30", "12:20 - 12:30"))
        last = diaries.load(self.diary)[-1]
        self.assertEqual((last.say, last.line, last.portions, last.bought, last.at), ("unasked", "food", 1, True, "2026-12-11 11:30:00"))

    def test_one_yes_covers_one_order(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("11:35", "12:40 - 12:50", key=LATER))
        self.assertEqual([a.say for a in diaries.load(self.diary)], ["yes", "unasked"])

    def test_a_yes_from_hours_before_does_not_cover_an_order(self):
        self.ask("08:45")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.assertEqual(diaries.load(self.diary)[-1].say, "unasked")

    def test_a_yes_two_hours_before_covers_an_order_first_heard_of_on_its_way(self):
        self.ask("16:15")
        self.hear(seen("18:10", "Your order is on its way to you soon.", title="Your order has been picked up!"))
        self.assertEqual([a.say for a in diaries.load(self.diary)], ["yes"])

    def test_food_here_files_an_issue_to_pay_the_driver_what_was_asked(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("12:25", HERE, key=ARRIVAL, title=SHOP))
        self.assertEqual(self.desk.filed, [("Pay the driver 96.500đ from Blue Bank",
                                            "MealBox says the food ordered at 11:30 is here. The keeper counts the week from Blue Bank.",
                                            "2026-12-11T12:25")])

    def test_food_here_from_an_unasked_order_files_one_with_no_price(self):
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("12:25", HERE, key=ARRIVAL, title=SHOP))
        self.assertEqual([title for title, _, _ in self.desk.filed], ["Pay the driver from Blue Bank"])

    def test_the_window_saying_it_arrived_after_the_arrival_files_nothing_more(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("12:15", HERE, key=ARRIVAL, title=SHOP))
        self.hear(seen("12:20", "Your order has arrived! Tell us how it was.",
                       title="Time to eat"))
        self.assertEqual(len(self.desk.filed), 1)

    def test_the_window_saying_it_arrived_is_enough_alone(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("12:20", "Your order has arrived! Tell us how it was.", title="Time to eat"))
        self.assertEqual([due for _, _, due in self.desk.filed], ["2026-12-11T12:20"])

    def test_an_update_of_the_window_files_nothing(self):
        self.ask("11:25")
        self.hear(seen("11:30", "12:20 - 12:30"))
        self.hear(seen("11:45", "12:25 - 12:35"))
        self.assertEqual((self.desk.filed, len(diaries.load(self.diary))), ([], 1))


if __name__ == "__main__":
    unittest.main()
