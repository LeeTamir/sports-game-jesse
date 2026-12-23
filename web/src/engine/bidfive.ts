import type { BidCard, BidPoolFile, League } from '../data/types'
import { makeRng } from './rng'
import type { GamePlayer } from './types'

export const PASSES = 5
export const BUDGET_RANGE = [5, 500] as const
export const MANAGER_RANGE = [2, 6] as const

export type PoolKind = 'alltime' | 'current'
export type HintKind = 'clues' | 'stat'

export interface BidConfig {
  league: League
  pool: PoolKind
  hint: HintKind
  budget: number
  managers: GamePlayer[]
}

export interface RosterSpot {
  cardId: string
  price: number
}

export interface Manager {
  budget: number
  passes: number
  roster: Record<string, RosterSpot | null>
}

export type BidAction = { type: 'bid'; amount: number } | { type: 'pass' } | { type: 'drop' }

export interface AuctionLog {
  m: number
  action: 'bid' | 'pass' | 'drop' | 'auto-drop' | 'claim'
  amount?: number
}

export interface Auction {
  cardId: string
  slot: string
  clueIdx: number
  /** managers who need this slot, in turn order */
  participants: number[]
  /** participants with money left, who act in turn */
  actors: number[]
  out: number[]
  turn: number | null
  high: number | null
  highBidder: number | null
  /** a broke manager holding a free ($0) claim on the card */
  claimant: number | null
  log: AuctionLog[]
}

export interface BidState {
  config: BidConfig
  slots: string[]
  cards: Record<string, BidCard>
  managers: Manager[]
  queues: Record<string, string[]>
  /** cards held back because they appeared in the previous draft; used only if a slot runs dry */
  reserve: Record<string, string[]>
  discarded: string[]
  shown: string[]
  clueHistory: Record<string, number>
  starter: number
  rng: number
  auction: Auction | null
  phase: 'auction' | 'sold' | 'discarded' | 'over'
  lastResult: { cardId: string; winner: number | null; price: number } | null
}

export function initBidFive(
  config: BidConfig,
  pool: BidPoolFile,
  opts: { exclude?: string[]; clueHistory?: Record<string, number>; seed: number },
): BidState {
  const rng = makeRng(opts.seed)
  const cards = pool.pools[config.pool]
  const exclude = new Set(opts.exclude ?? [])
  const queues: Record<string, string[]> = {}
  const reserve: Record<string, string[]> = {}
  for (const slot of pool.slots) {
    const ids = cards.filter((c) => c.slot === slot).map((c) => c.id)
    queues[slot] = rng.shuffle(ids.filter((id) => !exclude.has(id)))
    reserve[slot] = rng.shuffle(ids.filter((id) => exclude.has(id)))
  }
  const state: BidState = {
    config,
    slots: pool.slots,
    cards: Object.fromEntries(cards.map((c) => [c.id, c])),
    managers: config.managers.map(() => ({
      budget: config.budget,
      passes: PASSES,
      roster: Object.fromEntries(pool.slots.map((s) => [s, null])),
    })),
    queues,
    reserve,
    discarded: [],
    shown: [],
    clueHistory: { ...(opts.clueHistory ?? {}) },
    starter: 0,
    rng: rng.state(),
    auction: null,
    phase: 'auction',
    lastResult: null,
  }
  return dealNext(state)
}

const needs = (m: Manager, slot: string) => m.roster[slot] == null

function drawCard(s: BidState, slot: string): { id: string; s: BidState } | null {
  const take = (list: string[]) => list.find((id) => !onRoster(s, id))
  for (const src of ['queues', 'reserve'] as const) {
    const list = s[src][slot]
    const id = take(list)
    if (id) return { id, s: { ...s, [src]: { ...s[src], [slot]: list.filter((x) => x !== id) } } }
  }
  // last resort so a position never runs out: bring back a passed-over card
  const id = s.discarded.find((x) => s.cards[x].slot === slot && !onRoster(s, x))
  if (id) return { id, s: { ...s, discarded: s.discarded.filter((x) => x !== id) } }
  return null
}

function onRoster(s: BidState, id: string) {
  return s.managers.some((m) => Object.values(m.roster).some((r) => r?.cardId === id))
}

export function dealNext(s0: BidState): BidState {
  let s = s0
  const open = s.slots.filter((slot) => s.managers.some((m) => needs(m, slot)))
  if (!open.length) return { ...s, auction: null, phase: 'over' }
  const rng = makeRng(s.rng)
  // weight positions by how many managers still need them
  const weighted = open.flatMap((slot) => s.managers.filter((m) => needs(m, slot)).map(() => slot))
  let slot = rng.pick(weighted)
  let drawn = drawCard(s, slot)
  if (!drawn) {
    for (const alt of open) {
      drawn = drawCard(s, alt)
      if (drawn) {
        slot = alt
        break
      }
    }
  }
  if (!drawn) throw new Error('card pool exhausted')
  s = drawn.s
  const id = drawn.id
  const card = s.cards[id]
  const clueIdx = ((s.clueHistory[id] ?? -1) + 1) % Math.max(1, card.clues.length)
  const n = s.managers.length
  const order = Array.from({ length: n }, (_, k) => (s.starter + k) % n)
  const participants = order.filter((i) => needs(s.managers[i], slot))
  const actors = participants.filter((i) => s.managers[i].budget > 0)
  const claimant = participants.find((i) => s.managers[i].budget === 0) ?? null
  const auction: Auction = {
    cardId: id,
    slot,
    clueIdx,
    participants,
    actors,
    out: [],
    turn: actors[0] ?? null,
    high: claimant != null ? 0 : null,
    highBidder: claimant,
    claimant,
    log: claimant != null ? [{ m: claimant, action: 'claim', amount: 0 }] : [],
  }
  const next: BidState = {
    ...s,
    rng: rng.state(),
    starter: (s.starter + 1) % n,
    shown: s.shown.includes(id) ? s.shown : [...s.shown, id],
    clueHistory: { ...s.clueHistory, [id]: clueIdx },
    auction,
    phase: 'auction',
    lastResult: null,
  }
  return advance(next, null)
}

