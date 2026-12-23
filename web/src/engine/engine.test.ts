import { describe, expect, it } from 'vitest'
import { assignRanks, buildRanking, rangeMinGames, seasonMinGames } from '../data/rankings'
import { buildIndex, normalize, search } from '../data/search'
import type { BidPoolFile, PlayerInfo, Season, SeasonRow } from '../data/types'
import { act, allowed, continueDraft, initBidFive, PASSES, type BidState } from './bidfive'
import { forfeitDeepCut, guessDeepCut, initDeepCut } from './deepcut'
import { makeRng } from './rng'
import { finishRound, initRoulette, pickTarget, roundOrder, startRound, submitGuess } from './roulette'

function season(seasonId: number, games: number, rows: [string, number, Record<string, number | null>][]): Season {
  const rs: SeasonRow[] = rows.map(([id, g, stats]) => ({ id, team: 'AAA', g, stats }))
  return {
    season: seasonId, label: String(seasonId), games, complete: true,
    stats: ['pts', 'stl'], rows: rs, byId: new Map(rs.map((r) => [r.id, r])),
  }
}

describe('ranking', () => {
  it('ties share a rank: 1 + count of strictly higher', () => {
    const r = assignRanks([{ value: 10 }, { value: 8 }, { value: 10 }, { value: 7 }])
    expect(r.map((x) => [x.value, x.rank])).toEqual([[10, 1], [10, 1], [8, 3], [7, 4]])
  })

  it('NBA per-game requires 70% of the season games', () => {
    expect(seasonMinGames({ games: 82 })).toBe(58)
    const s = season(2024, 82, [
      ['a', 58, { pts: 580 }],  // 10.0, qualifies
      ['b', 57, { pts: 1140 }], // 20.0, does not
      ['c', 82, { pts: 820 }],  // 10.0 ties a
    ])
    const r = buildRanking('nba', 'pts', 'pergame', 'sum', [s])
    expect(r.entries.map((e) => [e.id, e.rank])).toEqual([['a', 1], ['c', 1]])
    expect(r.explain('b')).toEqual({ kind: 'unqualified', g: 57, need: 58, value: 20 })
    expect(r.explain('zzz')).toEqual({ kind: 'nodata' })
  })

  it('multi-season per-game uses ~41 games a season, capped at 300', () => {
    expect(rangeMinGames([{ games: 82 }, { games: 82 }])).toBe(82)
    expect(rangeMinGames(Array.from({ length: 10 }, () => ({ games: 82 })))).toBe(300)
  })

  it('sum / best / totals modes', () => {
    const s1 = season(2001, 82, [['a', 82, { pts: 2000 }], ['b', 82, { pts: 1000 }]])
    const s2 = season(2002, 82, [['a', 10, { pts: 100 }], ['b', 82, { pts: 2400 }]])
    const total = buildRanking('nba', 'pts', 'total', 'sum', [s1, s2])
    expect(total.entries.map((e) => [e.id, e.value])).toEqual([['b', 3400], ['a', 2100]])
    const best = buildRanking('nba', 'pts', 'pergame', 'best', [s1, s2])
    expect(best.entries.map((e) => [e.id, e.value, e.season])).toEqual([['b', 29.3, 2002], ['a', 24.4, 2001]])
    const avg = buildRanking('nba', 'pts', 'pergame', 'sum', [s1, s2])
    expect(avg.entries.map((e) => [e.id, e.value])).toEqual([['a', 22.8], ['b', 20.7]]) // a has 92 games >= 82
  })

  it('skips seasons that did not record the stat', () => {
    const old = { ...season(1970, 82, [['a', 82, { pts: 2000, stl: null }]]), stats: ['pts'] }
    const s = season(1975, 82, [['a', 82, { pts: 2000, stl: 100 }]])
    const r = buildRanking('nba', 'stl', 'total', 'sum', [old, s])
    expect(r.seasons).toEqual([1975])
    expect(r.entries[0].value).toBe(100)
  })
})

