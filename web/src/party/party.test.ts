import { describe, expect, it } from 'vitest'
import type { Entry, Verdict } from '../data/rankings'
import type { LogEntry } from './protocol'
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
const reveal = (round: number, items: [string, string][]): LogEntry => ({ t: 'unseal', group: guessGroup(round), items: items.map(([by, id]) => ({ by, payload: { id } })) })
const next = (round: number, host = true): LogEntry => ({ t: 'act', by: 'a', host, payload: { t: 'next', round } })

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
    const bad = replayRoulette(start, [{ t: 'unseal', group: 'r0', items: [{ by: 'a', payload: { id: '<script>' } }, { by: 'b', payload: null }] }], explain)
    expect(bad.current!.guesses).toEqual([null, null])
  })
})
