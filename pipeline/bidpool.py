"""Blind Bid Five player pools: positions, data-derived ratings, and trivia clues.

Ratings and clues are computed from the same stats the other games use, so they can be checked
against the source instead of being typed in from memory. Hand-written extras and rating overrides
live in overrides/clues.json and overrides/ratings.json.
"""
from __future__ import annotations

from collections import Counter, defaultdict

import pandas as pd

from common import load_override, nba_label, write_json
from nba import csv as nba_csv
from nfl import SLOT as NFL_SLOT

NBA_SLOTS = ["PG", "SG", "SF", "PF", "C"]
NFL_SLOTS = ["QB", "RB", "WR", "TE", "DEF"]
POOL_SIZE = {"alltime": 60, "current": 45}

NFL_TEAMS = {
    "ARI": "Cardinals", "ATL": "Falcons", "BAL": "Ravens", "BUF": "Bills", "CAR": "Panthers", "CHI": "Bears",
    "CIN": "Bengals", "CLE": "Browns", "DAL": "Cowboys", "DEN": "Broncos", "DET": "Lions", "GB": "Packers",
    "HOU": "Texans", "IND": "Colts", "JAX": "Jaguars", "KC": "Chiefs", "LA": "Rams (LA)", "LAC": "Chargers (LA)",
    "LV": "Raiders (LV)", "MIA": "Dolphins", "MIN": "Vikings", "NE": "Patriots", "NO": "Saints", "NYG": "Giants",
    "NYJ": "Jets", "OAK": "Raiders (Oakland)", "PHI": "Eagles", "PIT": "Steelers", "SD": "Chargers (San Diego)",
    "SEA": "Seahawks", "SF": "49ers", "STL": "Rams (St. Louis)", "TB": "Buccaneers", "TEN": "Titans",
    "WAS": "Washington",
}
ORD = lambda n: f"{n}{'th' if 11 <= n % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def curve(scores: pd.Series) -> pd.Series:
    """Map scores within one position pool to ratings 70-99 (best player = 99)."""
    lo, hi = scores.min(), scores.max()
    if hi <= lo:
        return pd.Series(85, index=scores.index)
    return (70 + 29 * ((scores - lo) / (hi - lo)) ** 0.7).round().astype(int)


def pick_pool(scored: pd.DataFrame, slots: list[str], size: int) -> pd.DataFrame:
    parts = []
    for slot in slots:
        s = scored[scored.slot == slot].nlargest(size, "score").copy()
        s["rating"] = curve(s.score)
        parts.append(s)
    return pd.concat(parts)


def apply_overrides(cards: list[dict], league: str) -> list[dict]:
    clues = load_override("clues.json", {}).get(league, {})
    ratings = load_override("ratings.json", {}).get(league, {})
    for c in cards:
        c["clues"] = c["clues"] + clues.get(c["id"], [])
        if c["id"] in ratings:
            c["rating"] = int(ratings[c["id"]])
    return cards


