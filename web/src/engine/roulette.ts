import type { Ranking, Verdict } from '../data/rankings'
import type { Rng } from './rng'
import type { GamePlayer } from './types'

export const RANK_POOLS = [10, 25, 50, 100] as const
export const ROUND_RANGE = [3, 10] as const

export interface RouletteRound {
  season: number
  stat: string
  target: number
  /** worst possible cost for the round (the rank pool size) */
  max: number
}

export interface RouletteGuess {
  id: string
  rank: number | null
  value: number | null
  cost: number
  kind: Verdict['kind']
}

export interface RoundRecord {
  round: RouletteRound
  order: number[]
  guesses: (RouletteGuess | null)[]
}

export interface RouletteState {
  players: GamePlayer[]
  totalRounds: number
  pool: number
  history: RoundRecord[]
  current: (RoundRecord & { turn: number }) | null
  totals: number[]
  phase: 'pick' | 'guess' | 'reveal' | 'over'
  usedKeys: string[]
}

export const roundKey = (season: number, stat: string) => `${season}:${stat}`

export function initRoulette(players: GamePlayer[], totalRounds: number, pool: number): RouletteState {
  return { players, totalRounds, pool, history: [], current: null, totals: players.map(() => 0), phase: 'pick', usedKeys: [] }
}

/** Guessing order rotates so a different player starts each round. */
export function roundOrder(nPlayers: number, roundIndex: number): number[] {
  return Array.from({ length: nPlayers }, (_, k) => (roundIndex + k) % nPlayers)
}

export function startRound(s: RouletteState, round: RouletteRound): RouletteState {
  const idx = s.history.length
  return {
    ...s,
    phase: 'guess',
    usedKeys: [...s.usedKeys, roundKey(round.season, round.stat)],
    current: { round, order: roundOrder(s.players.length, idx), guesses: s.players.map(() => null), turn: 0 },
  }
}

export function costFor(verdict: Verdict, round: RouletteRound): RouletteGuess {
  if (verdict.kind === 'ranked') {
    const d = Math.abs(verdict.entry.rank - round.target)
    return { id: '', rank: verdict.entry.rank, value: verdict.entry.value, cost: Math.min(d, round.max), kind: 'ranked' }
  }
  return {
    id: '',
    rank: null,
    value: verdict.kind === 'unqualified' ? verdict.value : null,
    cost: round.max,
    kind: verdict.kind,
  }
}

export function submitGuess(
  s: RouletteState,
  id: string,
  verdict: Verdict,
): { state: RouletteState; error?: 'taken' | 'not-guessing' } {
  const c = s.current
  if (!c || s.phase !== 'guess') return { state: s, error: 'not-guessing' }
  if (c.guesses.some((g) => g?.id === id)) return { state: s, error: 'taken' }
  const player = c.order[c.turn]
  const guess = { ...costFor(verdict, c.round), id }
  const guesses = c.guesses.map((g, i) => (i === player ? guess : g))
  const turn = c.turn + 1
  const done = turn >= c.order.length
  return { state: { ...s, current: { ...c, guesses, turn }, phase: done ? 'reveal' : 'guess' } }
}

export function finishRound(s: RouletteState): RouletteState {
  const c = s.current
  if (!c) return s
  const totals = s.totals.map((t, i) => t + (c.guesses[i]?.cost ?? c.round.max))
  const history = [...s.history, { round: c.round, order: c.order, guesses: c.guesses }]
  return { ...s, totals, history, current: null, phase: history.length >= s.totalRounds ? 'over' : 'pick' }
}

/** Choose a target rank that someone actually holds (ties can skip numbers). */
export function pickTarget(rng: Rng, ranking: Pick<Ranking, 'entries'>, pool: number): number | null {
  const ranks = [...new Set(ranking.entries.filter((e) => e.rank <= pool).map((e) => e.rank))]
  if (ranks.length < Math.min(pool, 5)) return null
  return rng.pick(ranks)
}

export function rouletteStandings(s: RouletteState) {
  return s.players.map((p, i) => ({ ...p, index: i, total: s.totals[i] })).sort((a, b) => a.total - b.total)
}
