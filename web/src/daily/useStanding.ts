import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCounts, leaderboardEnabled, submitScore } from './api'
import type { BoardRef } from './board'
import { deviceId, type DailyRecord } from './progress'
import { standingFor, type ScoreCounts, type Standing } from './score'

export type StandingState =
  | { status: 'off' }
  | { status: 'loading'; standing?: Standing }
  | { status: 'ready'; standing: Standing; refreshing: boolean }
  | { status: 'error'; message: string; standing?: Standing }

/** The board's scores with yours added: for an archive play, which is compared but not posted. */
function withScore(counts: ScoreCounts, score: number): ScoreCounts {
  const out = counts.map(([s, c]): [number, number] => [s, s === score ? c + 1 : c])
  if (!counts.some(([s]) => s === score)) out.push([score, 1])
  return out.sort((a, b) => a[0] - b[0])
}

/**
 * Posts a finished puzzle once (retrying on later visits if it failed), then keeps the board's spread
 * of scores fresh. With live false (a daily past its day) nothing is posted: the score is compared
 * with the day's field as it stands. The record passed in is the saved one; updates go back through
 * onRecord.
 */
export function useStanding(board: BoardRef, record: DailyRecord, onRecord: (r: DailyRecord) => void, live = true): StandingState & { refresh: () => void } {
  const [state, setState] = useState<StandingState>(() => (leaderboardEnabled ? { status: 'loading' } : { status: 'off' }))
  const rec = useRef(record)
  rec.current = record
  const game = board.game
  const stand = useCallback(
    (r: DailyRecord, counts: ScoreCounts) => {
      const score = r.serverScore ?? r.score ?? 0
      return standingFor(game, score, live || r.submitted ? counts : withScore(counts, score))
    },
    [game, live],
  )
  const cached = record.counts ? stand(record, record.counts) : undefined

  const run = useCallback(async () => {
    const r = rec.current
    if (!leaderboardEnabled || !r.done) return
    const prior = r.counts ? stand(r, r.counts) : undefined
    setState(prior ? { status: 'ready', standing: prior, refreshing: true } : { status: 'loading' })
    try {
      if (live && !r.submitted) {
        const res = await submitScore(board, deviceId(), r.picks)
        const next = { ...rec.current, submitted: true, serverScore: res.score, counts: res.counts }
        onRecord(next)
        setState({ status: 'ready', standing: stand(next, res.counts), refreshing: false })
      } else {
        const res = await fetchCounts(board)
        const next = { ...rec.current, counts: res.counts }
        onRecord(next)
        setState({ status: 'ready', standing: stand(next, res.counts), refreshing: false })
      }
    } catch (e) {
      const message = e instanceof Error && e.message !== 'Failed to fetch' && e.name !== 'TimeoutError' ? e.message : 'Couldn’t reach the leaderboard.'
      setState({ status: 'error', message, standing: prior })
    }
    // the board is fixed for a mounted puzzle; its id string is the dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(board), live, onRecord, stand])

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
