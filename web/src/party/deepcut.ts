import type { Entry, RangeMode, Verdict } from '../data/rankings'
import { forfeitDeepCut, guessDeepCut, initDeepCut, timeoutDeepCut, type DeepCutState } from '../engine/deepcut'
import type { Setup } from '../pages/DeepCut'
import type { GameStart, LogEntry } from './protocol'

/**
 * Online Deep Cut: players take turns naming players, each on their own phone. The host's start
 * message carries the list (every entry ranked within the depth, frozen like a daily) and the seasons
 * it came from, so every phone rebuilds the same ranking to explain misses.
 *
 * Moves carry n, the number of moves already made, so a late or repeated one is ignored:
 * - guess / forfeit: only from the player whose turn it is;
 * - timeout: from anyone, but it counts only if the room's clock shows the turn's time had run out
 *   (each log entry is stamped by the room), so no phone's clock can cut a turn short;
 * - skip: the host's way past someone who's gone when there's no timer. Same effect as a timeout.
 */

export type OnlineDeepCutSetup = Setup & {
  /** seconds per turn; 0 for no timer */
  timer: number
}

export interface DeepCutStart extends GameStart {
  kind: 'deepcut'
  setup: OnlineDeepCutSetup
  /** the seasons and mode the list was built from (a random season already picked) */
  seasons: number[]
  mode: RangeMode
  depth: number
  entries: Entry[]
}

export type DeepCutMove = { t: 'guess'; n: number; id: string } | { t: 'forfeit'; n: number } | { t: 'timeout'; n: number } | { t: 'skip'; n: number }

export const TIMERS = [0, 30, 45, 60, 90] as const

const ID_RE = /^[\w.'-]{1,24}$/

export interface DeepCutReplay {
  state: DeepCutState
  /** when the current turn began, on the room's clock */
  turnStart: number
}

export function replayDeepCut(start: DeepCutStart, log: LogEntry[], explain: (id: string) => Verdict, startedAt: number): DeepCutReplay {
  const players = start.players.map(({ name, color }) => ({ name, color }))
  let s = initDeepCut(players, { entries: start.entries }, start.depth)
  let turnStart = startedAt
  const limit = start.setup.timer * 1000
  for (const e of log) {
    if (s.over) break
    if (e.t !== 'act') continue
    const m = e.payload as DeepCutMove | null
    if (!m || typeof m !== 'object' || m.n !== s.log.length) continue
    const theirs = e.by === start.players[s.turn]?.id
    let next: DeepCutState | null = null
    if (m.t === 'guess' && theirs && typeof m.id === 'string' && ID_RE.test(m.id)) {
      const r = guessDeepCut(s, m.id, explain(m.id))
      if (!r.error) next = r.state
    } else if (m.t === 'forfeit' && theirs) next = forfeitDeepCut(s)
    else if (m.t === 'timeout' && limit > 0 && e.at - turnStart >= limit) next = timeoutDeepCut(s)
    else if (m.t === 'skip' && e.host) next = timeoutDeepCut(s)
    if (next) {
      s = next
      turnStart = e.at
    }
  }
  return { state: s, turnStart }
}
