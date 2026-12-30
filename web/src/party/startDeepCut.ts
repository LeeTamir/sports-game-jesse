import type { Entry } from '../data/rankings'
import { buildRanking, seasonsWithStat } from '../data/rankings'
import { loadSeasons } from '../data/loader'
import type { LeagueData } from '../data/useLeague'
import { makeRng, randomSeed } from '../engine/rng'
import { availableStats } from '../components/SetupBits'
import type { DeepCutStart, OnlineDeepCutSetup } from './deepcut'
import type { StartPlayer } from './protocol'

const keyFields = ({ id, rank, value, team, g, season }: Entry): Entry => (season == null ? { id, rank, value, team, g } : { id, rank, value, team, g, season })

/** The host builds the list once (a surprise stat or random season picked here) and sends it frozen. */
export async function buildDeepCutStart(setup: OnlineDeepCutSetup, data: LeagueData, players: StartPlayer[]): Promise<DeepCutStart> {
  const rng = makeRng(randomSeed())
  const stat = setup.stat === 'random' ? rng.pick(availableStats(data.meta, setup.from, setup.to)) : setup.stat
  let metas = seasonsWithStat(data.meta.seasons, setup.from, setup.to, stat)
  if (setup.mode === 'random' && metas.length > 1) metas = [rng.pick(metas)]
  if (!metas.length) throw new Error('No seasons have that stat.')
  const seasons = metas.map((m) => m.season)
  const basis = setup.league === 'nba' ? setup.basis : 'total'
  const ranking = buildRanking(setup.league, stat, basis, setup.mode, await loadSeasons(setup.league, seasons))
  const entries = ranking.entries.filter((e) => e.rank <= setup.depth).map(keyFields)
  if (!entries.length) throw new Error('That list is empty.')
  return { kind: 'deepcut', players, setup: { ...setup, stat }, seasons, mode: setup.mode, depth: setup.depth, entries }
}
