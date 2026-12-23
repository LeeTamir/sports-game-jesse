import type { Basis } from './stats'
import type { League, Season, SeasonMeta } from './types'

export type RangeMode = 'sum' | 'best' | 'random'

/** NBA per-game qualifier: share of the season's team games a player must appear in. */
export const QUALIFY_SHARE = 0.7
/** Multi-season per-game qualifier: about half of each season's games, capped. */
export const RANGE_MIN_GAMES_CAP = 300

export interface Entry {
  id: string
  value: number
  rank: number
  team: string
  g: number
  /** season of the value (best-season mode, single season) */
  season?: number
}

export type Verdict =
  | { kind: 'ranked'; entry: Entry }
  | { kind: 'unqualified'; g: number; need: number; value: number | null }
  | { kind: 'nodata' }

export interface Ranking {
  league: League
  stat: string
  basis: Basis
  mode: RangeMode
  seasons: number[]
  /** qualified players with a positive value, best first */
  entries: Entry[]
  byId: Map<string, Entry>
  /** minimum games (per season, or for the range when summing per-game) */
  minGames: number | null
  explain(id: string): Verdict
}

const round1 = (x: number) => Math.round(x * 10) / 10

/** Rank = 1 + number of strictly higher values, so ties share a rank. */
export function assignRanks<T extends { value: number }>(items: T[]): (T & { rank: number })[] {
  const sorted = [...items].sort((a, b) => b.value - a.value)
  let rank = 0
  let prev: number | undefined
  return sorted.map((it, i) => {
    if (it.value !== prev) {
      rank = i + 1
      prev = it.value
    }
    return { ...it, rank }
  })
}

export function seasonMinGames(s: Pick<SeasonMeta, 'games'>): number {
  return Math.ceil(QUALIFY_SHARE * s.games - 1e-9)
}

export function rangeMinGames(seasons: Pick<SeasonMeta, 'games'>[]): number {
  const sum = seasons.reduce((a, s) => a + Math.round(s.games / 2), 0)
  return Math.min(RANGE_MIN_GAMES_CAP, sum)
}

function usesPerGame(league: League, basis: Basis) {
  return league === 'nba' && basis === 'pergame'
}

/** Seasons in [from, to] that recorded the stat. */
export function seasonsWithStat<T extends SeasonMeta>(all: T[], from: number, to: number, stat: string): T[] {
  return all.filter((s) => s.season >= from && s.season <= to && s.stats.includes(stat))
}

export function buildRanking(
  league: League,
  stat: string,
  basis: Basis,
  mode: RangeMode,
  seasonsIn: Season[],
): Ranking {
  const seasons = seasonsIn.filter((s) => s.stats.includes(stat))
  const perGame = usesPerGame(league, basis)
  const single = seasons.length === 1 ? seasons[0] : null
  const effMode: RangeMode = single ? 'random' : mode
  let raw: Omit<Entry, 'rank'>[] = []
  let minGames: number | null = null

  const value = (total: number | null, g: number) =>
    total == null ? null : perGame ? (g > 0 ? round1(total / g) : null) : total
  const qualifiesIn = (s: Season, g: number) => (perGame ? g >= seasonMinGames(s) : g > 0)

  if (effMode === 'sum') {
    const agg = new Map<string, { total: number; g: number; team: string }>()
    for (const s of seasons) {
      for (const r of s.rows) {
        const v = r.stats[stat]
        if (v == null) continue
        const a = agg.get(r.id) ?? { total: 0, g: 0, team: r.team }
        a.total += v
        a.g += r.g
        a.team = r.team
        agg.set(r.id, a)
      }
    }
    minGames = perGame ? rangeMinGames(seasons) : null
    for (const [id, a] of agg) {
      if (perGame && a.g < (minGames ?? 0)) continue
      const v = value(a.total, a.g)
      if (v != null && v > 0) raw.push({ id, value: v, team: a.team, g: a.g })
    }
  } else {
    // single season, or best single season across the range
    const best = new Map<string, Omit<Entry, 'rank'>>()
    for (const s of seasons) {
      for (const r of s.rows) {
        if (!qualifiesIn(s, r.g)) continue
        const v = value(r.stats[stat], r.g)
        if (v == null || v <= 0) continue
        const cur = best.get(r.id)
        if (!cur || v > cur.value) best.set(r.id, { id: r.id, value: v, team: r.team, g: r.g, season: s.season })
      }
    }
    raw = [...best.values()]
    minGames = perGame && single ? seasonMinGames(single) : null
  }

  const entries = assignRanks(raw)
  const byId = new Map(entries.map((e) => [e.id, e]))

  const explain = (id: string): Verdict => {
    const hit = byId.get(id)
    if (hit) return { kind: 'ranked', entry: hit }
    let g = 0
    let total: number | null = null
    let need = 0
    let bestG = 0
    for (const s of seasons) {
      const r = s.byId.get(id)
      if (!r) continue
      g += r.g
      bestG = Math.max(bestG, r.g)
      const v = r.stats[stat]
      if (v != null) total = (total ?? 0) + v
    }
    if (g === 0) return { kind: 'nodata' }
    if (effMode === 'sum') need = minGames ?? 1
    else if (single) need = perGame ? seasonMinGames(single) : 1
    else need = perGame ? Math.min(...seasons.map(seasonMinGames)) : 1
    const gShown = effMode === 'best' ? bestG : g
    return { kind: 'unqualified', g: gShown, need, value: value(total, g) }
  }

  return { league, stat, basis, mode: effMode, seasons: seasons.map((s) => s.season), entries, byId, minGames, explain }
}

export function seasonRangeLabel(metas: SeasonMeta[], seasons: number[]): string {
  if (!seasons.length) return ''
  const lo = Math.min(...seasons)
  const hi = Math.max(...seasons)
  const lab = (n: number) => metas.find((m) => m.season === n)?.label ?? String(n)
  return lo === hi ? lab(lo) : `${lab(lo)} – ${lab(hi)}`
}
