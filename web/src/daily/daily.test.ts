/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { decodeSeason } from '../data/decode'
import { buildRanking } from '../data/rankings'
import type { League, Meta, Season, SeasonFile } from '../data/types'
import { forfeitDeepCut, guessDeepCut, initDeepCut } from '../engine/deepcut'
import { makeRng } from '../engine/rng'
import { finishRound, initRoulette, startRound, submitGuess } from '../engine/roulette'
import { frozenRanking } from './frozen'
import { dailyStatOk, generatePuzzle } from './generate'
import { scoreDeepCut, scoreRoulette, standingFor } from './score'
import { addDays, puzzleNumber } from './types'

const DATA = fileURLToPath(new URL('../../public/data', import.meta.url))
const meta = JSON.parse(readFileSync(join(DATA, 'meta.json'), 'utf8')) as Meta
const cache = new Map<string, Season>()
const season = async (league: League, s: number) => {
  const k = `${league}/${s}`
  if (!cache.has(k)) cache.set(k, decodeSeason(JSON.parse(readFileSync(join(DATA, league, 'seasons', `${s}.json`), 'utf8')) as SeasonFile))
  return cache.get(k)!
}
const src = { meta, season }
const you = [{ name: 'You', color: '#000' }]

describe('daily puzzles', () => {
  it('numbers days from the epoch', () => {
    expect(puzzleNumber('2026-12-23')).toBe(1)
    expect(puzzleNumber(addDays('2026-12-23', 40))).toBe(41)
  })

  it('is the same puzzle for the same date, different for another', async () => {
    const a = await generatePuzzle('2027-02-01', src)
    const b = await generatePuzzle('2027-02-01', src)
    const c = await generatePuzzle('2027-02-02', src)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c))
    expect(a.deepcut.league).not.toBe(a.roulette.league)
  })

  it('only uses completed seasons and fills every list', async () => {
    for (let d = 0; d < 6; d++) {
      const p = await generatePuzzle(addDays('2027-03-01', d), src)
      const done = (l: League, s: number) => meta.leagues[l].seasons.find((m) => m.season === s)?.complete
      expect(done(p.deepcut.league, p.deepcut.to)).toBe(true)
      expect(p.deepcut.entries.length).toBeGreaterThanOrEqual(50)
      expect(p.roulette.rounds).toHaveLength(5)
      for (const r of p.roulette.rounds) {
        expect(done(p.roulette.league, r.season)).toBe(true)
        expect(r.entries.some((e) => e.rank === r.target)).toBe(true)
      }
    }
  })

  it('the engines and the server scorer agree on random play', async () => {
    for (let d = 0; d < 4; d++) {
      const p = await generatePuzzle(addDays('2027-04-01', d), src)
      const rng = makeRng(d + 1)

      // Deep Cut: mix list players, nearby misses and random names
      const dc = p.deepcut
      const span = await Promise.all(meta.leagues[dc.league].seasons.filter((s) => s.season >= dc.from && s.season <= dc.to).map((s) => season(dc.league, s.season)))
      const live = buildRanking(dc.league, dc.stat, dc.basis, dc.mode, span)
      const ranking = frozenRanking(live, dc.entries, dc.depth)
      const pool = [...dc.entries.map((e) => e.id), ...live.entries.slice(40, 120).map((e) => e.id), ...span[0].rows.slice(0, 50).map((r) => r.id)]
      for (let game = 0; game < 25; game++) {
        let s = initDeepCut(you, ranking, dc.depth)
        const picks: string[] = []
        while (!s.over && picks.length < 80) {
          if (rng.next() < 0.03) {
            picks.push('')
            s = forfeitDeepCut(s)
            break
          }
          const id = rng.pick(pool)
          picks.push(id)
          s = guessDeepCut(s, id, ranking.explain(id)).state
        }
        expect(scoreDeepCut(dc, picks)).toBe(s.scores[0])
      }

      // Roulette: each round a guess near the target, far away, or off the list
      const rl = p.roulette
      for (let game = 0; game < 25; game++) {
        let s = initRoulette(you, rl.rounds.length, rl.pool)
        const picks: string[] = []
        for (const r of rl.rounds) {
          const sn = await season(rl.league, r.season)
          const rk = frozenRanking(buildRanking(rl.league, r.stat, rl.basis, 'random', [sn]), r.entries, r.target + r.max)
          s = startRound(s, { season: r.season, stat: r.stat, target: r.target, max: r.max })
          const id = rng.next() < 0.6 ? rng.pick(r.entries).id : rng.pick(sn.rows).id
          picks.push(id)
          s = finishRound(submitGuess(s, id, rk.explain(id)).state)
        }
        expect(scoreRoulette(rl, picks)).toBe(s.totals[0])
      }
    }
  })

  it('only asks about the curated stats', async () => {
    const last = (l: League) => meta.leagues[l].seasons.filter((s) => s.complete).at(-1)!.season
    for (let i = 1; i < 120; i++) {
      const p = await generatePuzzle(addDays('2026-12-23', i), src)
      const dc = p.deepcut
      expect(dailyStatOk(dc.league, dc.stat, dc.from, dc.to, last(dc.league), 'deepcut'), `${p.date} ${dc.stat} ${dc.from}-${dc.to}`).toBe(true)
      for (const r of p.roulette.rounds) expect(dailyStatOk(p.roulette.league, r.stat, r.season, r.season, last(p.roulette.league), 'roulette'), `${p.date} ${r.stat} ${r.season}`).toBe(true)
    }
  }, 60_000)

  it('an unfinished roulette has no score', async () => {
    const p = await generatePuzzle('2027-05-01', src)
    expect(scoreRoulette(p.roulette, ['x', 'y'])).toBeNull()
  })
})

describe('standing', () => {
  it('ties share a place; top % is place over field, rounded up', () => {
    const counts: [number, number][] = [[10, 5], [40, 3], [55, 1], [90, 1]]
    const s = standingFor('deepcut', 40, counts)
    expect([s.n, s.better, s.place, s.top]).toEqual([10, 2, 3, 30])
    expect(standingFor('deepcut', 90, counts).top).toBe(10)
    // roulette: fewer is better
    const r = standingFor('roulette', 10, counts)
    expect([r.better, r.place, r.top]).toEqual([0, 1, 10])
  })
})
