import datetime
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from budget import plan as planner
from budget import prices
from budget import tokens

HOME = str(Path.home())
RATES = {"claude-opus-5-5": [4, 20, 0.2], "claude-sonnet-5-5": [2, 10, 0.2], "fable": [10, 50, 0.25],
         "opus": [5, 25, 0.5], "sonnet": [3, 15, 0.3]}
BOOK = prices.Book(
    {"usd": prices.Part("usd", "", "2026-12-10", amount=24_000), "vat": prices.Part("vat", "", "2026-12-10", share=0.1)},
    {"claude_pro": prices.Price("claude_pro", 20, "", "2026-12-10", currency="usd", parts=["vat"])})


def line(id, ts, output, model="claude-opus-5-5", cwd=f"{HOME}/projects/shop", short=0, written=1_000,
         kind="assistant", given=10, reread=100_000):
    usage = {"input_tokens": given, "cache_read_input_tokens": reread, "cache_creation_input_tokens": written,
             "output_tokens": output}
    if short:
        usage["cache_creation"] = {"ephemeral_5m_input_tokens": written}
    entry = {"type": kind, "timestamp": ts, "cwd": cwd, "message": {"id": id, "model": model, "usage": usage}}
    return json.dumps(entry, separators=(",", ":")) + "\n"


def write(path, *lines, end=True):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = "".join(lines)
    path.write_text(text if end else text.rstrip("\n"))


def plan(members=5, plans=(), week=None):
    data = planner.load(ROOT / "examples" / "plan.toml")
    data["spend"]["claude_seat"] = 450_000
    data["claude"] = {"seat": "work", "seat_members": members, "seat_week": 100, "cost": "claude_seat", "need_weeks": 2,
                      "plans": list(plans), "offer": "pro", "rate": RATES,
                      "plan": {"pro": {"week": 17 if week is None else week, "price": "claude_pro"}}}
    data["time"]["subject"] = {"work": {"kind": "labour", "hours": 36, "folders": ["projects/shop"]},
                               "tools": {"kind": "invest", "hours": 10, "folders": ["projects/tools"]},
                               "talk": {"kind": "live", "hours": 5, "folders": ["~"]}}
    return data


