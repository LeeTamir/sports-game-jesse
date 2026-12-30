import { loadBidPool } from '../data/loader'
import { initBidFive } from '../engine/bidfive'
import { randomSeed } from '../engine/rng'
import { store } from '../lib/storage'
import { cluesKey, shownKey } from '../pages/BidFive'
import { trimForOnline, type BidStart, type OnlineBidSetup } from './bidfive'
import type { StartPlayer } from './protocol'

/**
 * The host deals the draft from its copy of the card pool, skipping the players its last draft
 * showed and moving on to fresh clues (like a one-phone draft), and sends the dealt state frozen.
 */
export async function buildBidStart(setup: OnlineBidSetup, players: StartPlayer[]): Promise<BidStart> {
  if (players.length < 2) throw new Error('Blind Bid Five needs at least 2 players.')
  const pool = await loadBidPool(setup.league)
  const exclude = store.get<string[]>(shownKey(setup), [])
  const clueHistory = store.get<Record<string, number>>(cluesKey(setup.league), {})
  const managers = players.map(({ name, color }) => ({ name, color }))
  const state = initBidFive({ league: setup.league, pool: setup.pool, hint: setup.hint, budget: setup.budget, managers }, pool, { exclude, clueHistory, seed: randomSeed() })
  return { kind: 'bidfive', players, setup, state: trimForOnline(state) }
}
