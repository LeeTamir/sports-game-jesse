/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BidPoolFile } from '../data/types'
import { allowed, initBidFive, PASSES, type BidState } from '../engine/bidfive'
import { makeRng } from '../engine/rng'
import { replayBid, timeoutAction, trimForOnline, type BidMove, type BidStart } from './bidfive'
import type { LogEntry } from './protocol'

const pool = (league: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../public/data/bid/${league}.json`, import.meta.url)), 'utf8')) as BidPoolFile
const COLORS = ['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8']

function startFor(n: number, opts: { budget?: number; seed?: number; timer?: number; league?: 'nba' | 'nfl'; kind?: 'alltime' | 'current' } = {}): BidStart {
  const league = opts.league ?? 'nba'
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: COLORS[i] }))
  const setup = { league, pool: opts.kind ?? ('alltime' as const), hint: 'clues' as const, budget: opts.budget ?? 20, timer: opts.timer ?? 0 }
  const state = initBidFive({ ...setup, managers: players.map(({ name, color }) => ({ name, color })) }, pool(league), { seed: opts.seed ?? 1 })
  return { kind: 'bidfive', players, setup, state: trimForOnline(state) }
}
const act = (by: string, payload: BidMove, at = 0, host = false): LogEntry => ({ t: 'act', by, host, payload, at })
const onClock = (start: BidStart, s: BidState) => start.players[s.auction!.turn!].id

describe('online bid five replay', () => {
  it('takes moves only from the manager on the clock, numbered in order; only the host moves on', () => {
    const start = startFor(2)
    let r = replayBid(start, [], 0)
    const first = onClock(start, r.state)
    const other = start.players.find((p) => p.id !== first)!.id
    const log: LogEntry[] = [act(other, { t: 'bid', n: 0, amount: 3 }), act(first, { t: 'bid', n: 1, amount: 3 }), act(first, { t: 'bid', n: 0, amount: 3 })]
    r = replayBid(start, log, 0)
    expect(r.moves).toBe(1)
    expect(r.state.auction!.high).toBe(3)
    // the other manager drops out: sold; a player's "next" does nothing, the host's deals the next card
    log.push(act(other, { t: 'drop', n: 1 }))
    r = replayBid(start, log, 0)
    expect(r.state.phase).toBe('sold')
    log.push(act(first, { t: 'next', n: 2 }))
    expect(replayBid(start, log, 0).state.phase).toBe('sold')
    log.push(act(first, { t: 'next', n: 2 }, 0, true))
    expect(replayBid(start, log, 0).state.phase).toBe('auction')
  })

  it('a timeout counts only once the room’s clock shows the turn ran out, and does the least the manager can', () => {
    const start = startFor(2, { timer: 30 })
    const s0 = replayBid(start, [], 1000).state
    const who = onClock(start, s0)
    expect(timeoutAction(s0)).toEqual({ type: 'pass' })
    expect(replayBid(start, [act(who, { t: 'timeout', n: 0 }, 30_000)], 1000).moves).toBe(0)
    const r = replayBid(start, [act(who, { t: 'timeout', n: 0 }, 31_000)], 1000)
    expect(r.moves).toBe(1)
    expect(r.state.managers[s0.auction!.turn!].passes).toBe(PASSES - 1)
    // with a bid on the table it drops out; with no passes left and no bid it bids the minimum
    const withBid = { ...s0, auction: { ...s0.auction!, high: 4, highBidder: 1 - s0.auction!.turn! } }
    expect(timeoutAction(withBid)).toEqual({ type: 'drop' })
    const noPasses = { ...s0, managers: s0.managers.map((m) => ({ ...m, passes: 0 })) }
    expect(timeoutAction(noPasses)).toEqual({ type: 'bid', amount: 1 })
  })

  it('the trimmed deal never runs out of cards, whatever the managers do', () => {
    for (const n of [2, 3, 5, 8])
      for (const kind of ['alltime', 'current'] as const)
        for (let seed = 1; seed <= 25; seed++) {
          const start = startFor(n, { seed, kind, budget: 10, league: seed % 2 ? 'nba' : 'nfl' })
          const rng = makeRng(seed * 31 + n)
          const log: LogEntry[] = []
          let r = replayBid(start, log, 0)
          for (let step = 0; step < 2000 && r.state.phase !== 'over'; step++) {
            const s = r.state
            let move: BidMove
            if (s.phase !== 'auction') move = { t: 'next', n: r.moves }
            else {
              const can = allowed(s)
              const x = rng.next()
              // pass as much as allowed, to push discards (and draws) to the limit
              move = can.pass && x < 0.7 ? { t: 'pass', n: r.moves } : can.bid && x < 0.85 ? { t: 'bid', n: r.moves, amount: can.minBid } : can.drop ? { t: 'drop', n: r.moves } : { t: 'bid', n: r.moves, amount: can.minBid }
            }
            log.push(act(s.phase === 'auction' ? onClock(start, s) : 'p0', move, 0, s.phase !== 'auction'))
            r = replayBid(start, log, 0)
            expect(r.moves).toBe(log.length)
          }
          expect(r.state.phase).toBe('over')
          for (const m of r.state.managers) expect(Object.values(m.roster).every(Boolean)).toBe(true)
        }
  }, 60_000)
})
