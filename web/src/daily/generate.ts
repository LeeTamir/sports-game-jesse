import { buildRanking, type Entry } from '../data/rankings'
import { STATS, type Basis } from '../data/stats'
import type { League, Meta, Season, SeasonMeta } from '../data/types'
import { hashString, makeRng, type Rng } from '../engine/rng'
import { pickTarget } from '../engine/roulette'
import type { PoolSet } from './board'
import { puzzleNumber, type DailyDeepCut, type DailyGame, type DailyPuzzle, type DailyRoulette, type DailyRouletteRound, type LeagueDaily, type PoolPuzzle } from './types'

/**
 * Builds the shared puzzles: each day's (seeded by the date) and the practice pools (seeded by their
 * place in the set). The same data always gives the same puzzle, and once a file is written it is
 * never rebuilt (see web/scripts/daily.ts and pool.ts), so its answer key is frozen.
 */

export const DAILY_DEPTH = 50
export const DAILY_ROUNDS = 5
export const DAILY_POOL = 25

export interface SeasonSource {
  meta: Meta
  season(league: League, season: number): Promise<Season>
}

const keyFields = ({ id, rank, value, team, g, season }: Entry): Entry => (season == null ? { id, rank, value, team, g } : { id, rank, value, team, g, season })

function weighted<T>(rng: Rng, items: [T, number][]): T {
  let r = rng.next() * items.reduce((a, [, w]) => a + w, 0)
  for (const [it, w] of items) if ((r -= w) < 0) return it
  return items[items.length - 1][0]
}

/** Completed seasons only: an in-progress season's numbers move every day. */
const completed = (src: SeasonSource, league: League) => src.meta.leagues[league].seasons.filter((s) => s.complete)

/**
 * The stats a daily may ask about, and how often. Anything not listed never comes up: minutes, solo
 * tackles, defensive interceptions and field goals are left out.
 * - recent: only from the last N completed seasons (who led the league in sacks in 2003?)
 * - since: not before this season (three-pointers were a novelty until the mid-'90s)
 * - spanOnly: Deep Cut only over several seasons; one season's top 50 runs into backups and ties
 *   (the 50th-most passing yards in a season is a few hundred)
 * And NFL Deep Cut lists never reach back before 2010 (NFL_DEEPCUT_FROM), all-time lists included.
 * A weight under 1 marks a niche stat: Roulette asks about it at most once.
 */
interface DailyStat {
  weight: number
  recent?: number
  since?: number
  spanOnly?: boolean
}
export const DAILY_STATS: Record<League, Record<string, DailyStat>> = {
  nba: {
    pts: { weight: 4 },
    trb: { weight: 3 },
    ast: { weight: 3 },
    stl: { weight: 1 },
    blk: { weight: 1 },
    fg3: { weight: 1.5, since: 1995 },
    ft: { weight: 0.5 },
    tov: { weight: 0.5 },
  },
  nfl: {
    pass_yds: { weight: 3, spanOnly: true },
    pass_td: { weight: 2, spanOnly: true },
    int_thrown: { weight: 0.5, spanOnly: true },
    rush_yds: { weight: 3 },
    rush_td: { weight: 1 },
    rec: { weight: 2 },
    rec_yds: { weight: 3 },
    rec_td: { weight: 1 },
    sacks: { weight: 1.5, recent: 5 },
  },
}
const statWeight = (league: League, k: string) => DAILY_STATS[league][k]?.weight ?? 0

/** Whether a daily may ask about this stat over these seasons (last: the latest completed season). */
/** NFL Deep Cut lists start in the 2010s: a 2000s top 50 (2007 rushing touchdowns) runs into names few remember. */
export const NFL_DEEPCUT_FROM = 2010

export function dailyStatOk(league: League, stat: string, from: number, to: number, last: number, game: 'deepcut' | 'roulette'): boolean {
  const d = DAILY_STATS[league][stat]
  if (!d) return false
  if (league === 'nfl' && game === 'deepcut' && from < NFL_DEEPCUT_FROM) return false
  if (d.recent != null && from <= last - d.recent) return false
  if (d.since != null && from < d.since) return false
  if (d.spanOnly && game === 'deepcut' && from === to) return false
  return true
}

type Span = [from: number, to: number]

