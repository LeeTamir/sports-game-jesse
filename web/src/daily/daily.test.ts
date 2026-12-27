/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { decodeSeason } from '../data/decode'
import { buildRanking } from '../data/rankings'
import type { League, Meta, Season, SeasonFile } from '../data/types'
import { forfeitDeepCut, guessDeepCut, initDeepCut } from '../engine/deepcut'
import { makeRng, type Rng } from '../engine/rng'
import { finishRound, initRoulette, startRound, submitGuess } from '../engine/roulette'
import { frozenRanking } from './frozen'
import { boardId, LEAGUES, parseBoard, partFor, POOL_SETS, type BoardRef } from './board'
import { dailyStatOk, generatePoolPuzzle, generatePuzzle, profileStatOk } from './generate'
import { scoreDeepCut, scoreRoulette, standingFor } from './score'
import { addDays, legacyLeague, normalizeDaily, puzzleNumber, type DailyDeepCut, type DailyPuzzleV1, type DailyRoulette } from './types'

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

const lastDone = (l: League) => meta.leagues[l].seasons.filter((s) => s.complete).at(-1)!.season
const done = (l: League, s: number) => meta.leagues[l].seasons.find((m) => m.season === s)?.complete

/** Plays 25 random Deep Cut games through the engine and checks the server scorer agrees. */
async function agreeDeepCut(dc: DailyDeepCut, rng: Rng) {
  const span = await Promise.all(meta.leagues[dc.league].seasons.filter((s) => s.season >= dc.from && s.season <= dc.to).map((s) => season(dc.league, s.season)))
  const live = buildRanking(dc.league, dc.stat, dc.basis, dc.mode, span)
  const ranking = frozenRanking(live, dc.entries, dc.depth)
  // list players, nearby misses and random names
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
}

/** The same for Roulette: each round a guess near the target, far away, or off the list. */
async function agreeRoulette(rl: DailyRoulette, rng: Rng) {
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

function wellFormed(dc: DailyDeepCut, rl: DailyRoulette) {
  expect(done(dc.league, dc.to)).toBe(true)
  expect(dc.entries.length).toBeGreaterThanOrEqual(50)
  expect(dc.entries.length).toBeLessThanOrEqual(65)
  expect(rl.rounds).toHaveLength(5)
  for (const r of rl.rounds) {
    expect(done(rl.league, r.season)).toBe(true)
    expect(r.entries.some((e) => e.rank === r.target)).toBe(true)
  }
}

describe('daily puzzles', () => {
  it('numbers days from the epoch', () => {
    expect(puzzleNumber('2026-12-23')).toBe(1)
    expect(puzzleNumber(addDays('2026-12-23', 40))).toBe(41)
  })

  it('is the same puzzle for the same date, different for another, one pair per sport', async () => {
    const a = await generatePuzzle('2027-02-01', src)
    const b = await generatePuzzle('2027-02-01', src)
    const c = await generatePuzzle('2027-02-02', src)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c))
    for (const l of LEAGUES) {
      expect(a[l].deepcut.league).toBe(l)
      expect(a[l].roulette.league).toBe(l)
    }
  })

  it('only uses completed seasons and fills every list', async () => {
    for (let d = 0; d < 6; d++) {
      const p = await generatePuzzle(addDays('2027-03-01', d), src)
      for (const l of LEAGUES) wellFormed(p[l].deepcut, p[l].roulette)
    }
  })

  it('the engines and the server scorer agree on random play', async () => {
    for (let d = 0; d < 3; d++) {
      const p = await generatePuzzle(addDays('2027-04-01', d), src)
      const rng = makeRng(d + 1)
      for (const l of LEAGUES) {
        await agreeDeepCut(p[l].deepcut, rng)
        await agreeRoulette(p[l].roulette, rng)
      }
    }
  })

  it('only asks about the curated stats', async () => {
    for (let i = 1; i < 90; i++) {
      const p = await generatePuzzle(addDays('2026-12-23', i), src)
      for (const l of LEAGUES) {
        const dc = p[l].deepcut
        expect(dailyStatOk(l, dc.stat, dc.from, dc.to, lastDone(l), 'deepcut'), `${p.date} ${dc.stat} ${dc.from}-${dc.to}`).toBe(true)
        if (l === 'nfl') expect(dc.from, `${p.date} NFL Deep Cut from ${dc.from}`).toBeGreaterThanOrEqual(2010)
        for (const r of p[l].roulette.rounds) expect(dailyStatOk(l, r.stat, r.season, r.season, lastDone(l), 'roulette'), `${p.date} ${r.stat} ${r.season}`).toBe(true)
      }
    }
  }, 60_000)

  it('an unfinished roulette has no score', async () => {
    const p = await generatePuzzle('2027-05-01', src)
    expect(scoreRoulette(p.nba.roulette, ['x', 'y'])).toBeNull()
  })

  it('reads a first-generation (v1) file: its two games, under the sport that day used', async () => {
    const p = await generatePuzzle('2026-12-23', src)
    const v1: DailyPuzzleV1 = { v: 1, date: '2026-12-23', number: 1, deepcut: p.nba.deepcut, roulette: p.nfl.roulette }
    expect(legacyLeague('deepcut', '2026-12-23')).toBe('nba')
    expect(legacyLeague('deepcut', '2026-12-24')).toBe('nfl')
    const day = normalizeDaily(v1)
    expect(day.games.nba.deepcut).toBe(p.nba.deepcut)
    expect(day.games.nfl.roulette).toBe(p.nfl.roulette)
    expect(day.games.nba.roulette).toBeUndefined()
  })
})

