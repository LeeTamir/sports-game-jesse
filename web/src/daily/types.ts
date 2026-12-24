import type { Entry, RangeMode } from '../data/rankings'
import type { Basis } from '../data/stats'
import type { League } from '../data/types'

/**
 * One shared puzzle per calendar day, the same for everyone. The generator writes each day's file a
 * week ahead and never rewrites it, so the answer key is frozen: a stat correction or a new game in
 * the data can't change a puzzle people are already playing. Daily puzzles only use completed seasons.
 *
 * This module and score.ts are also bundled into the scores API (worker/), so keep them free of DOM
 * and browser-only code.
 */

/** Puzzle #1. */
export const DAILY_EPOCH = '2026-12-23'

export type DailyGame = 'deepcut' | 'roulette'

export interface DailyDeepCut {
  league: League
  stat: string
  basis: Basis
  mode: RangeMode
  /** the season span, first and last (both completed seasons) */
  from: number
  to: number
  depth: number
  /** the answer key: every entry ranked within the depth */
  entries: Entry[]
}

export interface DailyRouletteRound {
  season: number
  stat: string
  target: number
  /** the worst possible cost for the round */
  max: number
  /** the answer key: every entry ranked within target + max (any rank past that costs the max anyway) */
  entries: Entry[]
}

export interface DailyRoulette {
  league: League
  basis: Basis
  pool: number
  /** the span the season reel spins over */
  from: number
  to: number
  rounds: DailyRouletteRound[]
}

/** Each sport's two puzzles for a day. */
export interface LeagueDaily {
  deepcut: DailyDeepCut
  roulette: DailyRoulette
}

/** A day's file: a Deep Cut and a Roulette for each sport. */
export interface DailyPuzzle {
  v: 2
  date: string
  number: number
  nba: LeagueDaily
  nfl: LeagueDaily
}

/** The first files (puzzle #1 to #10) held one Deep Cut and one Roulette, the sports alternating by day. */
export interface DailyPuzzleV1 {
  v: 1
  date: string
  number: number
  deepcut: DailyDeepCut
  roulette: DailyRoulette
}

/** A loaded day. A game an older file doesn't have is simply missing. */
export interface DailyDay {
  date: string
  number: number
  games: Record<League, Partial<LeagueDaily>>
}

/** The sport a v1 file used for a game: odd puzzles were NBA Deep Cut + NFL Roulette, even ones the reverse. */
export function legacyLeague(game: DailyGame, date: string): League {
  const nbaDeepCut = puzzleNumber(date) % 2 === 1
  return (game === 'deepcut') === nbaDeepCut ? 'nba' : 'nfl'
}

export function normalizeDaily(raw: DailyPuzzle | DailyPuzzleV1): DailyDay {
  if (raw.v === 2) return { date: raw.date, number: raw.number, games: { nba: raw.nba, nfl: raw.nfl } }
  const games: DailyDay['games'] = { nba: {}, nfl: {} }
  games[legacyLeague('deepcut', raw.date)].deepcut = raw.deepcut
  games[legacyLeague('roulette', raw.date)].roulette = raw.roulette
  return { date: raw.date, number: raw.number, games }
}

/** One puzzle from the practice pools (Practice and Film Room): a single game with its own leaderboard. */
export type PoolPuzzle = { v: 1; set: string; league: League; n: number } & ({ game: 'deepcut'; deepcut: DailyDeepCut } | { game: 'roulette'; roulette: DailyRoulette })

const DAY = 86_400_000
const utcMidnight = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** Days from a to b, both YYYY-MM-DD. */
export const daysBetween = (a: string, b: string) => Math.round((utcMidnight(b) - utcMidnight(a)) / DAY)

export const puzzleNumber = (date: string) => daysBetween(DAILY_EPOCH, date) + 1

export function addDays(date: string, n: number): string {
  return new Date(utcMidnight(date) + n * DAY).toISOString().slice(0, 10)
}

/** The calendar date where the player is. Each person's puzzle changes at their own midnight. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const utcDate = (d = new Date()) => d.toISOString().slice(0, 10)

/** Which way is better: Deep Cut scores points (more is better), Roulette counts ranks off (fewer is better). */
export const HIGHER_IS_BETTER: Record<DailyGame, boolean> = { deepcut: true, roulette: false }
