import type { ScoreCounts } from './score'
import type { DailyGame } from './types'

/** The scores API (worker/). Set at build time; without it the dailies still play, just without the leaderboard. */
const API = ((import.meta.env.VITE_DAILY_API as string | undefined) ?? '').replace(/\/$/, '')
export const leaderboardEnabled = API !== ''

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(8000) })
  if (!r.ok) {
    const msg = await r.json().then((b: { error?: string }) => b.error, () => null)
    throw new Error(msg ?? `HTTP ${r.status}`)
  }
  return r.json() as Promise<T>
}

export const submitScore = (game: DailyGame, date: string, device: string, picks: (string | null)[]) =>
  call<{ score: number; counts: ScoreCounts }>('/v1/score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ game, date, device, picks }),
  })

export const fetchCounts = (game: DailyGame, date: string) => call<{ counts: ScoreCounts }>(`/v1/dist?game=${game}&date=${date}`)
