import type { League } from '../data/types'
import { daysBetween, normalizeDaily, utcDate, type DailyDeepCut, type DailyGame, type DailyPuzzle, type DailyPuzzleV1, type DailyRoulette, type PoolPuzzle } from './types'

/**
 * Every ranked puzzle has a board: its own leaderboard, named by an id the site and the scores API
 * (worker/) both understand. This module is bundled into the worker, so no DOM.
 *
 *   daily/2026-12-23/nba/deepcut   a day's puzzle for one sport
 *   practice/nfl/roulette/17       a practice puzzle (Practice, or the hard set, Film Room)
 */

export const POOL_SETS = ['practice', 'filmroom'] as const
export type PoolSet = (typeof POOL_SETS)[number]
/** How many puzzles each pool has, per sport and game. */
export const POOL_SIZE: Record<PoolSet, number> = { practice: 100, filmroom: 50 }

export const LEAGUES: League[] = ['nba', 'nfl']
export const GAMES: DailyGame[] = ['deepcut', 'roulette']

export type BoardRef = { kind: 'daily'; date: string; league: League; game: DailyGame } | { kind: 'pool'; set: PoolSet; league: League; game: DailyGame; n: number }

export type Part = DailyDeepCut | DailyRoulette

export function boardId(b: BoardRef): string {
  return b.kind === 'daily' ? `daily/${b.date}/${b.league}/${b.game}` : `${b.set}/${b.league}/${b.game}/${b.n}`
}

const DAILY_RE = /^daily\/(\d{4}-\d{2}-\d{2})\/(nba|nfl)\/(deepcut|roulette)$/
const POOL_RE = /^(practice|filmroom)\/(nba|nfl)\/(deepcut|roulette)\/([1-9]\d{0,3})$/

export function parseBoard(id: unknown): BoardRef | null {
  if (typeof id !== 'string') return null
  let m = DAILY_RE.exec(id)
  if (m) return { kind: 'daily', date: m[1], league: m[2] as League, game: m[3] as DailyGame }
  m = POOL_RE.exec(id)
  if (m) return { kind: 'pool', set: m[1] as PoolSet, league: m[2] as League, game: m[3] as DailyGame, n: Number(m[4]) }
  return null
}

/** The puzzle file behind a board, relative to the site's data/ folder. */
export function puzzlePath(b: BoardRef): string {
  return b.kind === 'daily' ? `daily/${b.date}.json` : `pool/${b.set}/${b.league}/${b.game}/${b.n}.json`
}

/** The board's game out of its puzzle file (a day's file holds four). */
export function partFor(b: BoardRef, raw: DailyPuzzle | DailyPuzzleV1 | PoolPuzzle): Part | undefined {
  if (b.kind === 'daily') return normalizeDaily(raw as DailyPuzzle | DailyPuzzleV1).games[b.league][b.game]
  const p = raw as PoolPuzzle
  if (p.league !== b.league || p.game !== b.game) return undefined
  return p.game === 'deepcut' ? p.deepcut : p.roulette
}

/**
 * A day's puzzle takes scores from the day before its date (UTC) until two days after: that covers
 * every timezone and late finishers. After that it's in the archive: still playable, but it no
 * longer changes the day's leaderboard.
 */
export function dailyOpen(date: string, today = utcDate()): boolean {
  const off = daysBetween(today, date)
  return off <= 1 && off >= -2
}
