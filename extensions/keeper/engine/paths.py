import os
from pathlib import Path

DATA = Path(os.environ.get("KEEPER_DATA") or Path.home() / ".local/share/keeper")