/** Mostly single seasons from the last `recentYears` years, sometimes a decade, a 10-year span or all-time. */
function pickSpan(rng: Rng, league: League, seasons: SeasonMeta[], recentYears: number): Span {
  const first = seasons[0].season
  const last = seasons[seasons.length - 1].season
  const recent = seasons.filter((s) => s.season > last - recentYears).map((s) => s.season)
  const decades = (league === 'nba' ? [1980, 1990, 2000, 2010] : [2000, 2010])
    .map((d) => (league === 'nba' ? d + 1 : d))
    .filter((f) => f >= first && f + 9 <= last)
  const kind = weighted(rng, [
    ['single', 5],
    ['decade', 2],
    ['ten', 1.5],
    ['all', 1],
  ] as const)
  if (kind === 'decade' && decades.length) {
    const f = rng.pick(decades)
    return [f, f + 9]
  }
  if (kind === 'ten') {
    const end = rng.pick(recent.filter((s) => s - 9 >= first))
    return [end - 9, end]
  }
  if (kind === 'all') return [first, last]
  const s = rng.pick(recent)
  return [s, s]
}

/**
 * Which puzzles a set draws. Standard is the dailies and Practice. Film Room is the hard set: only
 * what Standard leaves out, the niche stats (minutes, tackles, field goals) and the old eras.
 */
export type Profile = 'standard' | 'filmroom'

const FILM_WEIGHTS: Record<League, Record<string, number>> = {
  nba: { mp: 2, tov: 2, ft: 2, stl: 1.5, blk: 1.5, fg3: 1.5, pts: 1, trb: 1, ast: 1 },
  nfl: { solo: 2, def_int: 2, fgm: 2, sacks: 2, int_thrown: 1.5, pass_yds: 1, pass_td: 1, rush_td: 1, rec_td: 1, rush_yds: 1, rec: 1, rec_yds: 1 },
}
/** NBA seasons more than this many years back are Film Room material in any stat. */
const RECENT_NBA = 25

/** Whether a set may ask about this stat over these seasons. */
export function profileStatOk(profile: Profile, league: League, stat: string, from: number, to: number, last: number, game: 'deepcut' | 'roulette'): boolean {
  if (profile === 'standard') return dailyStatOk(league, stat, from, to, last, game)
  if (!FILM_WEIGHTS[league][stat]) return false
  const old = league === 'nba' && from <= last - RECENT_NBA
  return old || !dailyStatOk(league, stat, from, to, last, game)
}
const weightIn = (profile: Profile, league: League, stat: string) => (profile === 'standard' ? statWeight(league, stat) : (FILM_WEIGHTS[league][stat] ?? 0))

/** Identifies a Deep Cut list, to keep recent days from repeating one. */
export const deepCutKey = (d: Pick<DailyDeepCut, 'league' | 'stat' | 'basis' | 'from' | 'to'>) => `${d.league}:${d.stat}:${d.basis}:${d.from}-${d.to}`

/** What recent days used, for variety: Deep Cut lists (deepCutKey, never repeated) and stats ("nfl:rush_yds", skipped while another is left). */
export interface Recent {
  lists: ReadonlySet<string>
  stats: ReadonlySet<string>
}

async function deepCut(seed: string, league: League, src: SeasonSource, profile: Profile, recent?: Recent): Promise<DailyDeepCut> {
  const rng = makeRng(hashString(seed))
  const seasons = completed(src, league)
  const last = seasons[seasons.length - 1].season
  for (let attempt = 0; attempt < 300; attempt++) {
    const [from, to] = pickSpan(rng, league, seasons, profile === 'filmroom' ? seasons.length : RECENT_NBA)
    const span = seasons.filter((s) => s.season >= from && s.season <= to)
    // a stat every season of the span recorded, so nobody's era is half-counted
    let stats = STATS[league].map((d) => d.key).filter((k) => span.every((s) => s.stats.includes(k)) && profileStatOk(profile, league, k, from, to, last, 'deepcut'))
    if (!stats.length) continue
    // a stat the last couple of days didn't use, if any is left
    const unused = stats.filter((k) => !recent?.stats.has(`${league}:${k}`))
    if (unused.length) stats = unused
    const stat = weighted(rng, stats.map((k) => [k, weightIn(profile, league, k)]))
    // per game for some single NBA seasons; totals over a span read best ("most rebounds in the 2000s")
    const basis: Basis = league === 'nba' && from === to && rng.next() < 0.5 ? 'pergame' : 'total'
    if (recent?.lists.has(deepCutKey({ league, stat, basis, from, to }))) continue
    const loaded = await Promise.all(span.map((s) => src.season(league, s.season)))
    const ranking = buildRanking(league, stat, basis, 'sum', loaded)
    const entries = ranking.entries.filter((e) => e.rank <= DAILY_DEPTH)
    // too short, or so many ties at the bottom (one interception each) that the list is a lottery
    if (entries.length < DAILY_DEPTH || entries.length > DAILY_DEPTH * 1.3) continue
    return { league, stat, basis, mode: ranking.mode, from, to, depth: DAILY_DEPTH, entries: entries.map(keyFields) }
  }
  throw new Error(`No Deep Cut puzzle found for ${seed}`)
}