/** What the manager on the clock may do. */
export function allowed(s: BidState): { bid: boolean; minBid: number; maxBid: number; pass: boolean; drop: boolean } {
  const a = s.auction
  if (!a || a.turn == null || s.phase !== 'auction') return { bid: false, minBid: 0, maxBid: 0, pass: false, drop: false }
  const m = s.managers[a.turn]
  const minBid = (a.high ?? 0) + 1
  return {
    bid: m.budget >= minBid,
    minBid,
    maxBid: m.budget,
    pass: a.high == null && m.passes > 0,
    drop: a.high != null,
  }
}

export function act(s: BidState, action: BidAction): { state: BidState; error?: string } {
  const a = s.auction
  if (!a || a.turn == null || s.phase !== 'auction') return { state: s, error: 'no auction' }
  const m = a.turn
  const can = allowed(s)
  let auction = a
  if (action.type === 'bid') {
    const amt = Math.floor(action.amount)
    if (!can.bid || amt < can.minBid || amt > can.maxBid) return { state: s, error: `bid must be $${can.minBid}–$${can.maxBid}` }
    auction = { ...a, high: amt, highBidder: m, log: [...a.log, { m, action: 'bid', amount: amt }] }
  } else if (action.type === 'pass') {
    if (!can.pass) return { state: s, error: a.high != null ? 'there is a bid: drop out instead' : 'no passes left' }
    auction = { ...a, out: [...a.out, m], log: [...a.log, { m, action: 'pass' }] }
    s = { ...s, managers: s.managers.map((x, i) => (i === m ? { ...x, passes: x.passes - 1 } : x)) }
  } else {
    if (!can.drop) return { state: s, error: 'nothing to drop out of' }
    auction = { ...a, out: [...a.out, m], log: [...a.log, { m, action: 'drop' }] }
  }
  return { state: advance({ ...s, auction }, m) }
}

function advance(s: BidState, last: number | null): BidState {
  let a = s.auction!
  // anyone who can no longer beat the high bid drops out automatically
  const high = a.high
  if (high != null) {
    for (const i of a.actors) {
      if (!a.out.includes(i) && i !== a.highBidder && s.managers[i].budget <= high) {
        a = { ...a, out: [...a.out, i], log: [...a.log, { m: i, action: 'auto-drop' }] }
      }
    }
  }
  const active = a.actors.filter((i) => !a.out.includes(i) && i !== a.highBidder)
  if (!active.length) {
    if (a.highBidder != null) return sell({ ...s, auction: { ...a, turn: null } }, a.highBidder, a.high ?? 0)
    return {
      ...s,
      auction: { ...a, turn: null },
      discarded: [...s.discarded, a.cardId],
      phase: 'discarded',
      lastResult: { cardId: a.cardId, winner: null, price: 0 },
    }
  }
  // next active actor after the one who just acted, in table order
  let turn = active[0]
  if (last != null) {
    const pos = a.actors.indexOf(last)
    for (let k = 1; k <= a.actors.length; k++) {
      const cand = a.actors[(pos + k) % a.actors.length]
      if (active.includes(cand)) {
        turn = cand
        break
      }
    }
  }
  return { ...s, auction: { ...a, turn } }
}

function sell(s: BidState, winner: number, price: number): BidState {
  const a = s.auction!
  const managers = s.managers.map((m, i) =>
    i === winner ? { ...m, budget: m.budget - price, roster: { ...m.roster, [a.slot]: { cardId: a.cardId, price } } } : m,
  )
  return { ...s, managers, phase: 'sold', lastResult: { cardId: a.cardId, winner, price } }
}

/** Move on after a sale or discard has been shown. */
export function continueDraft(s: BidState): BidState {
  if (s.phase === 'auction' || s.phase === 'over') return s
  return dealNext(s)
}

export function teamRating(s: BidState, m: number): number {
  return Object.values(s.managers[m].roster).reduce((sum, r) => sum + (r ? s.cards[r.cardId].rating : 0), 0)
}

export function bidStandings(s: BidState) {
  return s.config.managers
    .map((p, i) => ({ ...p, index: i, rating: teamRating(s, i), left: s.managers[i].budget }))
    .sort((a, b) => b.rating - a.rating || b.left - a.left)
}

export function currentHint(s: BidState): string {
  const a = s.auction ?? (s.lastResult ? { cardId: s.lastResult.cardId, clueIdx: s.clueHistory[s.lastResult.cardId] ?? 0 } : null)
  if (!a) return ''
  const c = s.cards[a.cardId]
  return s.config.hint === 'stat' ? c.best : (c.clues[a.clueIdx] ?? c.clues[0])
}
