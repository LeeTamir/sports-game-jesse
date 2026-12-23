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

export interface DailyPuzzle {
  v: 1
  date: string
  number: number
  deepcut: DailyDeepCut
  roulette: DailyRoulette
}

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
