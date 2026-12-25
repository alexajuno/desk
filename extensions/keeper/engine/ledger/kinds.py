import functools
import json
import re
import sqlite3
import tomllib
from dataclasses import dataclass, replace
from pathlib import Path

from paths import DATA

RULES = DATA / "kinds.toml"
DESK = Path.home() / ".local/share/desk/.db/desk.sqlite"
HOME = str(Path.home())
LABOUR, INVESTMENT, LEISURE = "labour", "investment", "leisure"
CHROME = re.compile(r"\s+- Google Chrome.*$")
FOLDER = re.compile(r"(~\S*)")
IN_DESK = " · desk"


@dataclass(frozen=True)
class Sort:
    app: str
    name: str
    use: str | None = None
    subject: str = ""


def rules(path=RULES):
    with open(path, "rb") as f:
        return tomllib.load(f)


def folders_of(subjects):
    return {name: s.get("folders", []) for name, s in subjects.items()}


def subject(cwd, folders):
    for name, paths in folders.items():
        for path in paths:
            if path == "~":
                if cwd == HOME:
                    return name
            elif (cwd + "/").startswith(f"{HOME}/{path}/"):
                return name
    return "other"


def shortened(part, whole):
    return part == whole or len(part.lstrip(".")) == 1 and whole.startswith(part)


def spelled(path, folders):
    parts = path.removeprefix("~/").split("/")
    for paths in folders.values():
        for known in (p for p in paths if p != "~"):
            whole = known.split("/")
            head = parts[:len(whole)]
            if len(head) == len(whole) and all(p == w or i < len(parts) - 1 and shortened(p, w) for i, (p, w) in enumerate(zip(head, whole))):
                return "/".join(["~", *whole, *parts[len(whole):]])
    return path


def pairs(path, query):
    if not Path(path).exists():
        return {}
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
        try:
            return dict(db.execute(query))
        finally:
            db.close()
    except sqlite3.Error:
        return {}


def issues(path=DESK):
    return pairs(path, "select title, folder from issues")


def renamed(path=DESK):
    return pairs(path, "select e.was, i.title from issue_events e join issues i on i.num = e.issue where e.kind = 'title' order by e.at")


class Kinds:
    def __init__(self, rules, subjects, issues=None, renamed=None):
        self.work = re.compile(rules["work"], re.I)
        self.words = {name: re.compile(words, re.I) for name, words in rules.get("words", {}).items() if name in subjects}
        self.windows = [(r, re.compile(r["title"], re.I) if "title" in r else None) for r in rules["window"]]
        self.phones, self.skip = rules["phone"], set(rules["phone_skip"])
        self.uses = {name: s["kind"] for name, s in subjects.items()}
        self.folders = folders_of(subjects)
        self.job = next((name for name, use in self.uses.items() if use == LABOUR), "")
        self.issues, self.renamed = issues or {}, renamed or {}
        self.named = rules.get("work_name", "Work")
        self.window, self.phone = functools.cache(self.window), functools.cache(self.phone)

    def folder(self, path):
        cwd = spelled(path or "~", self.folders).replace("~", HOME, 1)
        if cwd.rstrip("/") == HOME:
            return None, ""
        found = subject(cwd, self.folders)
        return (self.uses[found], found) if found in self.uses else (INVESTMENT, "")

    def worded(self, text):
        if self.work.search(text):
            return LABOUR, self.job
        found = next((name for name, words in self.words.items() if words.search(text)), None)
        return (self.uses[found], found) if found else None

    def window(self, app, title):
        text = CHROME.sub("", title or "")
        if app == "kitty":
            where = FOLDER.search(text)
            use, subject = self.folder(where[1]) if where else (None, "")
            return Sort("Terminal", f"nvim {where[1]}" if use else "Terminal", use, subject)
        if text.endswith(IN_DESK):
            name = text.removesuffix(IN_DESK).split(" · ")[-1]
            name = name if name in self.issues else self.renamed.get(name, name)
            known = name in self.issues
            use, subject = self.worded(name) or (self.folder(self.issues[name]) if known else (None, ""))
            return Sort("desk", name if known else "desk", use, subject)
        for rule, pattern in self.windows:
            if not (pattern.search(text) if pattern else app == rule["app"]):
                continue
            use, subject = rule.get("use"), rule.get("subject", "")
            if use == LABOUR:
                subject = self.job
            elif use in (None, INVESTMENT):
                use, subject = self.worded(text) or (use, subject)
            return Sort(rule["name"], rule["name"], use, subject)
        if self.work.search(text):
            return Sort(self.named, self.named, LABOUR, self.job)
        return Sort("Other sites", "Other sites", LEISURE)

    def phone(self, app):
        name, use = self.phones.get(app, ("Other apps", "other"))
        return Sort(name, name, use, self.job if use == LABOUR else "")


def recount(sort, facts, at):
    for f in facts:
        if f.of.casefold() in (sort.app.casefold(), sort.name.casefold()) and (not f.at or f.start.timestamp() <= at < f.end.timestamp()):
            sort = replace(sort, use=f.use, subject=f.subject)
    return sort


@functools.lru_cache(maxsize=4)
def sorter_of(rules_at, changed, subjects, titled, retitled):
    return Kinds(rules(rules_at), json.loads(subjects), dict(titled), dict(retitled))


def sorter(path, subjects, desk):
    return sorter_of(path, Path(path).stat().st_mtime_ns, json.dumps(subjects, default=str), frozenset(issues(desk).items()), frozenset(renamed(desk).items()))
