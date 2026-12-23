import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCounts, leaderboardEnabled, submitScore } from './api'
import { deviceId, type DailyRecord } from './progress'
import { standingFor, type Standing } from './score'
import type { DailyGame } from './types'

export type StandingState =
  | { status: 'off' }
  | { status: 'loading'; standing?: Standing }
  | { status: 'ready'; standing: Standing; refreshing: boolean }
  | { status: 'error'; message: string; standing?: Standing }

/**
 * Posts a finished daily once (retrying on later visits if it failed), then keeps the day's spread
 * of scores fresh. The record passed in is the saved one; updates go back through onRecord.
 */
export function useStanding(game: DailyGame, date: string, record: DailyRecord, onRecord: (r: DailyRecord) => void): StandingState & { refresh: () => void } {
  const [state, setState] = useState<StandingState>(() => (leaderboardEnabled ? { status: 'loading' } : { status: 'off' }))
  const rec = useRef(record)
  rec.current = record
  const score = record.serverScore ?? record.score ?? 0
  const cached = record.counts ? standingFor(game, score, record.counts) : undefined

  const run = useCallback(async () => {
    const r = rec.current
    if (!leaderboardEnabled || !r.done) return
    const prior = r.counts ? standingFor(game, r.serverScore ?? r.score ?? 0, r.counts) : undefined
    setState(prior ? { status: 'ready', standing: prior, refreshing: true } : { status: 'loading' })
    try {
      if (!r.submitted) {
        const res = await submitScore(game, date, deviceId(), r.picks)
        const next = { ...rec.current, submitted: true, serverScore: res.score, counts: res.counts }
        onRecord(next)
        setState({ status: 'ready', standing: standingFor(game, res.score, res.counts), refreshing: false })
      } else {
        const res = await fetchCounts(game, date)
        const s = r.serverScore ?? r.score ?? 0
        onRecord({ ...rec.current, counts: res.counts })
        setState({ status: 'ready', standing: standingFor(game, s, res.counts), refreshing: false })
      }
    } catch (e) {
      const message = e instanceof Error && e.message !== 'Failed to fetch' && e.name !== 'TimeoutError' ? e.message : 'Couldn’t reach the leaderboard.'
      setState({ status: 'error', message, standing: prior })
    }
  }, [game, date, onRecord])

  const started = useRef(false)
  useEffect(() => {
    if (record.done && !started.current) {
      started.current = true
      run()
    }
  }, [record.done, run])

  if (state.status === 'loading' && cached) return { status: 'ready', standing: cached, refreshing: true, refresh: run }
  return { ...state, refresh: run }
}
