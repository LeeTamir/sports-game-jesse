"""Player photos from Wikimedia Commons, matched through Wikidata, with attribution credits.

Wikidata links players to their Basketball-Reference (P2685) and Pro-Football-Reference (P3561) ids and to
a Commons image (P18). Commons supplies the thumbnail URL, author and license for each file. Only freely
licensed files we may use commercially are kept (CC0, public domain, CC BY, CC BY-SA); everything else is
skipped and counted. Each league gets a credits file that the web app's Credits page lists.

Note: a free photo license does not clear a player's right of publicity (see docs/LICENSING.md).
"""
from __future__ import annotations

import html
import json
import re
import time
from collections import Counter
from pathlib import Path
from urllib.parse import unquote

import requests

from common import CACHE, OUT, write_json

USER_AGENT = "sports-trivia-data-pipeline/1.0 (Wikimedia photo attribution builder)"
SPARQL = "https://query.wikidata.org/sparql"
COMMONS = "https://commons.wikimedia.org/w/api.php"
PROPERTY = {"nba": "P2685", "nfl": "P3561"}  # Basketball-Reference / Pro-Football-Reference player id
SPARQL_MAX_AGE = 7 * 24 * 3600
COMMONS_MAX_AGE = 30 * 24 * 3600
BATCH = 50
FIELDS = ["Artist", "LicenseShortName", "LicenseUrl", "License", "AttributionRequired", "NonFree", "UsageTerms"]
IMAGEINFO_CACHE = CACHE / "commons_imageinfo.json"
WIKIMEDIA_HOSTS = ("upload.wikimedia.org", "thumb.wikimedia.org")

_session = requests.Session()
_session.headers["User-Agent"] = USER_AGENT
_last_request = 0.0


class WikimediaRejected(RuntimeError):
    """Wikimedia refused our requests outright (403): stop rather than retrying."""


