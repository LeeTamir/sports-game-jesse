"""Shared helpers for the data pipeline: cached downloads, name normalization, ranking, JSON output."""
from __future__ import annotations

import json
import math
import os
import re
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / ".cache"
OUT = ROOT.parent / "web" / "public" / "data"
OVERRIDES = ROOT / "overrides"

USER_AGENT = "sports-trivia-data-pipeline/1.0"
SESSION = requests.Session()
SESSION.headers["User-Agent"] = USER_AGENT


def fetch(url: str, name: str, max_age_hours: float = 20, binary: bool = False) -> Path:
    """Download url into the cache unless a fresh copy exists. Returns the cached path."""
    CACHE.mkdir(exist_ok=True)
    path = CACHE / name
    if path.exists() and (time.time() - path.stat().st_mtime) < max_age_hours * 3600:
        return path
    last_err = None
    for attempt in range(4):
        try:
            r = SESSION.get(url, timeout=60)
            r.raise_for_status()
            path.write_bytes(r.content)
            return path
        except requests.RequestException as e:  # retry with backoff
            last_err = e
            time.sleep(2 ** attempt)
    if path.exists():
        print(f"  ! using stale cache for {name}: {last_err}")
        return path
    raise RuntimeError(f"download failed: {url}: {last_err}")


def fetch_json(url: str, name: str, max_age_hours: float = 20):
    return json.loads(fetch(url, name, max_age_hours).read_text())


_SUFFIX = re.compile(r"\b(jr|sr|ii|iii|iv|v)\b")


def norm_name(name: str, drop_suffix: bool = True) -> str:
    """Lowercase, strip accents and punctuation: 'Nikola Jokić' -> 'nikola jokic'."""
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9 ]+", "", s.replace("-", " "))
    if drop_suffix:
        s = _SUFFIX.sub("", s)
    return re.sub(r"\s+", " ", s).strip()


def ranks(values: list[float]) -> list[int]:
    """Rank = 1 + number of strictly higher values (ties share a rank)."""
    order = sorted(values, reverse=True)
    first_pos: dict[float, int] = {}
    for i, v in enumerate(order):
        first_pos.setdefault(v, i + 1)
    return [first_pos[v] for v in values]


def clean(v):
    """JSON-safe scalar: NaN -> None, whole floats -> int."""
    if v is None:
        return None
    if isinstance(v, float):
        if math.isnan(v):
            return None
        if v.is_integer():
            return int(v)
        return round(v, 3)
    if hasattr(v, "item"):  # numpy scalar
        return clean(v.item())
    return v


def _sanitize(v):
    if isinstance(v, float) and math.isnan(v):
        return None
    if isinstance(v, dict):
        return {k: _sanitize(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_sanitize(x) for x in v]
    return v


def write_json(rel: str, data) -> int:
    try:
        json.dumps(data, allow_nan=False)
    except ValueError:
        print(f"  (sanitized NaN values in {rel})")
        data = _sanitize(data)
    path = OUT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    path.write_text(text)
    return len(text)


def load_override(name: str, default):
    path = OVERRIDES / name
    if not path.exists():
        return default
    return json.loads(path.read_text())


def today_iso() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def nba_label(season: int) -> str:
    return f"{season - 1}-{str(season)[-2:]}"
