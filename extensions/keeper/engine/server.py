#!/usr/bin/env python3
import argparse
import datetime
import json
import os
import shutil
import sqlite3
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from decisions import outings
from doors import payments
from doors.agent import Agent
from doors.pages import Pages
from ledger import copies, store
from paths import DATA

PORT = 8768
HOSTS = ("127.0.0.1", "localhost")
TAILNET = ".ts.net"


class Handler(BaseHTTPRequestHandler):
    pages = Pages()
    agent = Agent()
    lock = threading.Lock()

    def send(self, body, kind, status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, data, status=200):
        self.send(json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

    def refused(self):
        host = self.headers.get("Host") or ""
        name = host.rsplit(":", 1)[0]
        if name not in HOSTS and not name.endswith(TAILNET):
            return "keeper answers only on this laptop and its own Tailscale network"
        origin = self.headers.get("Origin")
        if self.command == "POST" and origin and urlparse(origin).netloc != host:
            return "another site cannot change keeper"
        return None

    def do_GET(self):
        if self.refused():
            return self.send_json({"error": self.refused()}, 403)
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            return self.lead(url)
        query = {name: given[0] for name, given in parse_qs(url.query).items()}
        given = query.get("at", "")
        try:
            at = datetime.datetime.fromisoformat(given) if given else datetime.datetime.now()
            with self.lock:
                found = self.read(url.path, at, not given, query)
        except ValueError as error:
            return self.send_json({"error": str(error)}, 400)
        except sqlite3.Error as error:
            return self.send_json({"error": f"keeper's database did not answer: {error}"}, 503)
        return self.send_json({"error": "not found"}, 404) if found is NONE else self.send_json(found)

    def lead(self, url):
        name = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        path = (url.path[len("/keeper"):] if f"{url.path}/".startswith("/keeper/") else url.path).lstrip("/")
        self.send_response(302)
        self.send_header("Location", f"{f'https://{name}' if name.endswith(TAILNET) else outings.DESK}/keeper/{path}{f'?{url.query}' if url.query else ''}")
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def read(self, path, at, live, query):
        on = datetime.date.fromisoformat(query["on"]) if query.get("on") else None
        if path == "/api/keeper/page":
            return self.pages.page(query.get("span", "week"), on, at)
        if path == "/api/keeper/analytics":
            return self.pages.analytics(query.get("span", "week"), on, at)
        only, negate = tuple(filter(None, query.get("line", "").split(","))), bool(query.get("not"))
        if path == "/api/keeper/money":
            return self.pages.money(at, on, only, negate)
        if path == "/api/keeper/payments":
            return self.pages.payments(at, month=payments.month_of(query["month"]) if query.get("month") else None, lines=only, negate=negate, words=query.get("q", ""),
                                       group=query.get("group", payments.DAY), order=query.get("order", payments.NEWEST), show=int(query.get("show", payments.SHOWN)))
        if path == "/api/keeper/wishes":
            return self.pages.wishes(at)
        if path == "/api/keeper/week":
            return self.pages.week(at)
        if path == "/api/keeper/decision":
            return self.pages.decision(at, live)
        if path == "/api/keeper/agent/chat":
            return self.agent.session()
        if path == "/api/keeper/told/gone":
            return self.agent.gone()
        return NONE

    def do_POST(self):
        if self.refused():
            return self.send_json({"error": self.refused()}, 403)
        path, now = urlparse(self.path).path, datetime.datetime.now()
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            if path == "/api/keeper/event":
                return self.send_json(self.pages.add_event(body))
            if path == "/api/keeper/event/drop":
                return self.send_json(self.pages.drop_event(body))
            with self.lock:
                if path == "/api/keeper/agent/chat":
                    return self.send_json(self.agent.keep(body["session"]))
                if path == "/api/keeper/answer":
                    return self.send_json(self.pages.answer(int(body["id"]), body["said"], now))
                if path in ADDS:
                    return self.send_json(getattr(self.pages, ADDS[path])(body, now))
        except sqlite3.Error as error:
            return self.send_json({"error": f"keeper's database did not take it: {error}"}, 503)
        except KeyError as error:
            return self.send_json({"error": f"send its {error.args[0]}"}, 400)
        except ValueError as error:
            return self.send_json({"error": str(error)}, 400)
        return self.send_json({"error": "not found"}, 404)

    def log_message(self, format, *args):
        pass


NONE = object()
ADDS = {"/api/keeper/time": "tell", "/api/keeper/time/undo": "take_back", "/api/keeper/spend": "spend", "/api/keeper/spend/undo": "unspend",
        "/api/keeper/told/undo": "untell", "/api/keeper/told/redo": "retell",
        "/api/keeper/wish": "wish", "/api/keeper/wish/drop": "unwish", "/api/keeper/wish/worth": "weigh"}


def ready(copy_of=None):
    fresh = not DATA.exists()
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if fresh and copy_of and (copy_of / store.STORE.name).exists():
        copies.make(copy_of / store.STORE.name, store.STORE)
        for name in ("plan.toml", "kinds.toml", "balances.md"):
            if (copy_of / name).exists():
                shutil.copyfile(copy_of / name, DATA / name)
    for name in ("plan.toml", "kinds.toml"):
        if not (DATA / name).exists():
            shutil.copyfile(ROOT / "examples" / name, DATA / name)
    if store.missing(store.STORE):
        store.make(store.STORE)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Give desk Keeper's numbers and decisions, on this laptop only.")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--with-desk", action="store_true", help="stop once the program that started this one is gone")
    parser.add_argument("--copy-of", type=Path, help="start a new data folder from a copy of this one, which is only read")
    args = parser.parse_args(argv)
    ready(args.copy_of)
    try:
        served = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as error:
        return f"keeper: port {args.port} is taken: {error.strerror}"
    if args.with_desk:
        threading.Thread(target=lambda: (sys.stdin.buffer.read(), os._exit(0)), daemon=True).start()
    print(f"keeper on http://127.0.0.1:{served.server_port}", flush=True)
    served.serve_forever()


if __name__ == "__main__":
    sys.exit(main())
