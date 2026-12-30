import { describe, expect, it } from 'vitest'
import type { Entry, Verdict } from '../data/rankings'
import type { LogEntry } from './protocol'
import { replayDeepCut, type DeepCutStart } from './deepcut'
import { guessGroup, replayRoulette, type RouletteStart } from './roulette'

const entry = (id: string, rank: number): Entry => ({ id, rank, value: 100 - rank, team: 'X', g: 70 })
const list = Array.from({ length: 40 }, (_, i) => entry(`p${i + 1}`, i + 1))
const start: RouletteStart = {
  kind: 'roulette',
  players: [
    { id: 'a', name: 'Ann', color: '#111' },
    { id: 'b', name: 'Ben', color: '#222' },
  ],
  setup: { league: 'nba', from: 2020, to: 2024, stat: 'random', basis: 'pergame', pool: 25, rounds: 2 },
  rounds: [
    { season: 2020, stat: 'pts', target: 5, max: 25, entries: list },
    { season: 2021, stat: 'ast', target: 10, max: 25, entries: list },
  ],
}
const explain = (_round: number, id: string): Verdict => {
  const e = list.find((x) => x.id === id)
  return e ? { kind: 'ranked', entry: e } : { kind: 'nodata' }
}
const reveal = (round: number, items: [string, string][]): LogEntry => ({ t: 'unseal', group: guessGroup(round), items: items.map(([by, id]) => ({ by, payload: { id } })), at: 0 })
const next = (round: number, host = true): LogEntry => ({ t: 'act', by: 'a', host, payload: { t: 'next', round }, at: 0 })

describe('online roulette replay', () => {
  it('opens a round when its guesses unseal, and moves on only on the host’s next', () => {
    let s = replayRoulette(start, [], explain)
    expect([s.phase, s.history.length]).toEqual(['guess', 0])
    s = replayRoulette(start, [reveal(0, [['a', 'p5'], ['b', 'p8']])], explain)
    expect(s.phase).toBe('reveal')
    expect(s.current!.guesses.map((g) => g?.cost)).toEqual([0, 3])
    // a player's "next", or one for the wrong round, changes nothing
    expect(replayRoulette(start, [reveal(0, [['a', 'p5']]), next(0, false)], explain).phase).toBe('reveal')
    expect(replayRoulette(start, [reveal(0, [['a', 'p5']]), next(1)], explain).phase).toBe('reveal')
    s = replayRoulette(start, [reveal(0, [['a', 'p5'], ['b', 'p8']]), next(0)], explain)
    expect([s.phase, s.history.length, s.totals]).toEqual(['guess', 1, [0, 3]])
  })

  it('lets two players pick the same name, and charges the max for no pick', () => {
    const log = [reveal(0, [['a', 'p7'], ['b', 'p7']]), next(0), reveal(1, [['b', 'nobody'], ['a', 'p10']]), next(1)]
    const s = replayRoulette(start, log, explain)
    expect(s.phase).toBe('over')
    expect(s.totals).toEqual([2 + 0, 2 + 25])
    // the host opened round 2 before Ben picked
    const t = replayRoulette(start, [reveal(0, [['a', 'p5']]), next(0), reveal(1, []), next(1)], explain)
    expect(t.totals).toEqual([0 + 25, 25 + 25])
  })

  it('ignores a stale or repeated reveal, and bad ids', () => {
    const s = replayRoulette(start, [reveal(0, [['a', 'p5']]), reveal(0, [['a', 'p1']]), reveal(1, [['a', 'p1']])], explain)
    expect(s.current!.guesses[0]?.id).toBe('p5')
    const bad = replayRoulette(start, [{ t: 'unseal', group: 'r0', items: [{ by: 'a', payload: { id: '<script>' } }, { by: 'b', payload: null }], at: 0 }], explain)
    expect(bad.current!.guesses).toEqual([null, null])
  })
})

describe('online deep cut replay', () => {
  const dc: DeepCutStart = {
    kind: 'deepcut',
    players: [
      { id: 'a', name: 'Ann', color: '#111' },
      { id: 'b', name: 'Ben', color: '#222' },
    ],
    setup: { league: 'nba', from: 2024, to: 2024, stat: 'pts', basis: 'pergame', mode: 'sum', depth: 10, showValues: false, timer: 30 },
    seasons: [2024],
    mode: 'sum',
    depth: 10,
    entries: list.slice(0, 10),
  }
  const T0 = 1_000_000
  const act = (by: string, payload: unknown, at: number, host = false): LogEntry => ({ t: 'act', by, host, payload, at })
  const ex = (id: string): Verdict => explain(0, id)

  it('takes moves only from the player whose turn it is, numbered in order', () => {
    const log = [
      act('b', { t: 'guess', n: 0, id: 'p3' }, T0 + 1000), // not Ben's turn
      act('a', { t: 'guess', n: 0, id: 'p3' }, T0 + 2000), // Ann: hit, 3 points
      act('a', { t: 'guess', n: 1, id: 'p4' }, T0 + 3000), // not Ann's turn any more
      act('b', { t: 'guess', n: 0, id: 'p5' }, T0 + 3500), // stale number
      act('b', { t: 'guess', n: 1, id: 'p30' }, T0 + 4000), // Ben: outside the top 10, a strike
    ]
    const { state, turnStart } = replayDeepCut(dc, log, ex, T0)
    expect(state.scores).toEqual([3, 0])
    expect(state.strikes).toEqual([0, 1])
    expect(state.turn).toBe(0)
    expect(turnStart).toBe(T0 + 4000)
  })

  it('counts a timeout only once the room’s clock shows the turn ran out', () => {
    const early = replayDeepCut(dc, [act('b', { t: 'timeout', n: 0 }, T0 + 29_000)], ex, T0)
    expect(early.state.log).toHaveLength(0)
    const late = replayDeepCut(dc, [act('b', { t: 'timeout', n: 0 }, T0 + 29_000), act('b', { t: 'timeout', n: 0 }, T0 + 30_500), act('a', { t: 'timeout', n: 0 }, T0 + 30_600)], ex, T0)
    expect(late.state.strikes).toEqual([1, 0])
    expect(late.state.log.map((g) => g.result)).toEqual(['timeout'])
    expect(late.state.turn).toBe(1)
    // no timer: timeouts never count, but the host can skip
    const untimed = { ...dc, setup: { ...dc.setup, timer: 0 } }
    expect(replayDeepCut(untimed, [act('b', { t: 'timeout', n: 0 }, T0 + 99_000)], ex, T0).state.log).toHaveLength(0)
    expect(replayDeepCut(untimed, [act('b', { t: 'skip', n: 0 }, T0 + 5000)], ex, T0).state.log).toHaveLength(0)
    expect(replayDeepCut(untimed, [act('b', { t: 'skip', n: 0 }, T0 + 5000, true)], ex, T0).state.strikes).toEqual([1, 0])
  })

  it('ignores a name already taken (the player tries again), and ends when everyone is out', () => {
    const log = [act('a', { t: 'guess', n: 0, id: 'p1' }, T0 + 1), act('b', { t: 'guess', n: 1, id: 'p1' }, T0 + 2), act('b', { t: 'forfeit', n: 1 }, T0 + 3)]
    const s = replayDeepCut(dc, log, ex, T0).state
    expect(s.strikes).toEqual([0, 3])
    const out = [...log, ...[2, 3, 4].map((n) => act('a', { t: 'guess', n, id: `p${30 + n}` }, T0 + 10 + n))]
    const end = replayDeepCut(dc, out, ex, T0).state
    expect(end.over).toBe(true)
    expect(end.scores).toEqual([1, 0])
  })
})
