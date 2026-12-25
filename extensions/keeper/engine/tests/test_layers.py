import datetime
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import ast

ORDER = ("ledger", "budget", "decisions", "doors")


def uses(path):
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.ImportFrom) and node.module:
            yield node.module.split(".")[0]
        elif isinstance(node, ast.Import):
            yield from (name.name.split(".")[0] for name in node.names)


class Layers(unittest.TestCase):
    def test_each_part_uses_only_the_parts_before_it(self):
        for index, part in enumerate(ORDER):
            for path in (ROOT / part).glob("*.py"):
                late = set(uses(path)) & set(ORDER[index + 1:])
                self.assertEqual(late, set(), path.name)

    def test_no_decision_knows_another(self):
        own = {"tonight", "allocation", "capital", "outings"}
        for name in own:
            text = (ROOT / "decisions" / f"{name}.py").read_text()
            self.assertFalse([other for other in own - {name} if f"decisions import {other}" in text or f"decisions.{other}" in text], name)


if __name__ == "__main__":
    unittest.main()
