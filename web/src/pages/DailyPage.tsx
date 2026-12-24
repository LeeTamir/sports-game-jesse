import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { boardId, dailyOpen, type BoardRef } from '../daily/board'
import { DAILY_EPOCH, localDate } from '../daily/types'
import { loadDaily } from '../data/loader'
import { isLeague, LoadGate, Missing, slugToGame, useAsync } from '../components/DailyBits'
import { RankedDeepCut } from './RankedDeepCut'
import { RankedRoulette } from './RankedRoulette'

/** /daily/:league/:game for today's puzzle, /daily/:league/:game/:date for a past one (the archive). */
export default function DailyPage() {
  const params = useParams()
  // fixed for the visit, so a game that crosses midnight stays on its puzzle
  const [today] = useState(localDate)
  const league = params.league
  const game = slugToGame(params.game)
  const date = params.date ?? today
  const ok = isLeague(league) && game && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= DAILY_EPOCH && date <= today
  const day = useAsync(() => (ok ? loadDaily(date) : Promise.reject(new Error('not found'))), [date, ok])
  if (!ok) return <Missing title="No such puzzle" text="That daily doesn’t exist. Try today’s from the home screen." />
  const board: BoardRef = { kind: 'daily', date, league, game }
  const back = params.date ? '/daily/archive' : '/'
  const missing = { title: date === today ? 'Today’s puzzle isn’t out yet' : 'No puzzle that day', text: date === today ? 'Check back in a little while.' : 'Pick another day from the archive.' }
  return (
    <LoadGate state={day} missing={missing}>
      {(d) => {
        const part = d.games[league][game]
        if (!part) return <Missing {...missing} />
        const live = dailyOpen(date)
        return 'rounds' in part ? <RankedRoulette key={boardId(board)} board={board} rl={part} live={live} back={back} /> : <RankedDeepCut key={boardId(board)} board={board} dc={part} live={live} back={back} />
      }}
    </LoadGate>
  )
}
