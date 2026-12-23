"""Build all game data into web/public/data.

Usage: python build.py [--league nba|nfl] [--today YYYY-MM-DD] [--skip-photos]
"""
from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timezone

import bidpool
import nba
import nfl
import wikimedia
from common import OUT, write_json

SOURCES = {
    "nba": [
        {"name": "Basketball-Reference.com via sumitrodatta/bball-reference-datasets", "url": "https://www.basketball-reference.com/"},
        {"name": "ESPN (in-progress season)", "url": "https://www.espn.com/nba/stats"},
    ],
    "nfl": [{"name": "nflverse (CC-BY 4.0)", "url": "https://github.com/nflverse/nflverse-data"}],
}
PHOTO_SOURCE = {"name": "Wikimedia Commons (photo credits on the Credits page)", "url": "https://commons.wikimedia.org"}


def add_photos(results: dict, previous: dict[str, dict[str, str]], skip: bool) -> dict[str, int]:
    """Attach Wikimedia Commons photos. A failure never fails the build: the previous photos are kept."""
    counts = {}
    for lg, res in results.items():
        if skip:
            counts[lg] = wikimedia.restore(lg, previous[lg])
            print(f"  {lg.upper()} photos skipped (--skip-photos); kept {counts[lg]} from the previous build")
            continue
        try:
            id_map = None
            if lg == "nfl":
                bios = res["bios"]
                id_map = bios.pfr_id.dropna().astype(str).to_dict()
            counts[lg] = wikimedia.apply(lg, id_map)["players"]
        except wikimedia.WikimediaRejected as e:
            print(f"  ! Wikimedia rejected the request; not retrying: {e}")
            counts[lg] = wikimedia.restore(lg, previous[lg])
            skip = True
        except Exception as e:  # noqa: BLE001 - photos are optional
            print(f"  ! {lg.upper()} photos failed, keeping previous photos and credits: {e!r}")
            counts[lg] = wikimedia.restore(lg, previous[lg])
    return counts


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", choices=["nba", "nfl"], action="append")
    ap.add_argument("--today", help="override today's date (testing)")
    ap.add_argument("--skip-photos", action="store_true", help="don't query Wikimedia; keep the previous photos")
    args = ap.parse_args()
    today = date.fromisoformat(args.today) if args.today else datetime.now(timezone.utc).date()
    leagues = args.league or ["nba", "nfl"]

    meta_path = OUT / "meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {"leagues": {}}
    previous_photos = {lg: wikimedia.previous_photos(lg) for lg in leagues}
    results = {}
    if "nba" in leagues:
        results["nba"] = nba.build(today)
    if "nfl" in leagues:
        results["nfl"] = nfl.build(today)
    bidpool.build(results.get("nba"), results.get("nfl"))
    print("Photos: Wikimedia Commons")
    photos = add_photos(results, previous_photos, args.skip_photos)

    for lg, res in results.items():
        sources = SOURCES[lg] + ([PHOTO_SOURCE] if photos.get(lg) else [])
        meta["leagues"][lg] = {**res["meta"], "sources": sources}
    meta["builtAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    write_json("meta.json", meta)
    print("done:", {lg: m["asOf"] for lg, m in meta["leagues"].items()})


if __name__ == "__main__":
    main()
