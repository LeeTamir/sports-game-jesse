import { HIGHER_IS_BETTER, type DailyDeepCut, type DailyGame, type DailyRoulette } from './types'

/**
 * Scores a finished daily from the list of picks and the frozen answer key. The browser shows the
 * same score through the game engines; the scores API recomputes it here instead of trusting a
 * number sent by the browser. engine tests check the two always agree.
 */

export const STRIKES = 3

/**
 * Deep Cut picks are player ids in order, with '' for "end my run". A hit scores its rank, anything
 * else is a strike, three strikes or finding the whole list ends the run, and naming the same player
 * twice is ignored (the game refuses it).
 */
export function scoreDeepCut(p: Pick<DailyDeepCut, 'depth' | 'entries'>, picks: readonly string[]): number {
  const key = new Map(p.entries.filter((e) => e.rank <= p.depth).map((e) => [e.id, e.rank]))
  const seen = new Set<string>()
  let score = 0
  let strikes = 0
  let found = 0
  for (const id of picks) {
    if (strikes >= STRIKES || found >= key.size) break
    if (id === '') break
    if (seen.has(id)) continue
    seen.add(id)
    const rank = key.get(id)
    if (rank != null) {
      score += rank
      found++
    } else strikes++
  }
  return score
}

/**
 * Roulette picks are one player id per round. The cost is how many ranks off the pick finished,
 * capped at the round's max; a player outside the key (or with no qualifying season) costs the max.
 * Returns null until every round has a pick.
 */
export function scoreRoulette(p: Pick<DailyRoulette, 'rounds'>, picks: readonly (string | null)[]): number | null {
  if (picks.length < p.rounds.length) return null
  let total = 0
  p.rounds.forEach((r, i) => {
    const hit = r.entries.find((e) => e.id === picks[i])
    total += hit ? Math.min(Math.abs(hit.rank - r.target), r.max) : r.max
  })
  return total
}

export type ScoreCounts = [score: number, players: number][]

export interface Standing {
  score: number
  /** players who finished, including you */
  n: number
  /** players with a strictly better score */
  better: number
  /** 1 + better: ties share a place, like the stat rankings */
  place: number
  /** "Top x%": your place as a share of the field, rounded up, at least 1 */
  top: number
  counts: ScoreCounts
}

export function standingFor(game: DailyGame, score: number, counts: ScoreCounts): Standing {
  const hi = HIGHER_IS_BETTER[game]
  let n = 0
  let better = 0
  for (const [s, c] of counts) {
    n += c
    if (hi ? s > score : s < score) better += c
  }
  n = Math.max(n, 1)
  const place = better + 1
  return { score, n, better, place, top: Math.max(1, Math.ceil((place / n) * 100)), counts }
}
