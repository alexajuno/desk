#!/usr/bin/env python3
import argparse
import datetime
import html
import json
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from ledger import agenda
from ledger import bank
from ledger import days
from ledger import notifications
from ledger import store
from budget import plan as planner

LATE = datetime.timedelta(minutes=30)


@dataclass
class Paths:
    plan: Path = planner.PLAN
    db: Path = store.STORE


class Hub:
    def __init__(self, paths=None, tell=None, clock=datetime.datetime.now):
        self.paths = paths or Paths()
        self.tell, self.clock = tell or notify, clock
        self.heard = None
        self.taken = None
        self.kinds = {("phone", "notification"): self.notification, ("phone", "use"): self.use, ("laptop", "use"): self.use,
                      ("calendar", "event"): self.calendar}

    def take(self, event):
        if "specversion" in event:
            event = flat(event)
        handler = self.transaction if event.get("kind") == "transaction" else self.kinds.get((event.get("source"), event.get("kind")))
        if not handler:
            return False
        handler(event)
        return True

    def notification(self, event):
        plan = planner.load(self.paths.plan)
        if event["app"] not in plan["notifications"]["apps"]:
            return
        if self.heard is None:
            self.heard = notifications.load(self.paths.db)
            self.taken = {n.key: n for n in self.heard}
        n = notifications.Notification(event["at"], event["app"], event["key"], event["title"], event["text"], bool(event["gone"]))
        if not notifications.changed(self.taken, n):
            return
        at = notifications.moment_of(n.at)
        tell = self.tell if self.clock() - at < LATE else lambda title, why: None
        notifications.heard(plan, [*self.heard, n], n, self.paths.db, tell, at)
        notifications.append(self.paths.db, n)
        self.heard.append(n)
        self.taken[n.key] = n

    def use(self, event):
        device = event["source"]
        with store.changing(self.paths.db) as db:
            seen = days.Store(db)
            known = seen.last(device) or 0
            seen.put([days.Span(device, int(s["start"]), int(s["seconds"]), s["app"], s.get("title", ""))
                      for s in event["spans"] if int(s["start"]) >= known])
            seen.touched(device, [int(at) for at in event["touches"]])

    def transaction(self, event):
        bank.append(self.paths.db, bank.Transaction(int(event["id"]), event["at"], int(event["spent"]), int(event["received"]),
                                                    int(event["balance"]), event["text"] or ""))

    def calendar(self, event):
        if event["action"] == "removed":
            agenda.drop(event["id"], self.paths.db)
        elif event["action"] in ("added", "changed"):
            agenda.keep(event, self.paths.db)
        else:
            raise ValueError(f"calendar event with action {event['action']!r}")


def notify(title, why):
    try:
        ended = subprocess.run(["notify-send", "-a", "keeper", "--", title, html.escape(why, quote=False)], timeout=5).returncode
        wrong = f"notify-send ended with {ended}" if ended else None
    except (OSError, subprocess.TimeoutExpired) as error:
        wrong = error
    if wrong:
        print(f"hub: could not show {title!r}: {wrong}", file=sys.stderr, flush=True)


def flat(event):
    data = event.get("data") or {}
    if event.get("type") == "phone.notification":
        return {"source": "phone", "kind": "notification", "at": local(event["time"]), "app": event["subject"],
                "key": data["key"], "title": data["title"], "text": data["text"], "gone": data["gone"]}
    if event.get("type", "").endswith(".transaction"):
        return {"source": "bank", "kind": "transaction", "id": data["id"] if "id" in data else data["sepay_id"], "at": local(event["time"]),
                "spent": data["spent"], "received": data["received"], "balance": data["balance"], "text": data["text"]}
    if event.get("type") in ("phone.use", "laptop.use"):
        return {"source": event["type"].removesuffix(".use"), "kind": "use", "spans": data["spans"], "touches": data["touches"]}
    if event.get("type", "").startswith("calendar.event."):
        return {**data, "source": "calendar", "kind": "event", "action": event["type"].removeprefix("calendar.event.")}
    return {}


def local(moment):
    return notifications.stamp(datetime.datetime.fromisoformat(moment).astimezone())


def run(lines, hub):
    failed = 0
    for line in lines:
        if not line.strip():
            continue
        try:
            event = json.loads(line)
            if not isinstance(event, dict):
                raise ValueError("an event is a JSON object")
            hub.take(event)
        except Exception as error:
            failed += 1
            print(f"hub: could not take {line.strip()[:200]}: {type(error).__name__}: {error}", file=sys.stderr, flush=True)
    return 1 if failed else 0


def main(argv=None, stdin=None):
    parser = argparse.ArgumentParser(description="Take events, as JSON lines on stdin, into the ledger.")
    for name in Paths.__dataclass_fields__:
        parser.add_argument(f"--{name}", type=Path, default=getattr(Paths(), name))
    args = parser.parse_args(argv)
    if store.missing(args.db):
        return f"hub: {store.missing(args.db)}"
    return run(stdin or sys.stdin, Hub(Paths(**vars(args))))


if __name__ == "__main__":
    sys.exit(main())