def _get(url: str, params: dict, timeout: float = 120) -> dict:
    """GET JSON at most once per second, retrying 429/5xx/maxlag with backoff."""
    global _last_request
    last_err: Exception | None = None
    for attempt in range(5):
        wait = 1.0 - (time.monotonic() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.monotonic()
        try:
            r = _session.get(url, params=params, timeout=timeout)
        except requests.RequestException as e:
            last_err = e
            time.sleep(2 ** attempt)
            continue
        if r.status_code == 403:
            raise WikimediaRejected(f"{url}: HTTP 403 (User-Agent rejected?): {r.text[:200]}")
        if r.status_code == 429 or r.status_code >= 500:
            retry_after = r.headers.get("Retry-After", "")
            last_err = RuntimeError(f"HTTP {r.status_code}")
            time.sleep(float(retry_after) if retry_after.isdigit() else 2 ** (attempt + 1))
            continue
        r.raise_for_status()
        data = r.json()
        if isinstance(data, dict) and data.get("error", {}).get("code") == "maxlag":
            last_err = RuntimeError("maxlag")
            time.sleep(float(r.headers.get("Retry-After", 5)))
            continue
        if isinstance(data, dict) and "error" in data:
            raise RuntimeError(f"{url}: API error {data['error']}")
        return data
    raise RuntimeError(f"{url}: giving up after retries: {last_err}")


def wikidata_images(league: str) -> dict[str, list[str]]:
    """External id -> Commons file names (without 'File:'), from one SPARQL query cached for a week."""
    CACHE.mkdir(exist_ok=True)
    path = CACHE / f"wikidata_{league}_{PROPERTY[league]}.json"
    fresh = path.exists() and time.time() - path.stat().st_mtime < SPARQL_MAX_AGE
    if not fresh:
        query = f"SELECT ?id ?img WHERE {{ ?p wdt:{PROPERTY[league]} ?id . ?p wdt:P18 ?img . }}"
        try:
            data = _get(SPARQL, {"query": query, "format": "json"})
            path.write_text(json.dumps(data["results"]["bindings"]))
        except WikimediaRejected:
            raise
        except Exception as e:
            if not path.exists():
                raise
            print(f"  ! Wikidata query failed, using stale cache: {e}")
    out: dict[str, list[str]] = {}
    for b in json.loads(path.read_text()):
        ext = b["id"]["value"].rsplit("/", 1)[-1]  # BBRef values look like "j/jamesle01", PFR like "B/BradTo00"
        img = b["img"]["value"]
        if "Special:FilePath/" not in img:
            continue
        name = unquote(img.split("Special:FilePath/", 1)[1]).replace("_", " ")
        out.setdefault(ext, [])
        if name not in out[ext]:
            out[ext].append(name)
    for names in out.values():
        names.sort()
    return out


def _load_info_cache() -> dict:
    if IMAGEINFO_CACHE.exists():
        try:
            return json.loads(IMAGEINFO_CACHE.read_text())
        except ValueError:
            pass
    return {}


def commons_info(names: list[str]) -> dict[str, dict]:
    """File name -> cached imageinfo record ({"missing": True} when Commons has no such file)."""
    cache = _load_info_cache()
    now = time.time()
    todo = sorted({n for n in names if n not in cache or now - cache[n].get("t", 0) > COMMONS_MAX_AGE})
    if todo:
        print(f"  Commons: fetching metadata for {len(todo)} files ({(len(todo) + BATCH - 1) // BATCH} requests)")
    for i in range(0, len(todo), BATCH):
        chunk = todo[i:i + BATCH]
        data = _get(COMMONS, {
            "action": "query", "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": 250,
            "iiextmetadatafilter": "|".join(FIELDS), "iiextmetadatalanguage": "en", "redirects": 1,
            "titles": "|".join("File:" + n for n in chunk), "format": "json", "formatversion": 2, "maxlag": 5,
        }, timeout=60)
        q = data.get("query", {})
        # map returned titles back to the names we asked for (normalization and redirects)
        back = {"File:" + n: n for n in chunk}
        for step in q.get("normalized", []) + q.get("redirects", []):
            if step["from"] in back:
                back[step["to"]] = back[step["from"]]
        seen = set()
        for page in q.get("pages", []):
            name = back.get(page["title"])
            if name is None:
                continue
            seen.add(name)
            ii = (page.get("imageinfo") or [None])[0]
            if page.get("missing") or not ii:
                cache[name] = {"t": now, "missing": True}
                continue
            meta = ii.get("extmetadata") or {}
            cache[name] = {
                "t": now, "thumb": ii.get("thumburl"), "desc": ii.get("descriptionurl"),
                **{k: meta[k]["value"] for k in FIELDS if k in meta},
            }
        for name in chunk:
            if name not in seen:
                cache[name] = {"t": now, "missing": True}
        if (i // BATCH) % 10 == 9 or i + BATCH >= len(todo):
            IMAGEINFO_CACHE.write_text(json.dumps(cache, ensure_ascii=False))
    return {n: cache[n] for n in names if n in cache}


_TAGS = re.compile(r"<[^>]+>")


def plain(text: str | None) -> str:
    s = html.unescape(_TAGS.sub(" ", text or ""))
    s = re.sub(r"\s+", " ", s).strip()
    return s[:157] + "..." if len(s) > 160 else s


def license_verdict(rec: dict) -> str | None:
    """None when the file is usable (free, commercial use allowed); otherwise the skip reason."""
    if rec.get("missing"):
        return "file missing on Commons"
    if not rec.get("thumb"):
        return "no thumbnail"
    if str(rec.get("NonFree", "")).lower() in ("true", "1"):
        return "non-free"
    code = str(rec.get("License", "")).strip().lower()
    short = plain(rec.get("LicenseShortName")).lower()
    names = [code, short.replace(" ", "-")]
    if not code and not short:
        return "no license metadata"
    if any(re.search(r"(^|-)(nc|nd)(-|$)", n) for n in names):
        return "non-commercial or no-derivatives"
    for n in names:
        if n == "cc0" or n.startswith("cc0-") or n.startswith("pd") or n.startswith("public-domain"):
            return None
        if re.match(r"^cc-by(-sa)?(-\d|$)", n):
            return None
    return "other license"


def previous_photos(league: str) -> dict[str, str]:
    """Wikimedia headshots in the players.json currently on disk (to restore if this run skips photos)."""
    path = OUT / league / "players.json"
    if not path.exists():
        return {}
    try:
        return {p["id"]: p["hs"] for p in json.loads(path.read_text())
                if any(h in p.get("hs", "") for h in WIKIMEDIA_HOSTS)}
    except (ValueError, KeyError, TypeError):
        return {}


def _rewrite_players(league: str, photos: dict[str, str]) -> tuple[int, int]:
    path = OUT / league / "players.json"
    players = json.loads(path.read_text())
    n = 0
    for p in players:
        if p["id"] in photos:
            p["hs"] = photos[p["id"]]
            n += 1
    write_json(f"{league}/players.json", players)
    return n, len(players)


def restore(league: str, previous: dict[str, str]) -> int:
    """Reapply the previous run's Wikimedia headshots (credits files are left as they were)."""
    if not previous:
        return 0
    n, _ = _rewrite_players(league, previous)
    return n


def _thumb(url: str) -> str:
    return url.split("?", 1)[0]  # drop utm_* tracking parameters


def apply(league: str, id_map: dict[str, str] | None = None) -> dict:
    """Attach Wikimedia photos to players.json for a league and write credits/{league}.json.

    id_map maps our player id to the external id Wikidata uses (NFL: GSIS -> PFR). None means identical.
    """
    players = json.loads((OUT / league / "players.json").read_text())
    images = wikidata_images(league)
    wanted: dict[str, list[str]] = {}
    for p in players:
        ext = p["id"] if id_map is None else id_map.get(p["id"])
        if ext and ext in images:
            wanted[p["id"]] = images[ext]
    info = commons_info(sorted({n for names in wanted.values() for n in names}))

    skipped: Counter = Counter()
    photos: dict[str, str] = {}
    credits = []
    names_by_id = {p["id"]: p["n"] for p in players}
    for pid, names in wanted.items():
        for name in names:  # first usable file wins
            rec = info.get(name, {"missing": True})
            reason = license_verdict(rec)
            if reason:
                skipped[reason] += 1
                continue
            photos[pid] = _thumb(rec["thumb"])
            credit = {"id": pid, "name": names_by_id[pid], "author": plain(rec.get("Artist")) or "Unknown author",
                      "license": plain(rec.get("LicenseShortName")) or rec.get("License") or "Public domain",
                      "file": rec.get("desc") or f"https://commons.wikimedia.org/wiki/File:{name.replace(' ', '_')}"}
            if rec.get("LicenseUrl"):
                credit["licenseUrl"] = rec["LicenseUrl"]
            credits.append(credit)
            break

    credits.sort(key=lambda c: c["name"])
    n, total = _rewrite_players(league, photos)
    size = write_json(f"credits/{league}.json", credits)
    print(f"  {league.upper()} photos: {n}/{total} players ({n / max(total, 1):.0%}); "
          f"{len(wanted)} matched on Wikidata; skipped files: {dict(skipped) or 'none'}; credits {size / 1024:.0f} KB")
    return {"players": n, "total": total, "matched": len(wanted), "skipped": dict(skipped)}
