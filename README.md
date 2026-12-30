# Sprivia Games

Pass-and-play sports trivia for 1–6 people on one screen. Three games:

- **Deep Cut 50**: name players in the top N of a stat. Each correct name scores its rank, and three strikes end your run.
- **Rank Roulette**: a random stat, season and rank. Everyone secretly names the player at that rank, and the lowest total distance wins.
- **Blind Bid Five**: an auction draft of mystery players shown only by a hint, building a starting five on a budget.

NBA data covers 1950-51 to now. NFL data covers 1999 to now. Both are regular season only, and the in-progress seasons refresh daily. Live at https://spriviagames.com (Sprivia: sports trivia).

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
  src/daily/         daily puzzles: generator, frozen answer keys, scoring shared with the API, progress
  src/lib/storage.ts the only place that persists anything (swap for an account backend later)
  scripts/daily.ts   writes public/data/daily/YYYY-MM-DD.json a week ahead (npm run daily)
  scripts/pool.ts    writes the Practice and Film Room puzzles, public/data/pool/ (npm run pool)
worker/              Cloudflare Worker: D1 scores API behind "Top x%", and online party rooms (Durable Objects)
.github/workflows/   CI, Pages deploy, the Worker deploy, and a daily refresh that commits new JSON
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
3. `.github/workflows/deploy.yml` builds `web/` and publishes it on every push to `main`, at the custom domain spriviagames.com (repo Settings > Pages > Custom domain; DNS at Cloudflare: four A records to GitHub's Pages addresses and a `www` CNAME to `<user>.github.io`, all "DNS only"). The build's `BASE_PATH` is `/`; without a custom domain set it to `/<repo>/`. The scores Worker fetches puzzles from the domain (`DATA_BASE` in `worker.yml`) and accepts its origin (`ALLOWED_ORIGINS` in `worker/wrangler.toml`).
4. `.github/workflows/refresh-data.yml` runs every morning, commits new stats, and then calls the deploy workflow (commits made by a workflow don't trigger other workflows on their own). It needs **Settings > Actions > General > Workflow permissions: Read and write**.

5. **Daily leaderboard (Cloudflare).** Add repo secrets `CLOUDFLARE_API_TOKEN` (the "Edit Cloudflare Workers" template plus Account > D1 > Edit) and `CLOUDFLARE_ACCOUNT_ID`, and open Workers & Pages once so the account has a workers.dev subdomain. `.github/workflows/worker.yml` creates the D1 database on its first run, applies `worker/schema.sql` and deploys the Worker; the Pages build looks up its address. Without the secrets, the dailies still play, just without "Top x%".

## Online parties

- `/party` starts a room and gives a link (`/party/K7QM2`); friends open it, type a name and land in the lobby. Each person plays on their own phone. The host picks Rank Roulette (everyone guesses each round at once), Deep Cut or Blind Bid Five (both turn-based, with an optional turn timer). For Bid Five the host deals the draft and sends it frozen (the card pool refreshes daily), trimmed to the cards a draft that size could ever draw.
- Each room is a Durable Object in the same Worker (`worker/src/party.ts`), reached over a WebSocket. The room knows no game rules: the host's start message carries the rounds with their frozen answer lists, the room keeps an ordered log of moves, and every phone replays it with the same pure code (`web/src/party/roulette.ts`), so all of them show the same game. Roulette guesses are sealed moves: the room holds them until everyone's in (or the host reveals early), so nobody can see another pick first. The room stamps every move with its own clock; a Deep Cut timeout counts only if those stamps show the turn really ran out, so no phone's clock decides, and the host can skip someone who's gone.
- No accounts: a name and the browser's random device ID. Phones that drop reconnect and catch up from the log. If the host is gone for 30 seconds, the next player takes over. Rooms are deleted after a day without activity.
- Protocol: `web/src/party/protocol.ts`. Tests: `web/src/party/party.test.ts` and `bidfive.test.ts` (replay, timers, and random full drafts that never run out of cards); local multi-browser runs play full games of all three.

## Daily puzzles, Practice and Film Room

- **Dailies:** a Deep Cut and a Roulette for each sport (NBA and NFL tabs), the same for everyone, numbered from #1 on 2026-12-23. Each player's puzzle changes at their local midnight. Past days stay playable in the archive (`/daily/archive`); a score more than two days late is compared with the day's field but not added to it.
- **Practice:** 100 fixed puzzles per sport and game, drawn from the same curated stats as the dailies. **Film Room** is the hard set, 50 per sport and game: only what the standard pool leaves out (minutes, turnovers, free throws, solo tackles, interceptions, field goals, older sacks, single-season QB lists, NBA seasons more than 25 years back). The stat rules live in `DAILY_STATS` and `profileStatOk` in `web/src/daily/generate.ts`.
- The refresh job writes each day's file a week ahead from completed seasons only, seeded by the date. Pool puzzles are seeded by their place in the set (`npm run pool`; raise `POOL_SIZE` in `web/src/daily/board.ts` to add more). A file is never rewritten, so its answer key is frozen.
- Every ranked puzzle has a board (`web/src/daily/board.ts`), e.g. `daily/2026-12-23/nba/deepcut` or `filmroom/nfl/roulette/4`. The browser plays with the normal game engines; on finishing it posts its picks (not a score) to the Worker, which re-scores them with `web/src/daily/score.ts` against the same file. A test plays random games through the engines and checks both always agree.
- The Worker keeps a running tally per board and score (a D1 trigger on insert), so reading a leaderboard costs one row per distinct score, not one per player.
- One score per device per board (a random ID in localStorage), at most 25 per network per board (stored as a salted hash), and daily submissions only within a day or two of the puzzle's date.
- Local run: `cd worker && npm install && npx wrangler d1 execute box-score-daily --local --file=schema.sql && npx wrangler dev`, then `VITE_DAILY_API=http://127.0.0.1:8787 npm run dev` in `web/` (open the site at 127.0.0.1:5173).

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
- more sports, playoff and career modes, timers;
- a user-editable clue database (today it is `overrides/clues.json`).

**Photos:** player photos come from Wikimedia Commons under free licenses (public domain, CC0, CC BY, CC BY-SA), with each author and license listed on the `/credits` page. Coverage is about 62% of NBA and 56% of NFL players; the rest get an initials circle. A free photo license does not clear a player's likeness (publicity) rights: get legal review before monetizing.

**Before a public launch:** settle the issues in `docs/LICENSING.md`. The NBA sources and the ESPN/NFL.com headshots and logos need licensing or replacing. Those headshots stay off (`INCLUDE_HEADSHOTS`).
