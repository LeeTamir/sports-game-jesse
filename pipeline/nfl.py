"""NFL: nflverse regular-season player stats (CC-BY 4.0), 1999 to the current season."""
from __future__ import annotations

import os
from collections import Counter
from datetime import date

import pandas as pd

from common import fetch, fetch_json, write_json, clean

RELEASE = "https://github.com/nflverse/nflverse-data/releases/download/"
RELEASE_API = "https://api.github.com/repos/nflverse/nflverse-data/releases/tags/stats_player"
FIRST_SEASON = 1999
COLS = ["g", "pass_yds", "pass_td", "int_thrown", "rush_yds", "rush_td", "rec", "rec_yds", "rec_td",
        "sacks", "def_int", "solo", "fgm"]
SRC = {"g": "games", "pass_yds": "passing_yards", "pass_td": "passing_tds", "int_thrown": "passing_interceptions",
       "rush_yds": "rushing_yards", "rush_td": "rushing_tds", "rec": "receptions", "rec_yds": "receiving_yards",
       "rec_td": "receiving_tds", "sacks": "def_sacks", "def_int": "def_interceptions",
       "solo": "def_tackles_solo", "fgm": "fg_made"}
SLOT = {"QB": "QB", "RB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "DL": "DEF", "LB": "DEF", "DB": "DEF"}


def season_status(today: date) -> tuple[int, bool]:
    season = today.year if today.month >= 8 else today.year - 1
    in_progress = (today.month >= 9 and not (today.month == 9 and today.day < 4)) or (today.month == 1 and today.day <= 8)
    return season, in_progress


def build(today: date) -> dict:
    print("NFL: loading nflverse")
    cur_season, in_progress = season_status(today)
    assets = {}
    try:
        rel = fetch_json(RELEASE_API, "nfl_release.json", max_age_hours=6)
        assets = {a["name"]: a["updated_at"][:10] for a in rel.get("assets", [])}
    except Exception as e:
        print("  ! release listing unavailable:", e)

    frames = []
    for season in range(FIRST_SEASON, cur_season + 1):
        name = f"stats_player_reg_{season}.csv"
        if assets and name not in assets:
            continue
        fresh = 6 if season == cur_season else 24 * 30
        try:
            path = fetch(RELEASE + "stats_player/" + name, "nfl_" + name, max_age_hours=fresh)
        except RuntimeError as e:
            print("  !", e)
            continue
        raw = pd.read_csv(path, low_memory=False)
        df = pd.DataFrame({k: pd.to_numeric(raw[v], errors="coerce") if v in raw else None for k, v in SRC.items()})
        df["season"] = season
        df["player_id"] = raw.player_id
        df["player"] = raw.player_display_name
        df["team"] = raw.recent_team
        df["pos"] = raw.position
        df["group"] = raw.position_group
        df["headshot"] = raw.headshot_url
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    stat_cols = [c for c in COLS if c != "g"]
    df[stat_cols] = df[stat_cols].fillna(0)
    df = df[(df[stat_cols] != 0).any(axis=1) & df.player_id.astype(str).str.match(r"^\d\d-\d+$")]

    bios = pd.read_csv(fetch(RELEASE + "players/players.csv", "nfl_players.csv", max_age_hours=24 * 7), low_memory=False)
    bios = bios.drop_duplicates("gsis_id").set_index("gsis_id")
    df["player"] = df.player.fillna(df.player_id.map(bios.display_name))
    df = df[df.player.notna()]

    seasons_meta = []
    for season, grp in df.groupby("season"):
        season = int(season)
        rows = [[r.player_id, r.team] + [clean(getattr(r, c)) for c in COLS] for r in grp.itertuples()]
        complete = not (season == cur_season and in_progress)
        meta = {"season": season, "label": str(season), "games": 17 if season >= 2021 else 16,
                "complete": complete, "stats": stat_cols}
        write_json(f"nfl/seasons/{season}.json", {**meta, "cols": COLS, "rows": rows})
        seasons_meta.append(meta)

    include_headshots = os.environ.get("INCLUDE_HEADSHOTS") == "1"  # NFL-hosted images: not licensed (docs/LICENSING.md)
    players = []
    for pid, grp in df.groupby("player_id"):
        grp = grp.sort_values("season")
        team_games = Counter()
        for r in grp.itertuples():
            team_games[r.team] += r.g if r.g == r.g else 1
        pos = grp.pos.dropna()
        p = {"id": pid, "n": grp.player.iloc[-1], "f": int(grp.season.min()), "t": int(grp.season.max()),
             "p": pos.mode().iloc[0] if len(pos) else None, "tm": [t for t, _ in team_games.most_common(3)],
             "gp": int(grp.g.fillna(0).sum())}
        aka = [x for x in grp.player.dropna().unique().tolist() if x != p["n"]]
        if aka:
            p["a"] = aka
        hs = grp.headshot.dropna()
        if include_headshots and len(hs):
            p["hs"] = hs.iloc[-1]
        players.append(p)
    write_json("nfl/players.json", players)
    print(f"  wrote {len(seasons_meta)} seasons, {len(players)} players")

    cur_file = f"stats_player_reg_{int(df.season.max())}.csv"
    return {
        "meta": {"league": "nfl", "name": "NFL", "seasons": seasons_meta, "current": int(df.season.max()),
                 "inProgress": in_progress and int(df.season.max()) == cur_season,
                 "asOf": assets.get(cur_file) or today.isoformat(), "currentSource": "nflverse"},
        "df": df, "bios": bios, "cur_season": int(df.season.max()), "in_progress": in_progress,
    }