describe('search', () => {
  const players: PlayerInfo[] = [
    { id: 'j1', n: 'Nikola Jokić', f: 2016, t: 2027, p: 'C', tm: ['DEN'], gp: 800 },
    { id: 's1', n: "Shaquille O'Neal", f: 1993, t: 2011, p: 'C', tm: ['LAL'], gp: 1207 },
    { id: 'g1', n: 'Shai Gilgeous-Alexander', f: 2019, t: 2027, p: 'PG', tm: ['OKC'], gp: 500 },
    { id: 'e1', n: 'Patrick Ewing', f: 1986, t: 2002, p: 'C', tm: ['NYK'], gp: 1183 },
    { id: 'e2', n: 'Patrick Ewing', f: 2011, t: 2011, p: 'C', tm: ['NOH'], gp: 4 },
  ]
  const idx = buildIndex(players)
  it('ignores accents and punctuation', () => {
    expect(normalize('Nikola Jokić')).toBe('nikola jokic')
    expect(search(idx, 'jokic')[0].id).toBe('j1')
    expect(search(idx, 'shaquille oneal')[0].id).toBe('s1')
    expect(search(idx, 'gilgeous alexander')[0].id).toBe('g1')
    expect(search(idx, 'gilgeousalex')[0].id).toBe('g1')
  })
  it('returns both players who share a name, more prominent first', () => {
    expect(search(idx, 'patrick ewing').map((p) => p.id)).toEqual(['e1', 'e2'])
  })
})

describe('deep cut', () => {
  const players = [{ name: 'A', color: '#f00' }, { name: 'B', color: '#00f' }]
  const entries = [
    { id: 'x', value: 30, rank: 1, team: '', g: 1 },
    { id: 'y', value: 20, rank: 2, team: '', g: 1 },
    { id: 'z', value: 10, rank: 3, team: '', g: 1 },
  ]
  it('scores rank, gives strikes, rotates turns and blocks repeats', () => {
    let s = initDeepCut(players, { entries }, 2)
    expect(s.list.map((e) => e.id)).toEqual(['x', 'y'])
    let r = guessDeepCut(s, 'y', { kind: 'ranked', entry: entries[1] })
    s = r.state
    expect(s.scores).toEqual([2, 0])
    expect(s.turn).toBe(1)
    r = guessDeepCut(s, 'z', { kind: 'ranked', entry: entries[2] }) // outside the top 2
    s = r.state
    expect(r.guess?.result).toBe('outside')
    expect(s.strikes).toEqual([0, 1])
    expect(guessDeepCut(s, 'y', { kind: 'ranked', entry: entries[1] }).error).toBe('already-named')
    s = guessDeepCut(s, 'x', { kind: 'ranked', entry: entries[0] }).state
    expect(s.over).toBe(true) // list exhausted
  })
  it('ends when everyone is out of strikes', () => {
    let s = initDeepCut(players, { entries }, 3)
    s = forfeitDeepCut(s)
    expect(s.turn).toBe(1)
    for (const id of ['n1', 'n2', 'n3']) s = guessDeepCut(s, id, { kind: 'nodata' }).state
    expect(s.over).toBe(true)
  })
})

describe('rank roulette', () => {
  const players = [{ name: 'A', color: '' }, { name: 'B', color: '' }, { name: 'C', color: '' }]
  it('rotates the starting player', () => {
    expect(roundOrder(3, 0)).toEqual([0, 1, 2])
    expect(roundOrder(3, 1)).toEqual([1, 2, 0])
  })
  it('scores distance, caps at max, charges max for unqualified, blocks duplicate names', () => {
    let s = initRoulette(players, 3, 10)
    s = startRound(s, { season: 2020, stat: 'pts', target: 4, max: 10 })
    const e = (rank: number) => ({ kind: 'ranked' as const, entry: { id: '', value: 1, rank, team: '', g: 1 } })
    s = submitGuess(s, 'p1', e(6)).state
    expect(submitGuess(s, 'p1', e(6)).error).toBe('taken')
    s = submitGuess(s, 'p2', e(90)).state
    s = submitGuess(s, 'p3', { kind: 'unqualified', g: 3, need: 50, value: 9 }).state
    expect(s.phase).toBe('reveal')
    s = finishRound(s)
    expect(s.totals).toEqual([2, 10, 10])
    expect(s.usedKeys).toEqual(['2020:pts'])
    expect(s.phase).toBe('pick')
  })
  it('targets a rank someone actually holds', () => {
    const entries = [1, 1, 3, 4, 5, 6].map((rank, i) => ({ id: String(i), value: 10 - rank, rank, team: '', g: 1 }))
    const rng = makeRng(1)
    for (let i = 0; i < 50; i++) expect([1, 3, 4, 5, 6]).toContain(pickTarget(rng, { entries }, 10))
  })
})

