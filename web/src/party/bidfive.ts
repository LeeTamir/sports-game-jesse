import { act, allowed, continueDraft, PASSES, type BidAction, type BidState, type HintKind, type PoolKind } from '../engine/bidfive'
import type { League } from '../data/types'
import type { GameStart, LogEntry } from './protocol'

/**
 * Online Blind Bid Five. The host deals the draft (initBidFive with its own seed and history) and
 * sends the dealt state, trimmed to the cards the draft could ever need, so the daily refresh of the
 * card pool can't make two phones draw differently. Every phone then replays the same moves through
 * the same pure engine.
 *
 * Moves carry n, the number of moves already made:
 * - bid / pass / drop: only from the manager on the clock;
 * - next: the host moves everyone on after a sale or discard;
 * - timeout / skip: as in Deep Cut (a timeout counts only if the room's clock shows the turn ran out;
 *   skip is the host's). Either way the manager on the clock does the least they can: drop out if
 *   there's a bid, pass if they have a pass left, otherwise bid the minimum.
 */

export interface OnlineBidSetup {
  league: League
  pool: PoolKind
  hint: HintKind
  budget: number
  /** seconds per turn; 0 for no timer */
  timer: number
}

export interface BidStart extends GameStart {
  kind: 'bidfive'
  setup: OnlineBidSetup
  state: BidState
}

export type BidMove =
  | { t: 'bid'; n: number; amount: number }
  | { t: 'pass'; n: number }
  | { t: 'drop'; n: number }
  | { t: 'next'; n: number }
  | { t: 'timeout'; n: number }
  | { t: 'skip'; n: number }

/** What a manager who ran out of time does: the least they can. */
export function timeoutAction(s: BidState): BidAction {
  const can = allowed(s)
  if (can.drop) return { type: 'drop' }
  if (can.pass) return { type: 'pass' }
  return { type: 'bid', amount: can.minBid }
}

/**
 * The dealt state, cut down to the cards a draft of this size could ever draw: per position, every
 * manager filling it plus one discard per pass in the room (each discard uses up at least one pass).
 */
export function trimForOnline(s: BidState): BidState {
  const n = s.managers.length
  const k = n * (PASSES + 1) + 5
  const queues: Record<string, string[]> = {}
  const reserve: Record<string, string[]> = {}
  for (const slot of s.slots) {
    queues[slot] = s.queues[slot].slice(0, k)
    reserve[slot] = s.reserve[slot].slice(0, Math.max(0, k - queues[slot].length))
  }
  const keep = new Set([...Object.values(queues).flat(), ...Object.values(reserve).flat(), ...s.shown, ...s.discarded, ...(s.auction ? [s.auction.cardId] : [])])
  return {
    ...s,
    queues,
    reserve,
    cards: Object.fromEntries([...keep].map((id) => [id, s.cards[id]])),
    clueHistory: Object.fromEntries(Object.entries(s.clueHistory).filter(([id]) => keep.has(id))),
  }
}

export interface BidReplay {
  state: BidState
  /** moves applied so far: the n the next move must carry */
  moves: number
  /** when the current turn began, on the room's clock */
  turnStart: number
}

export function replayBid(start: BidStart, log: LogEntry[], startedAt: number): BidReplay {
  let s = start.state
  let moves = 0
  let turnStart = startedAt
  const limit = start.setup.timer * 1000
  for (const e of log) {
    if (s.phase === 'over') break
    if (e.t !== 'act') continue
    const m = e.payload as BidMove | null
    if (!m || typeof m !== 'object' || m.n !== moves) continue
    const a = s.auction
    const onClock = s.phase === 'auction' && a?.turn != null && e.by === start.players[a.turn]?.id
    let next: BidState | null = null
    if (m.t === 'bid' && onClock && typeof m.amount === 'number') next = tryAct(s, { type: 'bid', amount: m.amount })
    else if (m.t === 'pass' && onClock) next = tryAct(s, { type: 'pass' })
    else if (m.t === 'drop' && onClock) next = tryAct(s, { type: 'drop' })
    else if (m.t === 'next' && e.host && (s.phase === 'sold' || s.phase === 'discarded')) next = continueDraft(s)
    else if ((m.t === 'timeout' && limit > 0 && e.at - turnStart >= limit) || (m.t === 'skip' && e.host)) {
      if (s.phase === 'auction' && a?.turn != null) next = tryAct(s, timeoutAction(s))
    }
    if (next) {
      s = next
      moves++
      turnStart = e.at
    }
  }
  return { state: s, moves, turnStart }
}

function tryAct(s: BidState, action: BidAction): BidState | null {
  const r = act(s, action)
  return r.error ? null : r.state
}
