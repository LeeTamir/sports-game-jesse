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

/** How often a stat comes up: the headline stats most, the niche ones (minutes, turnovers, free throws) least. */
const STAT_WEIGHT: Record<string, number> = { pts: 4, trb: 3, ast: 3, pass_yds: 3, rush_yds: 3, rec_yds: 3, pass_td: 2, rec: 2, sacks: 2, mp: 0.5, tov: 0.5, ft: 0.5, fgm: 0.5 }
const statWeight = (k: string) => STAT_WEIGHT[k] ?? 1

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
  for (let attempt = 0; attempt < 60; attempt++) {
    const [from, to] = pickSpan(rng, league, seasons)
    const span = seasons.filter((s) => s.season >= from && s.season <= to)
    // a stat every season of the span recorded, so nobody's era is half-counted
    const stats = STATS[league].map((d) => d.key).filter((k) => span.every((s) => s.stats.includes(k)))
    if (!stats.length) continue
    const stat = weighted(rng, stats.map((k) => [k, statWeight(k)]))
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
  const keys = new Set(STATS[league].map((d) => d.key))
  const combos = rng.shuffle(seasons.flatMap((m) => m.stats.filter((k) => keys.has(k)).map((stat) => ({ season: m.season, stat }))))
  const rounds: DailyRouletteRound[] = []
  const usedSeasons = new Set<number>()
  const usedStats = new Map<string, number>()
  for (const c of combos) {
    if (rounds.length >= DAILY_ROUNDS) break
    // five different seasons; a stat at most twice, a niche one at most once
    if (usedSeasons.has(c.season) || (usedStats.get(c.stat) ?? 0) >= (statWeight(c.stat) < 1 ? 1 : 2)) continue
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
