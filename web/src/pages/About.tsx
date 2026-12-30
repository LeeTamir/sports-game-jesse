import { Link } from 'react-router-dom'
import { PageTitle, TopBar } from '../components/ui'
import { useMeta } from '../data/useLeague'

export default function About() {
  const meta = useMeta()
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <TopBar back="/" backLabel="Back home" />
      <PageTitle title="Sources and methods" />
      <section className="card space-y-3 p-4">
        <h2 className="text-lg font-semibold">Data</h2>
        {meta &&
          Object.values(meta.leagues).map((lg) => (
            <div key={lg.league}>
              <p className="font-semibold">
                {lg.name}: {lg.seasons[0].label} to {lg.seasons[lg.seasons.length - 1].label}, regular season. Stats as of {lg.asOf}.
              </p>
              <ul className="list-disc pl-5 text-sm text-dim">
                {lg.sources.map((s) => (
                  <li key={s.url}>
                    <a className="underline" href={s.url} target="_blank" rel="noreferrer">
                      {s.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        <p className="text-sm text-dim">A scheduled job refreshes the in-progress seasons every day.</p>
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <h2 className="text-lg font-semibold">Photos</h2>
        <p>
          Player photos come from Wikimedia Commons, matched to players through Wikidata. We only use files under free licenses that allow
          commercial use (public domain, CC0, CC BY and CC BY-SA). Every photo’s author and license are listed on the{' '}
          <Link to="/credits" className="underline">
            photo credits
          </Link>{' '}
          page. Players without a usable photo get a team-colored monogram.
        </p>
        <p className="text-dim">
          A photo license covers the photograph, not the person in it. Players keep their likeness (publicity) rights, so this needs legal review
          before the site is monetized.
        </p>
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <h2 className="text-lg font-semibold">Rules for the numbers</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>NBA per-game rankings only include players who appeared in at least 70% of their season’s team games. In-progress seasons use games played so far.</li>
          <li>Per-game averages across several seasons need about 41 games per season in the range, capped at 300.</li>
          <li>Ranks are 1 + the number of players with a strictly higher value, so ties share a rank. Per-game values are compared at one decimal, as shown.</li>
          <li>Some stats weren’t recorded in early eras (NBA steals and blocks from 1973-74, turnovers from 1977-78, threes from 1979-80, minutes from 1951-52). Those seasons are skipped for that stat.</li>
          <li>Players are matched by their source IDs, not by name, so players who share a name stay separate.</li>
        </ul>
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <h2 className="text-lg font-semibold">Blind Bid Five ratings</h2>
        <p>Ratings come from a formula, not from anyone’s opinion. Within each position pool, ratings run from 99 for the best player down to 70.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>NBA all-time: career win shares, best five seasons, and All-Star, All-NBA and MVP honors.</li>
          <li>NBA current: a box-score score for this season, weighted toward recent form and availability.</li>
          <li>NFL: fantasy-style production by position. Defense counts sacks, interceptions and solo tackles. NFL data starts in 1999.</li>
          <li>Clues come from the same data: awards, league-leading seasons, draft slot, teams, career numbers and listed height.</li>
        </ul>
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <h2 className="text-lg font-semibold">Daily puzzles and practice</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Everyone gets the same Deep Cut and Roulette for each sport each day. Your puzzle changes at your own midnight. Past days stay playable in the archive; a late score is compared with the day’s players but doesn’t change their leaderboard.</li>
          <li>Online parties keep each player’s chosen name and a random ID this browser made up, only for as long as the party lasts (a day after its last move), so friends can see who’s who. There are no accounts.</li>
          <li>Practice and Film Room are fixed sets of puzzles with a leaderboard each. Film Room is the hard set: the obscure stats and old eras the dailies leave out.</li>
          <li>Puzzles use completed seasons only, and each day’s answers are fixed when the puzzle is made, so a stat correction can’t change a game in progress.</li>
          <li>When you finish, your picks go to a small scores server that re-scores them and saves only the score, under a random ID this browser made up. There are no accounts and nothing that identifies you. Your network address is stored only as a one-way hash, to stop one network from flooding the leaderboard.</li>
          <li>“Top x%” is your place among everyone who has finished that puzzle so far (ties share a place). With fewer than 20 players it shows your place instead.</li>
        </ul>
      </section>
      <p className="text-center text-xs text-dim">Not affiliated with or endorsed by the NBA, NFL, or any team. Team names and abbreviations are used for identification only.</p>
    </div>
  )
}
