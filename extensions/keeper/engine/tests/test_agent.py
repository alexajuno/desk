import datetime
import json
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import server
from doors.agent import Agent
from doors.pages import Pages
from ledger import book, told

NOW = datetime.datetime(2026, 12, 24, 15, 0)


class DoorTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name) / "keeper.db"
        handler = type("Handler", (server.Handler,), {"pages": Pages(paths=book.Paths(self.db)), "agent": Agent(self.db)})
        served = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=served.serve_forever, daemon=True).start()
        self.addCleanup(served.server_close)
        self.addCleanup(served.shutdown)
        self.url = f"http://127.0.0.1:{served.server_port}"

    def ask(self, path, body=None, origin=None):
        head = {"Content-Type": "application/json", "Origin": origin or self.url}
        asked = urllib.request.Request(f"{self.url}/api/keeper/{path}", None if body is None else json.dumps(body).encode(), head)
        with urllib.request.urlopen(asked) as answer:
            return json.load(answer)

    def refusal(self, *asked, **more):
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.ask(*asked, **more)
        with caught.exception as refused:
            return refused.code, json.load(refused)["error"]

    def test_the_one_chat_is_kept_and_can_be_another(self):
        self.assertEqual(self.ask("agent/chat"), {"session": None})
        self.assertEqual(self.ask("agent/chat", {"session": "s1"}), {"session": "s1"})
        self.ask("agent/chat", {"session": "s2"})
        self.assertEqual(self.ask("agent/chat"), {"session": "s2"})
        self.assertEqual(self.refusal("agent/chat", {"session": " "}), (400, "send the chat's session"))
        self.assertEqual(self.refusal("agent/chat", {}), (400, "send its session"))

    def test_another_site_changes_nothing(self):
        self.assertEqual(self.refusal("agent/chat", {"session": "s1"}, origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("agent/chat"), {"session": None})

    def test_a_told_change_is_taken_back_and_put_back(self):
        kept, fact = (told.cash(self.db, NOW, NOW, 45_000, "food", name) for name in ("Noodles", "Tea"))
        self.assertEqual(self.ask("told/gone"), {"ids": []})
        for _ in range(2):
            self.assertEqual(self.ask("told/undo", {"id": fact.id}), {"id": fact.id, "gone": True})
            self.assertEqual(self.ask("told/gone"), {"ids": [fact.id]})
            self.assertEqual(self.refusal("told/undo", {"id": fact.id})[0], 400)
            self.assertEqual(self.ask("told/redo", {"id": fact.id}), {"id": fact.id, "gone": False})
            self.assertEqual(self.ask("told/gone"), {"ids": []})
            self.assertEqual(self.refusal("told/redo", {"id": fact.id})[0], 400)
        self.assertNotEqual(kept.id, fact.id)

    def test_an_old_address_of_its_page_leads_to_desk(self):
        class Stay(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_):
                return None
        for path, host, to in (("/keeper/money/2026-11?a=1", "localhost", "http://127.0.0.1:8790/keeper/money/2026-11?a=1"), ("/", "laptop.example.ts.net:8444", "https://laptop.example.ts.net/keeper/")):
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.build_opener(Stay).open(urllib.request.Request(self.url + path, headers={"Host": host}))
            with caught.exception as led:
                self.assertEqual((led.code, led.headers["Location"]), (302, to))


class FirstRun(unittest.TestCase):
    def test_a_fresh_folder_gets_a_budget_rules_and_an_empty_database_and_a_full_one_is_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder) / "keeper"
            ready = [sys.executable, "-c", "import server; server.ready()"]
            subprocess.run(ready, cwd=ROOT, env={"KEEPER_DATA": str(data)}, check=True)
            self.assertEqual(sorted(p.name for p in data.iterdir() if not p.name.startswith("keeper.db-")), ["keeper.db", "kinds.toml", "plan.toml"])
            self.assertEqual([oct(p.stat().st_mode & 0o777) for p in (data, data / "keeper.db")], ["0o700", "0o600"])
            told.cash(data / "keeper.db", NOW, NOW, 45_000, "food", "Noodles")
            (data / "plan.toml").write_text("kept = true\n")
            subprocess.run(ready, cwd=ROOT, env={"KEEPER_DATA": str(data)}, check=True)
            self.assertEqual(((data / "plan.toml").read_text(), len(told.load(data / "keeper.db"))), ("kept = true\n", 1))

    def test_a_copy_starts_from_another_folder_and_leaves_it_as_it_was(self):
        with tempfile.TemporaryDirectory() as folder:
            real, tried = Path(folder) / "real", Path(folder) / "tried"
            real.mkdir()
            told.cash(real / "keeper.db", NOW, NOW, 45_000, "food", "Noodles")
            for name in ("plan.toml", "kinds.toml"):
                (real / name).write_text(f'name = "{name}"\n')
            copy = [sys.executable, "-c", "import sys, server; from pathlib import Path; server.ready(Path(sys.argv[1]))", str(real)]
            for _ in range(2):
                subprocess.run(copy, cwd=ROOT, env={"KEEPER_DATA": str(tried)}, check=True)
                self.assertEqual(((tried / "plan.toml").read_text(), len(told.load(tried / "keeper.db"))), ('name = "plan.toml"\n', 1))
            told.cash(tried / "keeper.db", NOW, NOW, 1_000, "food", "Tea")
            self.assertEqual((len(told.load(real / "keeper.db")), len(told.load(tried / "keeper.db"))), (1, 2))

    def test_it_stops_with_the_program_that_started_it(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "real").mkdir()
            for name in ("plan.toml", "kinds.toml"):
                (Path(folder) / "real" / name).write_text("")
            run = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--port", "0", "--with-desk"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                                   env={"KEEPER_DATA": str(Path(folder) / "real")})
            self.assertRegex(run.stdout.readline(), r"^keeper on http://127\.0\.0\.1:\d+$")
            run.stdin.close()
            self.assertEqual(run.wait(5), 0)
            run.stdout.close()


if __name__ == "__main__":
    unittest.main()