# ------------------------------------------------------------------ NBA
def nba_pool(nba: dict) -> dict:
    df = nba["df"].copy()
    games = nba["season_games"]
    cur = nba["cur_season"]
    adv = nba_csv("Advanced.csv")
    adv = adv[(adv.lg == "NBA") & adv.team.astype(str).str.match(r"^(TOT|\dTM)$|^[A-Z]{3}$")]
    adv = adv.sort_values("g").drop_duplicates(["season", "player_id"], keep="last")  # combined row has most games
    career = nba_csv("Player Career Info.csv").set_index("player_id")
    allstar = nba_csv("All-Star Selections.csv")
    allstar = allstar[allstar.lg == "NBA"].groupby("player_id").season.count()
    awards = nba_csv("Player Award Shares.csv")
    awards = awards[awards.winner.astype(str).str.upper() == "TRUE"]
    eos = nba_csv("End of Season Teams.csv")
    eos = eos[eos.lg == "NBA"]
    draft = nba_csv("Draft Pick History.csv")
    draft = draft[draft.lg == "NBA"].drop_duplicates("player_id").set_index("player_id")
    names = nba_csv("Team Abbrev.csv").sort_values("season").drop_duplicates("abbreviation", keep="last")
    team_name = dict(zip(names.abbreviation, names.team))

    df["pg"] = df.season.map(games)
    for c in ["pts", "trb", "ast", "stl", "blk", "tov", "fg3", "mp"]:
        df[c + "_pg"] = df[c] / df.g
    df["qual"] = df.g >= 0.7 * df.pg

    # league leaders (qualified per-game) for clues
    leads = defaultdict(list)
    for (season, ), grp in df[df.qual].groupby(["season"]):
        for c, label in [("pts", "scoring"), ("trb", "rebounding"), ("ast", "assists"), ("stl", "steals"), ("blk", "blocks")]:
            col = grp[c + "_pg"].dropna()
            if len(col):
                for pid in grp.loc[col[col == col.max()].index, "player_id"]:
                    leads[pid].append((label, int(season)))

    # position slot: most games at a position (first listed)
    pos = df.dropna(subset=["pos"]).assign(p=lambda x: x.pos.astype(str).str.split("-").str[0])
    pos = pos[pos.p.isin(NBA_SLOTS)].groupby(["player_id", "p"]).g.sum().reset_index()
    slot = pos.sort_values("g").drop_duplicates("player_id", keep="last").set_index("player_id").p

    # all-time score: career win shares + best five seasons
    ws = adv.groupby("player_id").ws
    alltime = pd.DataFrame({"career": ws.sum(), "top5": ws.apply(lambda s: s.nlargest(5).sum())})
    # accolades capture peak and reputation that win shares alone miss
    eos_nba = eos[eos.type == "All-NBA"]
    bonus = (allstar.reindex(alltime.index).fillna(0) * 1.0
             + eos_nba.groupby("player_id").season.count().reindex(alltime.index).fillna(0) * 2.0
             + eos_nba[eos_nba.number_tm == "1st"].groupby("player_id").season.count().reindex(alltime.index).fillna(0) * 2.0
             + awards[awards.award == "nba mvp"].groupby("player_id").season.count().reindex(alltime.index).fillna(0) * 8.0)
    alltime["score"] = 0.35 * alltime.career + alltime.top5 + bonus

    # current score: box-score composite, recent form weighted
    df["box"] = (df.pts + 1.2 * df.trb.fillna(0) + 1.5 * df.ast.fillna(0) + 2 * df.stl.fillna(0)
                 + 2 * df.blk.fillna(0) - df.tov.fillna(0)) / df.g * (df.g / (0.7 * df.pg)).clip(upper=1)
    now = df[(df.season == cur) & (df.g >= 0.2 * df.pg)].set_index("player_id").box
    prev = df[df.season == cur - 1].set_index("player_id").box
    current = pd.DataFrame({"now": now}).join(prev.rename("prev"))
    current["score"] = current.now.where(current.prev.isna(), 0.6 * current.now + 0.4 * current.prev)

    by_player = {pid: g.sort_values("season") for pid, g in df.groupby("player_id")}
    adv_by = {pid: g for pid, g in adv.groupby("player_id")}

    def line(r) -> str:
        parts = [f"{r.pts_pg:.1f} PTS"]
        for c, lab in [("trb", "REB"), ("ast", "AST"), ("stl", "STL"), ("blk", "BLK")]:
            v = getattr(r, c + "_pg")
            if v == v:
                parts.append(f"{v:.1f} {lab}")
        return f"{nba_label(int(r.season))} · {int(r.g)} G · " + " · ".join(parts)

    def card(pid: str, scope: str, rating: int, sl: str) -> dict:
        seasons = by_player[pid]
        info = career.loc[pid] if pid in career.index else None
        clues = []
        aw = awards[awards.player_id == pid]
        for code, label in [("nba mvp", "MVP"), ("nba dpoy", "Defensive Player of the Year"),
                            ("nba roy", "Rookie of the Year"), ("nba smoy", "Sixth Man of the Year"),
                            ("nba mip", "Most Improved Player")]:
            yrs = sorted(aw[aw.award == code].season.astype(int))
            if yrs:
                clues.append(f"Won {label} ({', '.join(nba_label(y) for y in yrs)})" if len(yrs) <= 3
                             else f"{len(yrs)}× {label}")
        n_as = int(allstar.get(pid, 0))
        if n_as:
            clues.append(f"{n_as}× All-Star")
        allnba = eos[(eos.player_id == pid) & (eos.type == "All-NBA")]
        if len(allnba):
            first = int((allnba.number_tm == "1st").sum())
            clues.append(f"{len(allnba)}× All-NBA" + (f" ({first} First Team)" if first else ""))
        if pid in leads:
            cats = Counter(l for l, _ in leads[pid])
            cat, n = cats.most_common(1)[0]
            yrs = [s for l, s in leads[pid] if l == cat]
            clues.append(f"Led the league in {cat} {n}×" if n > 1 else f"Led the league in {cat} in {nba_label(yrs[0])}")
        if pid in draft.index:
            d = draft.loc[pid]
            if d.overall_pick == d.overall_pick:
                clues.append(f"Drafted #{int(d.overall_pick)} overall in {int(d.season)}")
        if info is not None and bool(info.get("hof")) is True:
            clues.append("Inducted into the Hall of Fame")
        teams = Counter()
        for r in seasons.itertuples():
            for t in (r.teams if isinstance(r.teams, list) and r.teams else [r.team]):
                teams[t] += 1
        top = [team_name.get(t, t) for t, _ in teams.most_common(3)]
        clues.append(f"Played for the {top[0]}" if len(teams) == 1 else f"Teams include the {', '.join(top)}")
        first, last = int(seasons.season.min()), int(seasons.season.max())
        clues.append(f"Rookie season: {nba_label(first)} · {seasons.season.nunique()} seasons")
        g = seasons.g.sum()
        clues.append(f"Career: {seasons.pts.sum() / g:.1f} PPG, {seasons.trb.sum() / g:.1f} RPG, "
                     f"{seasons.ast.sum() / g:.1f} APG over {int(g)} games")
        if info is not None and info.get("ht_in_in") == info.get("ht_in_in"):
            h = int(info["ht_in_in"])
            colleges = str(info.get("colleges") or "")
            clues.append(f"Listed at {h // 12}'{h % 12}\"" + (f" · college: {colleges.split(',')[0]}" if colleges and colleges != "nan" else ""))
        # best season for the stat-line hint
        a = adv_by.get(pid)
        if scope == "current":
            pick = seasons[seasons.season >= cur - 1]
            best = pick.loc[pick.box.idxmax()]
        elif a is not None and len(a):
            best_season = int(a.loc[a.ws.idxmax()].season)
            best = seasons[seasons.season == best_season].iloc[0] if (seasons.season == best_season).any() else seasons.loc[seasons.box.idxmax()]
        else:
            best = seasons.loc[seasons.box.idxmax()]
        return {"id": pid, "name": seasons.player.iloc[-1], "slot": sl, "rating": int(rating),
                "years": [first, last], "clues": clues, "best": line(best)}

    out = {}
    for scope, scored in [("alltime", alltime), ("current", current)]:
        s = scored.join(slot.rename("slot"), how="inner").dropna(subset=["score"]).reset_index()
        s = s[s.player_id.isin(by_player.keys())]
        pool = pick_pool(s, NBA_SLOTS, POOL_SIZE[scope])
        out[scope] = apply_overrides([card(r.player_id, scope, r.rating, r.slot) for r in pool.itertuples()], "nba")
    return out


