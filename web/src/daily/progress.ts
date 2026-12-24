import { store } from '../lib/storage'
import type { ScoreCounts } from './score'
import type { League } from '../data/types'
import { boardId, GAMES, LEAGUES, type BoardRef } from './board'
import { addDays, legacyLeague, type DailyGame } from './types'

/**
 * What this device has done on each ranked puzzle (a daily or a practice one), keyed by its board.
 * Picks are saved as they're made, so a reload resumes the run instead of offering a second try.
 */
export interface DailyRecord {
  picks: (string | null)[]
  done: boolean
  score?: number
  /** the server accepted the score */
  submitted?: boolean
  /** the board's spread of scores, last fetched */
  counts?: ScoreCounts
  /** the score as the server computed it (normally the same as score) */
  serverScore?: number
}

const key = (b: BoardRef) => `rec.${boardId(b)}`
/** where the first build kept a day's record: one Deep Cut and one Roulette a day */
const legacyKey = (b: BoardRef) => (b.kind === 'daily' && legacyLeague(b.game, b.date) === b.league ? `daily.${b.game}.${b.date}` : null)

const EMPTY: DailyRecord = { picks: [], done: false }

export function getRecord(b: BoardRef): DailyRecord {
  const r = store.get<DailyRecord | null>(key(b), null)
  if (r) return r
  const old = legacyKey(b)
  return (old && store.get<DailyRecord | null>(old, null)) || { ...EMPTY, picks: [] }
}
export const saveRecord = (b: BoardRef, r: DailyRecord) => store.set(key(b), r)

export const dailyRef = (date: string, league: League, game: DailyGame): Extract<BoardRef, { kind: 'daily' }> => ({ kind: 'daily', date, league, game })

/** How many of a day's dailies are finished, out of `games` (all four by default). */
export function dailiesDone(date: string, leagues: League[] = LEAGUES): number {
  let n = 0
  for (const l of leagues) for (const g of GAMES) if (getRecord(dailyRef(date, l, g)).done) n++
  return n
}

/** Days in a row with at least one daily finished, ending today (or yesterday, if today isn't played yet). */
export function streakAny(today: string): number {
  const any = (d: string) => dailiesDone(d) > 0
  let d = any(today) ? today : addDays(today, -1)
  let n = 0
  while (any(d) && n < 3650) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** A random id for this browser, so one device posts one score per puzzle. Not tied to anything else. */
export function deviceId(): string {
  let id = store.get<string | null>('device', null)
  if (!id) {
    id = crypto.randomUUID()
    store.set('device', id)
  }
  return id
}

/** Time until the player's next local midnight, e.g. "5h 12m". */
export function untilTomorrow(now = new Date()): string {
  const next = new Date(now)
  next.setHours(24, 0, 0, 0)
  const mins = Math.max(1, Math.round((next.getTime() - now.getTime()) / 60000))
  const h = Math.floor(mins / 60)
  return h ? `${h}h ${mins % 60}m` : `${mins}m`
}
