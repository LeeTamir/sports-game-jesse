import { buildRanking, type Entry } from '../data/rankings'
import { STATS, type Basis } from '../data/stats'
import type { League, Meta, Season, SeasonMeta } from '../data/types'
import { hashString, makeRng, type Rng } from '../engine/rng'
import { pickTarget } from '../engine/roulette'
import { puzzleNumber, type DailyDeepCut, type DailyPuzzle, type DailyRoulette, type DailyRouletteRound } from './types'

/**
 * Builds the shared puzzle for a date. It is seeded by the date, so the same data always gives the
 * same puzzle; once a day's file is written it is never rebuilt (see web/scripts/daily.ts).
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
export function dailyStatOk(league: League, stat: string, from: number, to: number, last: number, game: 'deepcut' | 'roulette'): boolean {
  const d = DAILY_STATS[league][stat]
  if (!d) return false
  if (d.recent != null && from <= last - d.recent) return false
  if (d.since != null && from < d.since) return false
  if (d.spanOnly && game === 'deepcut' && from === to) return false
  return true
}

type Span = [from: number, to: number]

/** Mostly single seasons from the last 25 years, sometimes a decade, a 10-year span or all-time. */
function pickSpan(rng: Rng, league: League, seasons: SeasonMeta[]): Span {
  const first = seasons[0].season
  const last = seasons[seasons.length - 1].season
  const recent = seasons.filter((s) => s.season > last - 25).map((s) => s.season)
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

async function deepCut(date: string, league: League, src: SeasonSource): Promise<DailyDeepCut> {
  const rng = makeRng(hashString(`deepcut:${date}`))
  const seasons = completed(src, league)
  const last = seasons[seasons.length - 1].season
  for (let attempt = 0; attempt < 60; attempt++) {
    const [from, to] = pickSpan(rng, league, seasons)
    const span = seasons.filter((s) => s.season >= from && s.season <= to)
    // a stat every season of the span recorded, so nobody's era is half-counted
    const stats = STATS[league].map((d) => d.key).filter((k) => span.every((s) => s.stats.includes(k)) && dailyStatOk(league, k, from, to, last, 'deepcut'))
    if (!stats.length) continue
    const stat = weighted(rng, stats.map((k) => [k, statWeight(league, k)]))
    // per game for some single NBA seasons; totals over a span read best ("most rebounds in the 2000s")
    const basis: Basis = league === 'nba' && from === to && rng.next() < 0.5 ? 'pergame' : 'total'
    const loaded = await Promise.all(span.map((s) => src.season(league, s.season)))
    const ranking = buildRanking(league, stat, basis, 'sum', loaded)
    const entries = ranking.entries.filter((e) => e.rank <= DAILY_DEPTH)
    if (entries.length < DAILY_DEPTH) continue
    return { league, stat, basis, mode: ranking.mode, from, to, depth: DAILY_DEPTH, entries: entries.map(keyFields) }
  }
  throw new Error(`No Deep Cut puzzle found for ${date}`)
}

async function roulette(date: string, league: League, src: SeasonSource): Promise<DailyRoulette> {
  const rng = makeRng(hashString(`roulette:${date}`))
  const all = completed(src, league)
  const last = all[all.length - 1].season
  // recent enough that people know the players: the last 25 NBA seasons, every NFL season (1999 on)
  const seasons = league === 'nba' ? all.filter((s) => s.season > last - 25) : all
  const basis: Basis = league === 'nba' ? 'pergame' : 'total'
  // a shuffle weighted by stat (the headline stats come up most), keyed u^(1/w) and sorted
  const combos = seasons
    .flatMap((m) => m.stats.filter((k) => dailyStatOk(league, k, m.season, m.season, last, 'roulette')).map((stat) => ({ season: m.season, stat })))
    .map((c) => ({ c, key: rng.next() ** (1 / statWeight(league, c.stat)) }))
    .sort((a, b) => b.key - a.key)
    .map(({ c }) => c)
  const rounds: DailyRouletteRound[] = []
  const usedSeasons = new Set<number>()
  const usedStats = new Map<string, number>()
  for (const c of combos) {
    if (rounds.length >= DAILY_ROUNDS) break
    // five different seasons; a stat at most twice, a niche one at most once
    if (usedSeasons.has(c.season) || (usedStats.get(c.stat) ?? 0) >= (statWeight(league, c.stat) < 1 ? 1 : 2)) continue
    const ranking = buildRanking(league, c.stat, basis, 'random', [await src.season(league, c.season)])
    const target = pickTarget(rng, ranking, DAILY_POOL)
    if (target == null) continue
    const entries = ranking.entries.filter((e) => e.rank <= target + DAILY_POOL).map(keyFields)
    rounds.push({ season: c.season, stat: c.stat, target, max: DAILY_POOL, entries })
    usedSeasons.add(c.season)
    usedStats.set(c.stat, (usedStats.get(c.stat) ?? 0) + 1)
  }
  if (rounds.length < DAILY_ROUNDS) throw new Error(`No Roulette puzzle found for ${date}`)
  return { league, basis, pool: DAILY_POOL, from: seasons[0].season, to: last, rounds }
}

export async function generatePuzzle(date: string, src: SeasonSource): Promise<DailyPuzzle> {
  const number = puzzleNumber(date)
  // the leagues trade places each day: odd puzzles are NBA Deep Cut + NFL Roulette, even ones the reverse
  const dcLeague: League = number % 2 ? 'nba' : 'nfl'
  const rlLeague: League = dcLeague === 'nba' ? 'nfl' : 'nba'
  return { v: 1, date, number, deepcut: await deepCut(date, dcLeague, src), roulette: await roulette(date, rlLeague, src) }
}
