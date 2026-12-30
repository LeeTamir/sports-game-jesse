import type { Verdict } from '../data/rankings'
import type { DailyRouletteRound } from '../daily/types'
import { costFor, finishRound, initRoulette, startRound, type RouletteRound, type RouletteState } from '../engine/roulette'
import type { Setup } from '../pages/Roulette'
import type { GameStart, LogEntry } from './protocol'

/**
 * Online Rank Roulette: everyone guesses each round at the same time. The host's start message
 * carries every round with its frozen answer list (like a daily), so all phones judge the same way.
 * Guesses are sealed moves in group r0, r1, ...: they open together once everyone's in (or the host
 * opens the round early; anyone without a pick takes the worst cost). The host then moves everyone
 * on with a host move { t: 'next', round }.
 */

export interface RouletteStart extends GameStart {
  kind: 'roulette'
  setup: Setup
  rounds: DailyRouletteRound[]
}

export type RouletteMove = { t: 'next'; round: number }
export type RoulettePick = { id: string }

export const guessGroup = (round: number) => `r${round}`

const ID_RE = /^[\w.'-]{1,24}$/
const roundOf = (r: DailyRouletteRound): RouletteRound => ({ season: r.season, stat: r.stat, target: r.target, max: r.max })

/**
 * The game as of the log. Pure: every phone that replays the same log gets the same state.
 * explain(round, id) judges a pick against that round's answer list.
 */
export function replayRoulette(start: RouletteStart, log: LogEntry[], explain: (round: number, id: string) => Verdict): RouletteState {
  const players = start.players.map(({ name, color }) => ({ name, color }))
  let s = startRound(initRoulette(players, start.rounds.length, start.setup.pool), roundOf(start.rounds[0]))
  for (const e of log) {
    const r = s.history.length
    if (e.t === 'unseal' && e.group === guessGroup(r) && s.phase === 'guess' && s.current) {
      const picks = new Map<string, string>()
      for (const it of e.items) {
        const id = (it.payload as RoulettePick | null)?.id
        if (typeof id === 'string' && ID_RE.test(id)) picks.set(it.by, id)
      }
      const c = s.current
      // simultaneous: two players may pick the same name
      const guesses = start.players.map((p) => {
        const id = picks.get(p.id)
        return id ? { ...costFor(explain(r, id), c.round), id } : null
      })
      s = { ...s, current: { ...c, guesses, turn: c.order.length }, phase: 'reveal' }
    } else if (e.t === 'act' && e.host && (e.payload as RouletteMove | null)?.t === 'next' && (e.payload as RouletteMove).round === r && s.phase === 'reveal') {
      s = finishRound(s)
      if (s.phase !== 'over') s = startRound(s, roundOf(start.rounds[s.history.length]))
    }
  }
  return s
}
