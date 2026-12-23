# Data and media licensing: what to settle before a public launch

Researched 2026-12-23 from each source's published terms (quotes are verbatim). This is research, not legal advice: have a lawyer review before you monetize.

| Source | Used for | Verdict for a public, monetized site | Action before launch |
|---|---|---|---|
| nflverse (`nflverse-data` releases) | All NFL stats, 1999 to now | **OK with attribution** (CC-BY 4.0) | Keep the credit "NFL data via nflverse (CC-BY 4.0)". Avoid FTN charting data (CC-BY-SA). |
| nflverse `players.csv` headshot URLs | Optional NFL headshots | **Not allowed**: images are hosted on static.www.nfl.com, and the NFL claims them | Leave `INCLUDE_HEADSHOTS` off (the default) |
| Basketball-Reference, via the `sumitrodatta/bball-reference-datasets` scrape | NBA history, 1950-51 to now | **Risky** | License it, or replace it (see alternatives) |
| ESPN unofficial JSON API | In-progress NBA season | **Not allowed** for commercial use | Replace with a licensed live feed |
| ESPN CDN headshots and logos | Optional NBA headshots | **Not allowed** | Leave `INCLUDE_HEADSHOTS` off (the default) |
| Wikimedia Commons photos (via Wikidata) | Player photos, on by default | **OK for the photo with attribution** (CC0, public domain, CC BY, CC BY-SA only), but **not a likeness release** | Keep the Credits page linked. Get legal review of publicity rights before monetizing. |
| NBA/NFL team logos | Not used | **Not allowed without a license** | Keep using text abbreviations |
| Team colors | Chip and accent colors | **Gray area**: the NBA terms name "trade dress colors" | Decide, or set `TEAM_COLORS = false` in `web/src/data/teams.ts` |

## Details

**Sports Reference / Basketball-Reference** ([terms](https://www.sports-reference.com/termsofuse.html), [data use](https://www.sports-reference.com/data_use.html)). Reuse of data from individual pages is "welcomed, whether for commercial or non-commercial purposes" with credit. However, you may not use their data "to create any database… that competes with or constitutes a material substitute for" their services. The data-use page also says "you should not create websites or tools based on data you scrape from Sports Reference." They run their own trivia game (Immaculate Grid), so a stats-trivia site built on a full copy of their database is the case they are guarding against. Our pipeline never scrapes Basketball-Reference: it reads a community scrape. That does not remove the risk.

**sumitrodatta dataset.** Kaggle labels it CC0. The GitHub repo the pipeline reads has no license at all. Either way, the uploader can't grant rights they didn't have, so treat the dataset as Basketball-Reference data.

**ESPN** ([Disney terms](https://disneytermsofuse.com/english/)). The terms forbid "any commercial or business-related use" and extracting data "using a robot, spider, script, or other automated means… compiling… any collection of data." The terms permit personal, non-commercial use only.

**NBA.com stats** ([terms §9](https://www.nba.com/termsofuse)) are not an alternative: they "may not be used in connection with any fantasy game or other commercial product or service."

**Wikimedia Commons photos.** `pipeline/wikimedia.py` finds each player's Wikidata image (P18) through their Basketball-Reference id (P2685) or Pro-Football-Reference id (P3561), then reads the author and license from the Commons API. It keeps only CC0, public-domain, CC BY and CC BY-SA files and skips everything else (non-commercial, no-derivatives, GFDL-only, missing metadata). The photos are hotlinked 250px Commons thumbnails, shown cropped to a circle. Every photo is credited (author, license with a link, and the Commons file page) at `/credits`, generated from `web/public/data/credits/{nba,nfl}.json`. CC BY-SA asks that adaptations be shared alike. A circular crop in the UI is generally treated as a display choice, not a new work, but confirm with counsel. **Right of publicity:** a free copyright license on a photo does not license the player's name or likeness. Using recognizable athletes' photos in a commercial product (ads, paid tiers, sponsorship) can need their consent, depending on the state. Get legal review before monetizing. Commons metadata is user-maintained, so a file's license can occasionally be wrong; the build refreshes it monthly. Run `python build.py --skip-photos` to build without contacting Wikimedia (previous photos are kept).

**Trademarks.** NBA and NFL names, logos and "trade dress colors" belong to the leagues. Text names and abbreviations used to identify teams are usually nominative fair use. Logos are not. The site footer carries a "not affiliated" disclaimer.

## Licensed alternatives to evaluate

- **balldontlie** ([terms](https://www.balldontlie.io/terms.html)): "You may use Data you lawfully obtain for any lawful purpose," including paid apps. Paid tiers run $9.99, $39.99 or $299.99 a month. Confirm it goes back to 1950-51 before relying on it for NBA history.
- **SportsDataIO**, **Sportradar**, **Stats Perform**: commercial licenses, priced by quote.

## How the code makes swapping easy

Each source lives in its own adapter: `pipeline/nba.py` handles history and the current season, and `pipeline/nfl.py` handles the NFL. Every adapter writes the same season-file format. To replace a source, write a new adapter that returns the same columns. Player IDs are the source's IDs, so a new NBA source also needs an ID crosswalk. `pipeline/overrides/espn_to_bbref.json` shows the pattern.
