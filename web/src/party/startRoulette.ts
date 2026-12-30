import type { Entry } from '../data/rankings'
import { buildRanking } from '../data/rankings'
import { loadSeason } from '../data/loader'
import type { LeagueData } from '../data/useLeague'
import type { DailyRouletteRound } from '../daily/types'
import { makeRng, randomSeed } from '../engine/rng'
import { pickTarget } from '../engine/roulette'
import { basisOf, combos, type Setup } from '../pages/Roulette'
import type { StartPlayer } from './protocol'
import type { RouletteStart } from './roulette'

const keyFields = ({ id, rank, value, team, g, season }: Entry): Entry => (season == null ? { id, rank, value, team, g } : { id, rank, value, team, g, season })

/**
 * The host spins every round up front and sends them with their answer lists (everything ranked
 * within target + pool, like a daily), so every phone judges each round from the same frozen list.
 */
export async function buildRouletteStart(setup: Setup, data: LeagueData, players: StartPlayer[]): Promise<RouletteStart> {
  const rng = makeRng(randomSeed())
  const rounds: DailyRouletteRound[] = []
  for (const c of rng.shuffle(combos(data, setup))) {
    if (rounds.length >= setup.rounds) break
    const ranking = buildRanking(setup.league, c.stat, basisOf(setup), 'random', [await loadSeason(setup.league, c.season)])
    const target = pickTarget(rng, ranking, setup.pool)
    if (target == null) continue
    rounds.push({ season: c.season, stat: c.stat, target, max: setup.pool, entries: ranking.entries.filter((e) => e.rank <= target + setup.pool).map(keyFields) })
  }
  if (!rounds.length) throw new Error('No rounds fit these settings.')
  return { kind: 'roulette', players, setup, rounds }
}
