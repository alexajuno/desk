import re
import tomllib
from pathlib import Path


def read(plan, name):
    at = plan
    for part in name.split("."):
        if not isinstance(at, dict) or part not in at:
            raise ValueError(f"plan.toml has no {name}")
        at = at[part]
    if isinstance(at, (dict, bool)):
        raise ValueError(f"{name} is not a number to change")
    return at


def written(value):
    return f"{value:_}" if isinstance(value, int) else f"{value:g}"


def put(path, name, value):
    path = Path(path)
    text = path.read_text()
    was = read(tomllib.loads(text), name)
    if value <= 0:
        raise ValueError("it must be more than 0")
    section, _, key = name.rpartition(".")
    head = re.search(rf"^\[{re.escape(section)}\]$", text, re.M) if section else None
    if section and not head:
        raise ValueError(f"plan.toml has no section [{section}]")
    start = head.end() if head else 0
    tail = re.compile(r"^\[", re.M).search(text, start)
    end = tail.start() if tail else len(text)
    body, count = re.subn(rf"^{re.escape(key)} = .*$", f"{key} = {written(value)}", text[start:end], count=1, flags=re.M)
    changed = text[:start] + body + text[end:]
    if not count or read(tomllib.loads(changed), name) != value:
        raise ValueError(f"{name} did not take {value}")
    fresh = path.with_suffix(".new")
    fresh.write_text(changed)
    fresh.replace(path)
    return was
