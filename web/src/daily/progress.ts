import { store } from '../lib/storage'
import type { ScoreCounts } from './score'
import { addDays, type DailyGame } from './types'

/**
 * What this device has done on each day's puzzle. Picks are saved as they're made, so a reload
 * resumes the run instead of offering a second try.
 */
export interface DailyRecord {
  picks: (string | null)[]
  done: boolean
  score?: number
  /** the server accepted the score */
  submitted?: boolean
  /** the day's spread of scores, last fetched */
  counts?: ScoreCounts
  /** the score as the server computed it (normally the same as score) */
  serverScore?: number
}

const key = (game: DailyGame, date: string) => `daily.${game}.${date}`

export const getRecord = (game: DailyGame, date: string): DailyRecord => store.get<DailyRecord>(key(game, date), { picks: [], done: false })
export const saveRecord = (game: DailyGame, date: string, r: DailyRecord) => store.set(key(game, date), r)

/** Days in a row finished, ending today (or yesterday, if today isn't played yet). */
export function streak(game: DailyGame, today: string): number {
  let d = getRecord(game, today).done ? today : addDays(today, -1)
  let n = 0
  while (getRecord(game, d).done && n < 3650) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** Days in a row with at least one daily finished, ending today (or yesterday). */
export function streakAny(today: string): number {
  const any = (d: string) => getRecord('deepcut', d).done || getRecord('roulette', d).done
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