async function roulette(seed: string, league: League, src: SeasonSource, profile: Profile): Promise<DailyRoulette> {
  const rng = makeRng(hashString(seed))
  const all = completed(src, league)
  const last = all[all.length - 1].season
  // Standard: recent enough that people know the players (the last 25 NBA seasons, every NFL season)
  const seasons = league === 'nba' && profile === 'standard' ? all.filter((s) => s.season > last - RECENT_NBA) : all
  const basis: Basis = league === 'nba' ? 'pergame' : 'total'
  // a shuffle weighted by stat (the headline stats come up most), keyed u^(1/w) and sorted
  const combos = seasons
    .flatMap((m) => m.stats.filter((k) => profileStatOk(profile, league, k, m.season, m.season, last, 'roulette')).map((stat) => ({ season: m.season, stat })))
    .map((c) => ({ c, key: rng.next() ** (1 / weightIn(profile, league, c.stat)) }))
    .sort((a, b) => b.key - a.key)
    .map(({ c }) => c)
  const rounds: DailyRouletteRound[] = []
  const usedSeasons = new Set<number>()
  const usedStats = new Map<string, number>()
  for (const c of combos) {
    if (rounds.length >= DAILY_ROUNDS) break
    // five different seasons; a stat at most twice, a niche one at most once
    if (usedSeasons.has(c.season) || (usedStats.get(c.stat) ?? 0) >= (weightIn(profile, league, c.stat) < 1 ? 1 : 2)) continue
    const ranking = buildRanking(league, c.stat, basis, 'random', [await src.season(league, c.season)])
    const target = pickTarget(rng, ranking, DAILY_POOL)
    if (target == null) continue
    const entries = ranking.entries.filter((e) => e.rank <= target + DAILY_POOL).map(keyFields)
    rounds.push({ season: c.season, stat: c.stat, target, max: DAILY_POOL, entries })
    usedSeasons.add(c.season)
    usedStats.set(c.stat, (usedStats.get(c.stat) ?? 0) + 1)
  }
  if (rounds.length < DAILY_ROUNDS) throw new Error(`No Roulette puzzle found for ${seed}`)
  return { league, basis, pool: DAILY_POOL, from: seasons[0].season, to: last, rounds }
}

async function leagueDaily(date: string, league: League, src: SeasonSource, recent?: Recent): Promise<LeagueDaily> {
  return { deepcut: await deepCut(`deepcut:${league}:${date}`, league, src, 'standard', recent), roulette: await roulette(`roulette:${league}:${date}`, league, src, 'standard') }
}

/** A day's file: a Deep Cut and a Roulette for each sport. recent: what the days before used, for variety. */
export async function generatePuzzle(date: string, src: SeasonSource, recent?: Recent): Promise<DailyPuzzle> {
  return { v: 2, date, number: puzzleNumber(date), nba: await leagueDaily(date, 'nba', src, recent), nfl: await leagueDaily(date, 'nfl', src, recent) }
}

/** Puzzle n of a practice set. Seeded by its place in the set, so it's the same puzzle every build. */
export async function generatePoolPuzzle(set: PoolSet, league: League, game: DailyGame, n: number, src: SeasonSource): Promise<PoolPuzzle> {
  const profile: Profile = set === 'filmroom' ? 'filmroom' : 'standard'
  const seed = `${set}:${league}:${game}:${n}`
  return game === 'deepcut'
    ? { v: 1, set, league, n, game, deepcut: await deepCut(seed, league, src, profile) }
    : { v: 1, set, league, n, game, roulette: await roulette(seed, league, src, profile) }
}
