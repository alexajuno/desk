from dataclasses import dataclass, field


@dataclass
class Choice:
    kind: str
    on: str
    title: str
    why: str
    accept: str
    refuse: str
    done: str
    after: str
    ends: float | None = None
    data: dict = field(default_factory=dict)