describe('blind bid five', () => {
  const slots = ['PG', 'SG', 'SF', 'PF', 'C']
  const cards = slots.flatMap((slot) =>
    Array.from({ length: 40 }, (_, i) => ({
      id: `${slot}${i}`, name: `${slot} ${i}`, slot, rating: 70 + (i % 30), years: [2000, 2010] as [number, number],
      clues: ['c1', 'c2', 'c3'], best: 'line',
    })),
  )
  const pool: BidPoolFile = { slots, pools: { alltime: cards, current: cards } }
  const managers = [{ name: 'A', color: '' }, { name: 'B', color: '' }]
  const cfg = { league: 'nba' as const, pool: 'alltime' as const, hint: 'clues' as const, budget: 10, managers }

  function runToEnd(s: BidState, choose: (s: BidState) => Parameters<typeof act>[1]) {
    for (let guard = 0; guard < 2000 && s.phase !== 'over'; guard++) {
      if (s.phase === 'auction') s = act(s, choose(s)).state
      else s = continueDraft(s)
    }
    return s
  }

  it('passing with no bids costs a pass; dropping out of a war is free; all-pass discards the card', () => {
    let s = initBidFive(cfg, pool, { seed: 7 })
    const first = s.auction!.turn!
    s = act(s, { type: 'pass' }).state
    expect(s.managers[first].passes).toBe(PASSES - 1)
    s = act(s, { type: 'pass' }).state
    expect(s.phase).toBe('discarded')
    s = continueDraft(s)
    const opener = s.auction!.turn!
    s = act(s, { type: 'bid', amount: 3 }).state
    const other = s.auction!.turn!
    const before = s.managers[other].passes
    expect(allowed(s).pass).toBe(false)
    s = act(s, { type: 'drop' }).state
    expect(s.managers[other].passes).toBe(before)
    expect(s.phase).toBe('sold')
    expect(s.managers[opener].budget).toBe(7)
  })

  it('a manager can spend the whole budget; at $0 they get free players unless someone pays $1', () => {
    let s = initBidFive(cfg, pool, { seed: 3 })
    const big = s.auction!.turn!
    s = act(s, { type: 'bid', amount: 10 }).state // whole budget
    expect(s.phase).toBe('sold')
    expect(s.managers[big].budget).toBe(0)
    // from now on the broke manager holds a $0 claim on every card they need; the other always drops
    s = runToEnd(continueDraft(s), (st) => {
      expect(st.auction!.actors).not.toContain(big)
      return allowed(st).drop ? { type: 'drop' } : { type: 'bid', amount: 1 }
    })
    expect(s.managers[big].budget).toBe(0)
    expect(s.phase).toBe('over')
    for (const m of s.managers) expect(Object.values(m.roster).every(Boolean)).toBe(true)
  })

  it('never runs out of cards even when everyone burns every pass', () => {
    const s = runToEnd(initBidFive(cfg, pool, { seed: 11 }), (st) =>
      allowed(st).pass ? { type: 'pass' } : allowed(st).drop ? { type: 'drop' } : { type: 'bid', amount: allowed(st).minBid },
    )
    expect(s.phase).toBe('over')
    expect(s.managers.every((m) => m.passes === 0)).toBe(true)
  })

  it('excludes the previous draft and rotates clues', () => {
    const exclude = cards.filter((c) => Number(c.id.replace(/\D/g, '')) < 30).map((c) => c.id)
    const s = initBidFive(cfg, pool, { seed: 5, exclude, clueHistory: { [cards[0].id]: 0 } })
    expect(exclude).not.toContain(s.auction!.cardId)
    const s2 = initBidFive(cfg, pool, { seed: 5, clueHistory: { PG0: 0, SG0: 0, SF0: 0, PF0: 0, C0: 0 } })
    const id = s2.auction!.cardId
    const prev = ({ PG0: 0, SG0: 0, SF0: 0, PF0: 0, C0: 0 } as Record<string, number>)[id]
    expect(s2.auction!.clueIdx).toBe(prev === undefined ? 0 : 1)
  })
})

describe('display names', async () => {
  const { lastName } = await import('../components/PlayerBits')
  it('skips generational suffixes', () => {
    expect(lastName('Ronald Holland II')).toBe('Holland')
    expect(lastName('Jaren Jackson Jr.')).toBe('Jackson')
    expect(lastName('Larry Nance Jr')).toBe('Nance')
    expect(lastName('Nikola Jokić')).toBe('Jokić')
  })
})
