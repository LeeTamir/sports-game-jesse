import type { Entry, Ranking, Verdict } from '../data/rankings'

/**
 * A ranking whose list comes from a daily's frozen answer key. Players in the key are judged by the
 * key. Anyone else is explained from today's data, so a miss still reads "ranked #87" or "didn't
 * qualify". If today's data would place them inside the key's cutoff, they are pushed just past it,
 * so the game always scores exactly as the scores API does.
 */
export function frozenRanking(live: Ranking, key: Entry[], cutoff: number): Ranking {
  const byId = new Map(key.map((e) => [e.id, e]))
  const explain = (id: string): Verdict => {
    const hit = byId.get(id)
    if (hit) return { kind: 'ranked', entry: hit }
    const v = live.explain(id)
    if (v.kind === 'ranked' && v.entry.rank <= cutoff) return { kind: 'ranked', entry: { ...v.entry, rank: cutoff + 1 } }
    return v
  }
  return { ...live, entries: key, byId, explain }
}
