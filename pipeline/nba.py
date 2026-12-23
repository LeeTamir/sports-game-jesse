"""NBA: Basketball-Reference-derived dataset for history + ESPN for the in-progress season."""
from __future__ import annotations

import re
import os
from collections import Counter, defaultdict
from datetime import date

import pandas as pd

from common import fetch, fetch_json, load_override, nba_label, norm_name, today_iso, write_json, clean

DATASET = "https://raw.githubusercontent.com/sumitrodatta/bball-reference-datasets/master/Data/"
DATASET_COMMITS = "https://api.github.com/repos/sumitrodatta/bball-reference-datasets/commits?path=Data&per_page=1"
FIRST_SEASON = 1951  # 1950-51
COLS = ["g", "mp", "pts", "trb", "ast", "stl", "blk", "fg3", "ft", "tov"]
SRC_COLS = {"g": "g", "mp": "mp", "pts": "pts", "trb": "trb", "ast": "ast", "stl": "stl",
            "blk": "blk", "fg3": "x3p", "ft": "ft", "tov": "tov"}
MULTI_TEAM = re.compile(r"^(TOT|\dTM)$")

# ESPN team abbreviations -> Basketball-Reference abbreviations
ESPN_TEAM = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS",
             "BKN": "BRK", "PHX": "PHO", "CHA": "CHO"}


def csv(name: str) -> pd.DataFrame:
    path = fetch(DATASET + name.replace(" ", "%20"), "nba_" + name.replace(" ", "_"), max_age_hours=20)
    return pd.read_csv(path)


def season_status(today: date) -> tuple[int, bool]:
    """(current season id, in progress?). Season 2027 = 2026-27."""
    season = today.year + 1 if today.month >= 7 else today.year
    in_progress = today.month >= 10 or today.month <= 3 or (today.month == 4 and today.day <= 16)
    if today.month == 10 and today.day < 20:
        in_progress = False
    return season, in_progress


def collapse_traded(df: pd.DataFrame) -> pd.DataFrame:
    """One row per (season, player): the combined row for traded players, team = last team."""
    df = df.reset_index(drop=True)
    df["_order"] = range(len(df))
    singles = df[~df.team.astype(str).str.match(MULTI_TEAM)]
    last_team = singles.sort_values("_order").groupby(["season", "player_id"]).team.last()
    teams = singles.sort_values("_order").groupby(["season", "player_id"]).team.agg(list)
    combined = df[df.team.astype(str).str.match(MULTI_TEAM)].set_index(["season", "player_id"])
    single_rows = singles.set_index(["season", "player_id"])
    single_rows = single_rows[~single_rows.index.duplicated(keep="last") & ~single_rows.index.isin(combined.index)]
    out = pd.concat([combined, single_rows])
    out = out[~out.index.duplicated(keep="first")]
    out["team"] = last_team.reindex(out.index).fillna(out["team"]).values
    out["teams"] = teams.reindex(out.index).values
    return out.reset_index()


