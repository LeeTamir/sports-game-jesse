# Box Score Games

Pass-and-play sports trivia for 1–6 people on one screen. Three games:

- **Deep Cut 50**: name players in the top N of a stat. Each correct name scores its rank, and three strikes end your run.
- **Rank Roulette**: a random stat, season and rank. Everyone secretly names the player at that rank, and the lowest total distance wins.
- **Blind Bid Five**: an auction draft of mystery players shown only by a hint, building a starting five on a budget.

NBA data covers 1950-51 to now. NFL data covers 1999 to now. Both are regular season only, and the in-progress seasons refresh daily. "Box Score Games" is a working title; change `SITE_NAME` in `web/src/App.tsx`.

## Layout

```
pipeline/            Python: downloads sources, writes static JSON to web/public/data
  build.py           entry point (python build.py [--league nba|nfl])
  nba.py             Basketball-Reference dataset (history) + ESPN (in-progress season)
  nfl.py             nflverse player stats + bios
  bidpool.py         Blind Bid Five pools: positions, formula ratings, generated clues
  wikimedia.py       player photos from Wikimedia Commons (via Wikidata) + credits files (--skip-photos to skip)
  overrides/         hand corrections: ESPN→BBRef ids, extra clues, rating overrides
web/                 Vite + React 19 + TypeScript + Tailwind v4 + Motion
  src/data/          loading, rankings (qualifiers, ties, range modes), accent-insensitive search
  src/engine/        pure, seeded game rules for all three games (+ unit tests)
  src/components/    search combobox, ladder, spinning reel, flip card, court/field, handoff curtain
  src/pages/         one page per game
  src/lib/storage.ts the only place that persists anything (swap for an account backend later)
.github/workflows/   CI, and a daily data refresh that commits new JSON
docs/LICENSING.md    what each data source allows; read before launch
```

## Run it

```sh
cd web && npm install && npm run dev      # data is already in web/public/data
npm test                                   # engine + ranking + search tests
cd ../pipeline && pip install -r requirements.txt && python build.py   # rebuild data (~30 s, cached)
```

## Rules the data follows

- **NBA per-game qualifier:** a player must appear in at least 70% of the season's team games. The in-progress season uses the median team's games so far.
- **Multi-season per-game qualifier:** about half of each season's games in the range, capped at 300.
- **Ranks:** 1 + the number of strictly higher values, so ties share a rank. Per-game values compare at one decimal, matching what the UI shows.
- **Stats missing in early eras** (steals, blocks, turnovers, threes, minutes) are skipped per season. The stat picker disables a stat that doesn't exist anywhere in the chosen range.
- **Player identity:** players are keyed by source IDs (Basketball-Reference IDs for the NBA, GSIS IDs for the NFL). Search ignores accents and punctuation, indexes alternate names, and shows teams and years to tell apart players who share a name.

## Deploying (GitHub Pages)

1. Push this repo to GitHub.
2. In the repo: **Settings > Pages > Source: GitHub Actions**.
3. `.github/workflows/deploy.yml` builds `web/` and publishes it on every push to `main`. The site is served at `https://<user>.github.io/<repo>/`; the build sets the base path from the repo name. For a custom domain or a `<user>.github.io` repo, change `BASE_PATH` to `/` in that workflow.
4. `.github/workflows/refresh-data.yml` runs every morning, commits new stats, and then calls the deploy workflow (commits made by a workflow don't trigger other workflows on their own). It needs **Settings > Actions > General > Workflow permissions: Read and write**.

`web/public/_redirects` and `web/vercel.json` are there if you ever host on Netlify, Cloudflare Pages or Vercel instead.

## Status

**Built:**
- all three games, with every rule in the brief;
- real IDs and duplicate-name handling;
- the data pipeline, with the daily refresh and the "as of" date shown in the app;
- formula ratings and data-generated clues (at least 3 per player, enforced by the build), with clues rotating between appearances;
- no repeats from the previous draft;
- solo personal bests, local game history, share cards, and light and dark themes (Settings on the home screen);
- the Clean design: Geist type, settings-list setup with a live summary, side-by-side season and rank reels, a golf-style Roulette scorecard, and the half-court lineup view.

**Not built yet** (the architecture leaves room for these):
- accounts and cross-device history (`storage.ts` is the seam);
- online rooms (engines are pure reducers with a seeded RNG, so a server can run them);
- daily challenge (seed the RNG from the date);
- more sports, playoff and career modes, timers;
- a user-editable clue database (today it is `overrides/clues.json`).

**Photos:** player photos come from Wikimedia Commons under free licenses (public domain, CC0, CC BY, CC BY-SA), with each author and license listed on the `/credits` page. Coverage is about 62% of NBA and 56% of NFL players; the rest get an initials circle. A free photo license does not clear a player's likeness (publicity) rights: get legal review before monetizing.

**Before a public launch:** settle the issues in `docs/LICENSING.md`. The NBA sources and the ESPN/NFL.com headshots and logos need licensing or replacing. Those headshots stay off (`INCLUDE_HEADSHOTS`).