# ------------------------------------------------------------------ NFL
def nfl_production(df: pd.DataFrame) -> pd.Series:
    qb = df.pass_yds / 25 + df.pass_td * 4 - df.int_thrown * 2 + df.rush_yds / 10 + df.rush_td * 6
    rb = (df.rush_yds + df.rec_yds) / 10 + (df.rush_td + df.rec_td) * 6 + df.rec * 0.5
    wr = df.rec * 0.5 + df.rec_yds / 10 + df.rec_td * 6
    de = df.sacks * 5 + df.def_int * 6 + df.solo * 0.4
    return qb.where(df.slot == "QB", rb.where(df.slot == "RB", wr.where(df.slot.isin(["WR", "TE"]), de)))


def nfl_pool(nfl: dict) -> dict:
    df = nfl["df"].copy()
    bios = nfl["bios"]
    cur = nfl["cur_season"]
    df["slot"] = df.group.map(NFL_SLOT)
    slot = df.dropna(subset=["slot"]).groupby(["player_id", "slot"]).g.sum().reset_index()
    slot = slot.sort_values("g").drop_duplicates("player_id", keep="last").set_index("player_id").slot
    df = df.drop(columns="slot").join(slot, on="player_id").dropna(subset=["slot"])
    df["prod"] = nfl_production(df)

    p = df.groupby("player_id")["prod"]
    alltime = pd.DataFrame({"career": p.sum(), "top5": p.apply(lambda s: s.nlargest(5).sum())})
    alltime["score"] = 0.5 * alltime.career + alltime.top5
    games_so_far = max(1, int(df[df.season == cur].g.max() or 1))
    full = 17
    now = df[df.season == cur].set_index("player_id")["prod"] * (full / games_so_far)
    prev = df[df.season == cur - 1].set_index("player_id")["prod"]
    current = pd.DataFrame({"now": now}).join(prev.rename("prev"))
    current["score"] = current.now.where(current.prev.isna(), 0.65 * current.now + 0.35 * current.prev)

    leaders = defaultdict(list)
    for (season,), grp in df.groupby(["season"]):
        for c, lab in [("pass_yds", "passing yards"), ("rush_yds", "rushing yards"), ("rec_yds", "receiving yards"),
                       ("sacks", "sacks"), ("def_int", "interceptions")]:
            m = grp[c].max()
            if m > 0:
                for pid in grp[grp[c] == m].player_id:
                    leaders[pid].append((lab, int(season)))
    by_player = {pid: g.sort_values("season") for pid, g in df.groupby("player_id")}

    def line(r, sl) -> str:
        if sl == "QB":
            s = f"{int(r.pass_yds):,} pass yds · {int(r.pass_td)} TD · {int(r.int_thrown)} INT · {int(r.rush_yds)} rush yds"
        elif sl == "RB":
            s = f"{int(r.rush_yds):,} rush yds · {int(r.rush_td)} rush TD · {int(r.rec)} rec · {int(r.rec_yds)} rec yds"
        elif sl in ("WR", "TE"):
            s = f"{int(r.rec)} rec · {int(r.rec_yds):,} yds · {int(r.rec_td)} TD"
        else:
            s = f"{r.sacks:g} sacks · {int(r.def_int)} INT · {int(r.solo)} solo tackles"
        return f"{int(r.season)} · {int(r.g)} G · {s}"

    def card(pid: str, scope: str, rating: int, sl: str) -> dict:
        seasons = by_player[pid]
        b = bios.loc[pid] if pid in bios.index else None
        clues = []
        if pid in leaders:
            lab, yr = leaders[pid][0]
            n = len([1 for l, _ in leaders[pid] if l == lab])
            clues.append(f"Led the NFL in {lab} {n}×" if n > 1 else f"Led the NFL in {lab} in {yr}")
        if b is not None:
            if b.get("draft_round") == b.get("draft_round") and b.get("draft_round"):
                clues.append(f"Drafted in round {int(b.draft_round)} (#{int(b.draft_pick)} overall) in {int(b.draft_year)}")
            elif b.get("rookie_season") == b.get("rookie_season") and int(b.rookie_season) >= 1999:
                clues.append("Went undrafted")
            if isinstance(b.get("college_name"), str):
                clues.append(f"College: {b.college_name}")
            if b.get("height") == b.get("height") and b.get("weight") == b.get("weight"):
                h = int(b.height)
                clues.append(f"Listed at {h // 12}'{h % 12}\", {int(b.weight)} lbs")
        teams = Counter()
        for r in seasons.itertuples():
            teams[r.team] += 1
        top = [NFL_TEAMS.get(t, t) for t, _ in teams.most_common(3)]
        clues.append(f"Spent entire career with the {top[0]}" if len(teams) == 1 else f"Teams include the {', '.join(top)}")
        first, last = int(seasons.season.min()), int(seasons.season.max())
        clues.append(f"First season with stats: {first} · {seasons.season.nunique()} seasons")
        if sl == "QB":
            clues.append(f"Career: {int(seasons.pass_yds.sum()):,} passing yards, {int(seasons.pass_td.sum())} TD")
            k = int((seasons.pass_yds >= 4000).sum())
            if k:
                clues.append(f"{k} season{'s' if k > 1 else ''} with 4,000+ passing yards")
        elif sl == "RB":
            clues.append(f"Career: {int(seasons.rush_yds.sum()):,} rushing yards, {int(seasons.rush_td.sum())} rushing TD")
            k = int((seasons.rush_yds >= 1000).sum())
            if k:
                clues.append(f"{k} season{'s' if k > 1 else ''} with 1,000+ rushing yards")
        elif sl in ("WR", "TE"):
            clues.append(f"Career: {int(seasons.rec.sum())} catches, {int(seasons.rec_yds.sum()):,} yards, {int(seasons.rec_td.sum())} TD")
            k = int((seasons.rec_yds >= 1000).sum())
            if k:
                clues.append(f"{k} season{'s' if k > 1 else ''} with 1,000+ receiving yards")
        else:
            pos = seasons.pos.dropna()
            clues.append(f"Career: {seasons.sacks.sum():g} sacks, {int(seasons.def_int.sum())} INT, "
                         f"{int(seasons.solo.sum())} solo tackles" + (f" · {pos.mode().iloc[0]}" if len(pos) else ""))
        pick = seasons[seasons.season >= cur - 1] if scope == "current" else seasons
        best = pick.loc[pick["prod"].idxmax()]
        return {"id": pid, "name": seasons.player.iloc[-1], "slot": sl, "rating": int(rating),
                "years": [first, last], "clues": clues, "best": line(best, sl)}

    out = {}
    for scope, scored in [("alltime", alltime), ("current", current)]:
        s = scored.join(slot.rename("slot"), how="inner").dropna(subset=["score"]).reset_index()
        pool = pick_pool(s, NFL_SLOTS, POOL_SIZE[scope])
        out[scope] = apply_overrides([card(r.player_id, scope, r.rating, r.slot) for r in pool.itertuples()], "nfl")
    return out


def build(nba: dict | None, nfl: dict | None) -> None:
    for league, data, fn, slots in [("nba", nba, nba_pool, NBA_SLOTS), ("nfl", nfl, nfl_pool, NFL_SLOTS)]:
        if data is None:
            continue
        print(f"Blind Bid Five: {league} pool")
        pools = fn(data)
        thin = [c["id"] for p in pools.values() for c in p if len(c["clues"]) < 3]
        if thin:
            raise SystemExit(f"{league}: players with fewer than 3 clues: {thin[:10]}")
        write_json(f"bid/{league}.json", {"slots": slots, "pools": pools})
        print("  " + ", ".join(f"{k}: {len(v)}" for k, v in pools.items()))