def espn_current(season: int) -> tuple[pd.DataFrame, int | None]:
    url = ("https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete"
           f"?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=1000"
           f"&sort=offensive.avgPoints:desc&season={season}&seasontype=2")
    d = fetch_json(url, f"espn_nba_{season}.json", max_age_hours=6)
    names = {c["name"]: c["names"] for c in d["categories"]}
    rows = []
    for a in d["athletes"]:
        ath = a["athlete"]
        vals = {}
        for c in a["categories"]:
            for k, v in zip(names[c["name"]], c.get("totals", [])):
                vals[k] = v
        def num(k):
            try:
                return float(str(vals.get(k, "")).replace(",", ""))
            except ValueError:
                return None
        team = ath.get("teamShortName") or ""
        rows.append({
            "espn_id": str(ath["id"]), "player": ath["displayName"],
            "team": ESPN_TEAM.get(team, team), "pos": (ath.get("position") or {}).get("abbreviation"),
            "headshot": (ath.get("headshot") or {}).get("href"),
            "g": num("gamesPlayed"), "mp": num("minutes"), "pts": num("points"), "trb": num("rebounds"),
            "ast": num("assists"), "stl": num("steals"), "blk": num("blocks"),
            "fg3": num("threePointFieldGoalsMade"), "ft": num("freeThrowsMade"), "tov": num("turnovers"),
        })
    df = pd.DataFrame(rows)
    df = df[df.g.fillna(0) > 0]
    # games so far: median team games played from standings
    games = None
    try:
        st = fetch_json(f"https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season={season}",
                        f"espn_nba_standings_{season}.json", max_age_hours=6)
        gp = []
        for conf in st.get("children", []):
            for e in conf["standings"]["entries"]:
                s = {x["name"]: x.get("value") for x in e["stats"]}
                gp.append((s.get("wins") or 0) + (s.get("losses") or 0))
        if gp:
            games = int(sorted(gp)[len(gp) // 2])
    except Exception as e:  # standings are optional
        print("  ! standings unavailable:", e)
    if not games:
        games = int(df.groupby("team").g.max().median())
    return df, games


def match_espn(espn: pd.DataFrame, bbref_recent: pd.DataFrame) -> dict[str, str]:
    """Map ESPN athlete ids to Basketball-Reference ids by normalized name (team breaks ties)."""
    overrides = load_override("espn_to_bbref.json", {})
    by_name = defaultdict(list)
    for r in bbref_recent.itertuples():
        by_name[norm_name(r.player)].append((r.player_id, r.team, r.season))
    out, unmatched = {}, []
    for r in espn.itertuples():
        if r.espn_id in overrides:
            out[r.espn_id] = overrides[r.espn_id]
            continue
        cands = {pid for pid, _, _ in by_name.get(norm_name(r.player), [])}
        if len(cands) == 1:
            out[r.espn_id] = cands.pop()
            continue
        if len(cands) > 1:
            on_team = {pid for pid, tm, _ in by_name[norm_name(r.player)] if tm == r.team}
            if len(on_team) == 1:
                out[r.espn_id] = on_team.pop()
                continue
        # loose: same last name + first initial + team
        n = norm_name(r.player).split()
        loose = {pid for key, lst in by_name.items() for pid, tm, _ in lst
                 if tm == r.team and key.split() and key.split()[-1] == n[-1] and key[0] == n[0][0]}
        if len(loose) == 1:
            out[r.espn_id] = loose.pop()
            continue
        out[r.espn_id] = f"espn{r.espn_id}"
        unmatched.append(f"{r.player} ({r.team})")
    if unmatched:
        print(f"  ! {len(unmatched)} ESPN players without a bbref id (kept with espn ids): {', '.join(unmatched[:12])}")
    return out


def build(today: date) -> dict:
    print("NBA: loading dataset")
    tot = csv("Player Totals.csv")
    tot = tot[(tot.lg == "NBA") & (tot.season >= FIRST_SEASON)]
    summaries = csv("Team Summaries.csv")
    summaries = summaries[(summaries.lg == "NBA") & (summaries.team != "League Average")]
    season_games = (summaries.w + summaries.l).groupby(summaries.season).max().to_dict()

    cur_season, in_progress = season_status(today)
    df = collapse_traded(tot)
    df = df.rename(columns={"x3p": "fg3"})

    as_of_dataset = None
    try:
        commits = fetch_json(DATASET_COMMITS, "nba_dataset_commits.json", max_age_hours=20)
        as_of_dataset = commits[0]["commit"]["committer"]["date"][:10]
    except Exception:
        pass

    headshots: dict[str, str] = {}
    current_source = "dataset"
    as_of = as_of_dataset or today_iso()
    if in_progress:
        try:
            espn, games_so_far = espn_current(cur_season)
            recent = df[df.season >= cur_season - 3][["player", "player_id", "team", "season"]]
            ids = match_espn(espn, recent)
            espn["player_id"] = espn.espn_id.map(ids)
            espn["season"] = cur_season
            espn["teams"] = espn.team.map(lambda t: [t])
            # Headshot hotlinks are off by default: ESPN's terms bar commercial reuse (docs/LICENSING.md).
            for r in espn.itertuples() if os.environ.get("INCLUDE_HEADSHOTS") == "1" else []:
                if r.headshot:
                    headshots[r.player_id] = r.headshot
            df = pd.concat([df[df.season != cur_season], espn[["season", "player_id", "player", "team", "teams", "pos"] + COLS]])
            season_games[cur_season] = games_so_far
            current_source = "espn"
            as_of = today_iso()
            print(f"  ESPN {cur_season}: {len(espn)} players, {games_so_far} team games so far")
        except Exception as e:
            print("  ! ESPN fetch failed, using dataset snapshot for current season:", e)

    # ---- season files ----
    seasons_meta = []
    for season, grp in df.groupby("season"):
        season = int(season)
        avail = [c for c in COLS if grp[c].notna().mean() > 0.9]
        rows = []
        for r in grp.itertuples():
            rows.append([r.player_id, r.team] + [clean(getattr(r, c)) if c in avail else None for c in COLS])
        complete = not (season == cur_season and in_progress)
        meta = {"season": season, "label": nba_label(season), "games": int(season_games.get(season, 82)),
                "complete": complete, "stats": [c for c in avail if c not in ("g",)]}
        write_json(f"nba/seasons/{season}.json", {**meta, "cols": COLS, "rows": rows})
        seasons_meta.append(meta)

    # ---- players index ----
    career = csv("Player Career Info.csv").set_index("player_id")
    players = []
    for pid, grp in df.groupby("player_id"):
        team_games = Counter()
        for r in grp.itertuples():
            ts = r.teams if isinstance(r.teams, list) and r.teams else [r.team]
            for t in ts:
                team_games[t] += (r.g or 0) / len(ts)
        name = grp.sort_values("season").player.iloc[-1]
        pos = grp.pos.dropna().astype(str).str.split("-").str[0]
        info = career.loc[pid] if pid in career.index else None
        players.append({
            "id": pid, "n": name,
            "f": int(grp.season.min()), "t": int(grp.season.max()),
            "p": pos.mode().iloc[0] if len(pos) else None,
            "tm": [t for t, _ in team_games.most_common(3)],
            "gp": int(grp.g.fillna(0).sum()),
            **({"a": aka} if (aka := [x for x in grp.player.dropna().unique().tolist() if x != name]) else {}),
            **({"hs": headshots[pid]} if pid in headshots else {}),
            **({"hof": True} if info is not None and bool(info.get("hof")) is True else {}),
        })
    write_json("nba/players.json", players)
    print(f"  wrote {len(seasons_meta)} seasons, {len(players)} players")

    return {
        "meta": {"league": "nba", "name": "NBA", "seasons": seasons_meta, "current": cur_season,
                 "inProgress": in_progress, "asOf": as_of, "currentSource": current_source,
                 "datasetAsOf": as_of_dataset},
        "df": df, "season_games": season_games, "headshots": headshots, "cur_season": cur_season,
        "in_progress": in_progress,
    }
