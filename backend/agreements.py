"""The waiver and the rules a rider signs at registration.

The wording lives in one file the website also reads
(frontend/src/data/agreements.json), so the page shows exactly what the server
records as signed. The Docker image copies that file next to this module.
"""

import hashlib
import json
import re
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_CANDIDATES = (
    _HERE / "agreements.json",
    _HERE.parent / "frontend" / "src" / "data" / "agreements.json",
)


def _load() -> tuple[dict, str]:
    for path in _CANDIDATES:
        if path.is_file():
            raw = path.read_bytes()
            return json.loads(raw), hashlib.sha256(raw).hexdigest()
    raise RuntimeError("agreements.json is missing: the waiver and rules cannot be signed without it")


DOCUMENT, TEXT_SHA256 = _load()
VERSION: str = DOCUMENT["version"]
RULES: list[str] = DOCUMENT["rules"]["items"]

# A drawn signature is a pen path on a 600 x 240 grid: "M12 40L15 44...".
# Only those commands and whole numbers, so it is safe to place in an <svg>.
SIGNATURE_PATH_RE = re.compile(r"^(?:M\d{1,3} \d{1,3}(?:L\d{1,3} \d{1,3})*)+$")
SIGNATURE_PATH_MAX = 12_000
# Fewer points than this is a dot or a stray tap, not a signature.
SIGNATURE_MIN_POINTS = 6


def valid_signature_path(path: str) -> bool:
    if not path or len(path) > SIGNATURE_PATH_MAX or not SIGNATURE_PATH_RE.match(path):
        return False
    points = re.findall(r"(\d{1,3}) (\d{1,3})", path)
    if len(points) < SIGNATURE_MIN_POINTS:
        return False
    return all(int(x) <= 600 and int(y) <= 240 for x, y in points)