class Recording(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.projects = self.dir / "projects"
        self.db = tokens.connect(self.dir / "tokens.db")

    def rows(self):
        return self.db.execute("select id, session, output from replies order by id").fetchall()

    def test_a_streamed_reply_counts_once_at_its_largest_output(self):
        write(self.projects / "-home" / "s1.jsonl",
              line("m1", "2026-12-14T02:00:00Z", 5), line("m1", "2026-12-14T02:00:01Z", 900))
        tokens.sync(self.db, self.projects)
        self.assertEqual(self.rows(), [("m1", "s1", 900)])

    def test_a_reply_copied_into_a_resumed_session_counts_once(self):
        write(self.projects / "-home" / "s1.jsonl", line("m1", "2026-12-14T02:00:00Z", 900))
        write(self.projects / "-home-projects-shop" / "s2.jsonl", line("m1", "2026-12-14T02:00:00Z", 900))
        tokens.sync(self.db, self.projects)
        self.assertEqual(len(self.rows()), 1)

    def test_a_subagent_counts_under_the_chat_that_started_it(self):
        write(self.projects / "-home" / "s1" / "subagents" / "agent-a.jsonl", line("m2", "2026-12-14T02:00:00Z", 50))
        tokens.sync(self.db, self.projects)
        self.assertEqual(self.rows(), [("m2", "s1", 50)])

    def test_a_refused_reply_and_a_users_line_count_nothing(self):
        refused = json.loads(line("m3", "2026-12-14T02:00:00Z", 0))
        refused["isApiErrorMessage"] = True
        write(self.projects / "-home" / "s1.jsonl", json.dumps(refused, separators=(",", ":")) + "\n",
              line("m4", "2026-12-14T02:00:00Z", 7, kind="user"))
        tokens.sync(self.db, self.projects)
        self.assertEqual(self.rows(), [])

    def test_a_half_written_line_waits_for_the_next_sync(self):
        path = self.projects / "-home" / "s1.jsonl"
        write(path, line("m1", "2026-12-14T02:00:00Z", 10), line("m2", "2026-12-14T02:01:00Z", 20), end=False)
        tokens.sync(self.db, self.projects)
        self.assertEqual([r[0] for r in self.rows()], ["m1"])
        with open(path, "a") as f:
            f.write("\n" + line("m3", "2026-12-14T02:02:00Z", 30))
        tokens.sync(self.db, self.projects)
        self.assertEqual([r[0] for r in self.rows()], ["m1", "m2", "m3"])


class Pricing(unittest.TestCase):
    def test_an_hours_cache_write_costs_twice_the_input_and_five_minutes_one_and_a_quarter(self):
        self.assertAlmostEqual(tokens.dollars(RATES, "claude-opus-5-5", 0, 0, 0, 0, 1_000_000, 0), 8)
        self.assertAlmostEqual(tokens.dollars(RATES, "claude-opus-5-5", 1, 0, 0, 0, 1_000_000, 0), 5)

    def test_reading_and_writing_take_their_own_prices(self):
        self.assertAlmostEqual(tokens.dollars(RATES, "claude-opus-5-5", 0, 0, 1_000_000, 1_000_000, 0, 1_000_000),
                               4 + 0.2 + 20)

    def test_fast_mode_doubles(self):
        self.assertAlmostEqual(tokens.dollars(RATES, "claude-opus-5-5", 0, 1, 0, 0, 0, 1_000_000), 40)

    def test_a_model_not_listed_takes_its_familys_price_or_the_dearest(self):
        self.assertEqual(tokens.rate(RATES, "claude-opus-6"), [5, 25, 0.5])
        self.assertEqual(tokens.rate(RATES, "sonnet"), [3, 15, 0.3])
        self.assertEqual(tokens.rate(RATES, "something-new"), [10, 50, 0.25])


class Week(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.projects = self.dir / "projects"
        self.db = tokens.connect(self.dir / "tokens.db")
        self.meters = self.dir / "meters.json"
        self.now = datetime.datetime(2026, 12, 17, 12, 0)

    def spend(self, session, day, dollars, cwd=HOME, folder="-home"):
        output = round(dollars * 1_000_000 / 20)
        path = self.projects / folder / f"{session}.jsonl"
        before = path.read_text() if path.exists() else ""
        write(path, before, line(f"{session}-{day}-{dollars}", f"{day}T03:00:00Z", output, cwd=cwd, written=0, given=0,
                                 reread=0))

    def week(self, data=None, desk=None):
        return tokens.week(data or plan(), self.now, db=self.db, desk=desk or {}, book=BOOK, meters=self.meters,
                           projects=self.projects)

    def test_a_chat_counts_under_its_desk_issues_folder_before_its_own(self):
        self.spend("s1", "2026-12-15", 10, cwd=HOME)
        self.spend("s2", "2026-12-15", 4, cwd=HOME)
        self.spend("s3", "2026-12-15", 2, cwd=f"{HOME}/Music")
        data = self.week(desk={"s1": f"{HOME}/projects/tools"})
        got = {s["name"]: round(s["thisWeek"]) for s in data["subjects"]}
        self.assertEqual(got, {"tools": 10, "talk": 4, "other": 2})

    def test_need_is_the_full_weeks_average_and_the_budget_a_share_of_the_seat(self):
        self.spend("s1", "2026-12-02", 30, cwd=f"{HOME}/projects/shop")
        self.spend("s1", "2026-12-09", 50, cwd=f"{HOME}/projects/shop")
        self.spend("s1", "2026-12-15", 20, cwd=f"{HOME}/projects/shop")
        data = self.week()
        self.assertAlmostEqual(data["need"], 40)
        self.assertAlmostEqual(data["lastWeek"], 50)
        self.assertAlmostEqual(data["thisWeek"], 20)
        self.assertAlmostEqual(data["budget"], 20)
        self.assertAlmostEqual(data["pace"], 20 / (3.5 / 7))

    def test_a_plan_held_adds_its_points_to_the_budget_and_is_not_offered(self):
        data = self.week(plan(plans=["pro"]))
        self.assertAlmostEqual(data["budget"], 20 + 17)
        self.assertIsNone(data["offer"])

    def test_pro_pays_when_most_weeks_go_past_the_budget(self):
        self.spend("s1", "2026-12-02", 40, cwd=f"{HOME}/projects/shop")
        self.spend("s1", "2026-12-09", 30, cwd=f"{HOME}/projects/shop")
        offer = self.week()["offer"]
        self.assertEqual((offer["say"], offer["weeksOver"], offer["price"]), ("yes", 2, 530_000))
        self.assertAlmostEqual(offer["over"], 15)
        self.assertAlmostEqual(offer["covers"], 15)

    def test_pro_waits_after_one_week_past_the_budget_and_is_no_when_none(self):
        self.spend("s1", "2026-12-09", 35, cwd=f"{HOME}/projects/shop")
        self.assertEqual(self.week()["offer"]["say"], "not yet")
        other = Week("test_pro_waits_after_one_week_past_the_budget_and_is_no_when_none")
        other.setUp()
        other.spend("s1", "2026-12-09", 10, cwd=f"{HOME}/projects/shop")
        self.assertEqual(other.week()["offer"]["say"], "no")

    def test_the_seats_meter_is_read_with_the_users_part_since_its_week_began(self):
        self.meters.write_text(json.dumps({"work": {"fetched_at": "2026-12-17T11:00:00+07:00",
                                                    "week": {"percent": 64, "resets_at": "2026-12-20T15:00:00Z"}}}))
        self.spend("s1", "2026-12-13", 7, cwd=f"{HOME}/projects/shop")
        self.spend("s1", "2026-12-14", 30, cwd=f"{HOME}/projects/shop")
        meter = self.week()["meter"]
        self.assertEqual(meter["percent"], 64)
        self.assertAlmostEqual(meter["mine"], 30)
        self.assertAlmostEqual(meter["minePercent"], 30)

    def test_a_meter_read_long_ago_is_left_out(self):
        self.meters.write_text(json.dumps({"work": {"fetched_at": "2026-11-05T09:00:00+07:00",
                                                    "week": {"percent": 40, "resets_at": "2026-11-08T21:00:00Z"}}}))
        self.assertIsNone(self.week()["meter"])

    def test_the_seat_is_a_line_of_the_month(self):
        data = plan()
        without = dict(data, spend={k: v for k, v in data["spend"].items() if k != "claude_seat"})
        self.assertEqual(planner.left(data, data["income"], data["spend"])[0],
                         planner.left(without, without["income"], without["spend"])[0] - 450_000)

    def test_the_report_says_the_budget_the_need_and_the_offer(self):
        self.spend("s1", "2026-12-02", 40, cwd=f"{HOME}/projects/shop")
        self.spend("s1", "2026-12-09", 30, cwd=f"{HOME}/projects/shop")
        text = tokens.report(plan(), self.now, db=self.db, desk={}, book=BOOK, meters=self.meters,
                             projects=self.projects)
        self.assertIn("Budget: $20 a week", text)
        self.assertIn("Need: about $35 a week, the last 2 weeks' average, $15 over the budget.", text)
        self.assertIn("Pro: yes.", text)
        self.assertIn("The seat costs you 450k a month", text)


if __name__ == "__main__":
    unittest.main()