describe('practice pools', () => {
  it('are deterministic, well formed, scored like the dailies, and each set keeps to its stats', async () => {
    const rng = makeRng(7)
    for (const set of POOL_SETS) {
      const profile = set === 'filmroom' ? 'filmroom' : 'standard'
      for (const league of LEAGUES)
        for (const n of [1, 2, 3]) {
          const dc = await generatePoolPuzzle(set, league, 'deepcut', n, src)
          const rl = await generatePoolPuzzle(set, league, 'roulette', n, src)
          if (dc.game !== 'deepcut' || rl.game !== 'roulette') throw new Error('wrong game')
          expect(JSON.stringify(await generatePoolPuzzle(set, league, 'deepcut', n, src))).toBe(JSON.stringify(dc))
          wellFormed(dc.deepcut, rl.roulette)
          const d = dc.deepcut
          expect(profileStatOk(profile, league, d.stat, d.from, d.to, lastDone(league), 'deepcut'), `${set} ${league} ${d.stat} ${d.from}`).toBe(true)
          for (const r of rl.roulette.rounds) expect(profileStatOk(profile, league, r.stat, r.season, r.season, lastDone(league), 'roulette')).toBe(true)
          if (n === 1) {
            await agreeDeepCut(d, rng)
            await agreeRoulette(rl.roulette, rng)
          }
        }
    }
  }, 60_000)

  it('Film Room never overlaps the standard stats', () => {
    const last = lastDone('nfl')
    expect(profileStatOk('filmroom', 'nfl', 'rush_yds', 2020, 2020, last, 'deepcut')).toBe(false)
    expect(profileStatOk('filmroom', 'nfl', 'solo', 2020, 2020, last, 'deepcut')).toBe(true)
    expect(profileStatOk('filmroom', 'nfl', 'pass_yds', 2020, 2020, last, 'deepcut')).toBe(true)
    expect(profileStatOk('filmroom', 'nba', 'pts', 1975, 1975, lastDone('nba'), 'roulette')).toBe(true)
    expect(profileStatOk('filmroom', 'nba', 'pts', 2020, 2020, lastDone('nba'), 'roulette')).toBe(false)
  })
})

describe('boards', () => {
  it('round-trip their ids and reject anything else', () => {
    const refs: BoardRef[] = [
      { kind: 'daily', date: '2026-12-23', league: 'nba', game: 'deepcut' },
      { kind: 'pool', set: 'filmroom', league: 'nfl', game: 'roulette', n: 17 },
    ]
    for (const r of refs) expect(parseBoard(boardId(r))).toEqual(r)
    for (const bad of ['daily/2026-12-23/mlb/deepcut', 'practice/nba/deepcut/0', 'practice/nba/deepcut/1/..', '../x', 7, null]) expect(parseBoard(bad)).toBeNull()
  })

  it('find their game in the puzzle file', async () => {
    const p = await generatePuzzle('2027-02-01', src)
    expect(partFor({ kind: 'daily', date: p.date, league: 'nfl', game: 'roulette' }, p)).toBe(p.nfl.roulette)
    const q = await generatePoolPuzzle('practice', 'nba', 'deepcut', 4, src)
    expect(partFor({ kind: 'pool', set: 'practice', league: 'nba', game: 'deepcut', n: 4 }, q)).toBeDefined()
    expect(partFor({ kind: 'pool', set: 'practice', league: 'nfl', game: 'deepcut', n: 4 }, q)).toBeUndefined()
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
