"""Salesforce-shaped helpers: 18-char IDs with real checksum suffixes, text date formats."""
from datetime import datetime

import numpy as np

_B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_SUFFIX = "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345"


def _b62(n: int, width: int) -> str:
    out = []
    for _ in range(width):
        n, r = divmod(n, 62)
        out.append(_B62[r])
    return "".join(reversed(out))


def checksum(id15: str) -> str:
    """Salesforce case-insensitivity suffix (e.g. 005TE00000CluMP -> YAZ)."""
    out = []
    for i in range(3):
        chunk = id15[i * 5:(i + 1) * 5]
        out.append(_SUFFIX[sum(1 << j for j, c in enumerate(chunk) if "A" <= c <= "Z")])
    return "".join(out)


class IdFactory:
    """Monotonic, gappy 18-char IDs for one object type (key prefix + pod)."""

    def __init__(self, key_prefix: str, rng: np.random.Generator, pod: str = "TE"):
        self.head = key_prefix + pod + "00000"
        self.rng = rng
        self.n = int(rng.integers(62 ** 4, 62 ** 5 // 3))

    def new(self) -> str:
        self.n += int(self.rng.integers(1, 40))
        id15 = self.head + _b62(self.n, 5)
        return id15 + checksum(id15)

    def many(self, k: int) -> list[str]:
        return [self.new() for _ in range(k)]


PREFIX = {"user": "005", "account": "001", "contact": "003", "case": "500", "email": "02s",
          "comment": "00a", "history": "017", "template": "00X", "messaging": "0Mw"}


def sf_date(ts: datetime | None) -> str | None:
    """Export format seen in the real CASE table: MM/DD/YYYY HH24:MI:SS.FF6 (UTC assumed)."""
    return None if ts is None else ts.strftime("%m/%d/%Y %H:%M:%S.000000")
