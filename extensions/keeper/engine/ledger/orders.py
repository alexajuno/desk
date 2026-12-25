import re
from dataclasses import dataclass, field
from pathlib import Path

SKIPPED = ("cancel", "return", "refund")
WIDTH = 44


@dataclass
class Order:
    date: str
    paid: int
    items: str = field(default="", compare=False)
    at: str = field(default="", compare=False)
    shop: str = field(default="", compare=False)

    @property
    def what(self):
        first = re.sub(r"^\d+× (?:\d+ )?", "", self.items)
        return re.split(r", \d+× |\*\*|[,(]", first)[0].strip()[:WIDTH]


def orders(path):
    path = Path(path).expanduser()
    if not path.exists():
        return []
    out = []
    in_table = False
    for row in path.read_text().splitlines():
        if row.startswith("|"):
            in_table = True
        elif in_table:
            break
        if not row.startswith("| 20"):
            continue
        cells = [c.strip() for c in row.strip("|").split(" | ")]
        paid = re.search(r"([\d.]+)đ", cells[3])
        if not paid or any(word in cells[4].lower() for word in SKIPPED):
            continue
        shop = re.split(r" - | \(|,", cells[1])[0].strip()
        out.append(Order(cells[0][:10], int(paid[1].replace(".", "")), cells[2], cells[0], shop))
    return out
