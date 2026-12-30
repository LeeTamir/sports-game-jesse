import type { Entry, Ranking, Verdict } from '../data/rankings'
import type { GamePlayer } from './types'

export const DEPTHS = [10, 25, 50, 100, 150, 200] as const
export const STRIKES = 3

export type DeepCutResult = 'hit' | 'outside' | 'unqualified' | 'nodata' | 'forfeit' | 'timeout'

export interface DeepCutGuess {
  player: number
  id: string
  result: DeepCutResult
  rank?: number
  value?: number | null
  points: number
}

export interface DeepCutState {
  players: GamePlayer[]
  depth: number
  /** every entry ranked within the depth (ties can push this past `depth`) */
  list: Entry[]
  found: Record<string, number>
  guessed: Record<string, true>
  strikes: number[]
  scores: number[]
  turn: number
  log: DeepCutGuess[]
  over: boolean
}

export function initDeepCut(players: GamePlayer[], ranking: Pick<Ranking, 'entries'>, depth: number): DeepCutState {
  const list = ranking.entries.filter((e) => e.rank <= depth)
  return {
    players,
    depth,
    list,
    found: {},
    guessed: {},
    strikes: players.map(() => 0),
    scores: players.map(() => 0),
    turn: 0,
    log: [],
    over: list.length === 0,
  }
}

function nextTurn(s: DeepCutState): DeepCutState {
  const foundAll = Object.keys(s.found).length >= s.list.length
  const n = s.players.length
  for (let k = 1; k <= n; k++) {
    const i = (s.turn + k) % n
    if (s.strikes[i] < STRIKES && !foundAll) return { ...s, turn: i }
  }
  return { ...s, over: true }
}

export type GuessError = 'already-named' | 'game-over'

export function guessDeepCut(
  s: DeepCutState,
  id: string,
  verdict: Verdict,
): { state: DeepCutState; guess?: DeepCutGuess; error?: GuessError } {
  if (s.over) return { state: s, error: 'game-over' }
  if (s.guessed[id]) return { state: s, error: 'already-named' }
  const p = s.turn
  let guess: DeepCutGuess
  let next: DeepCutState = { ...s, guessed: { ...s.guessed, [id]: true } }
  if (verdict.kind === 'ranked' && verdict.entry.rank <= s.depth) {
    const pts = verdict.entry.rank
    guess = { player: p, id, result: 'hit', rank: verdict.entry.rank, value: verdict.entry.value, points: pts }
    next.found = { ...s.found, [id]: p }
    next.scores = s.scores.map((v, i) => (i === p ? v + pts : v))
  } else {
    guess =
      verdict.kind === 'ranked'
        ? { player: p, id, result: 'outside', rank: verdict.entry.rank, value: verdict.entry.value, points: 0 }
        : verdict.kind === 'unqualified'
          ? { player: p, id, result: 'unqualified', value: verdict.value, points: 0 }
          : { player: p, id, result: 'nodata', points: 0 }
    next.strikes = s.strikes.map((v, i) => (i === p ? v + 1 : v))
  }
  next.log = [...s.log, guess]
  next = nextTurn(next)
  return { state: next, guess }
}

/** Current player ends their run (uses up their strikes). */
export function forfeitDeepCut(s: DeepCutState): DeepCutState {
  if (s.over) return s
  const p = s.turn
  const next = {
    ...s,
    strikes: s.strikes.map((v, i) => (i === p ? STRIKES : v)),
    log: [...s.log, { player: p, id: '', result: 'forfeit' as const, points: 0 }],
  }
  return nextTurn(next)
}

/** Current player ran out of time (online play): a strike, and the turn moves on. */
export function timeoutDeepCut(s: DeepCutState): DeepCutState {
  if (s.over) return s
  const p = s.turn
  const next = {
    ...s,
    strikes: s.strikes.map((v, i) => (i === p ? v + 1 : v)),
    log: [...s.log, { player: p, id: '', result: 'timeout' as const, points: 0 }],
  }
  return nextTurn(next)
}

export function standings(s: { players: GamePlayer[]; scores: number[] }) {
  return s.players
    .map((pl, i) => ({ ...pl, index: i, score: s.scores[i] }))
    .sort((a, b) => b.score - a.score)
}
