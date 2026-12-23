import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { loadDaily } from '../data/loader'
import { getRecord, saveRecord, streak, untilTomorrow, type DailyRecord } from '../daily/progress'
import { localDate, type DailyGame, type DailyPuzzle } from '../daily/types'
import { PLAYER_COLORS, type GamePlayer } from '../engine/types'
import { BottomBar, Button, ErrorBox, Spinner, TopBar } from './ui'

export const YOU: GamePlayer[] = [{ name: 'You', color: PLAYER_COLORS[0] }]

export const DAILY_NAME: Record<DailyGame, string> = { deepcut: 'Daily Deep Cut', roulette: 'Daily Roulette' }
export const DAILY_PATH: Record<DailyGame, string> = { deepcut: '/daily/deep-cut', roulette: '/daily/roulette' }

export const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

type Async<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T }

/** Today's date (fixed for the visit, so a game that crosses midnight stays on its puzzle) and its puzzle file. */
export function usePuzzle(): { date: string; puzzle: Async<DailyPuzzle> } {
  const [date] = useState(localDate)
  const [puzzle, setPuzzle] = useState<Async<DailyPuzzle>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    loadDaily(date).then(
      (data) => live && setPuzzle({ status: 'ready', data }),
      (error) => live && setPuzzle({ status: 'error', error }),
    )
    return () => {
      live = false
    }
  }, [date])
  return { date, puzzle }
}

/** The saved record for today's puzzle, written through to storage on every change. */
export function useDailyRecord(game: DailyGame, date: string): [DailyRecord, (f: (r: DailyRecord) => DailyRecord) => void] {
  const [record, setState] = useState(() => getRecord(game, date))
  const update = useCallback(
    (f: (r: DailyRecord) => DailyRecord) =>
      setState((prev) => {
        const next = f(prev)
        saveRecord(game, date, next)
        return next
      }),
    [game, date],
  )
  return [record, update]
}

/** Loading and "no puzzle yet" states shared by both daily pages. */
export function PuzzleGate({ puzzle, children }: { puzzle: Async<DailyPuzzle>; children: (p: DailyPuzzle) => ReactNode }) {
  if (puzzle.status === 'loading') return <Spinner />
  if (puzzle.status === 'error') {
    const missing = /HTTP 404/.test(String((puzzle.error as Error)?.message))
    return (
      <div>
        <TopBar back="/" backLabel="Back to games" />
        {missing ? (
          <div className="mt-10 text-center">
            <h1 className="title text-2xl">Today’s puzzle isn’t out yet</h1>
            <p className="mt-2 text-dim">Check back in a little while.</p>
          </div>
        ) : (
          <ErrorBox error={puzzle.error} />
        )}
      </div>
    )
  }
  return <>{children(puzzle.data)}</>
}

/** The screen before a daily starts: what today's puzzle is and the one-try rule. */
export function DailyIntro({
  game,
  puzzle,
  date,
  title,
  summary,
  notes,
  busy,
  onStart,
}: {
  game: DailyGame
  puzzle: DailyPuzzle
  date: string
  title: string
  summary: ReactNode
  notes: string[]
  busy: boolean
  onStart: () => void
}) {
  const run = streak(game, date)
  return (
    <div>
      <TopBar back="/" backLabel="Back to games" right={`#${puzzle.number}`} />
      <p className="mt-1 text-sm font-medium text-accent">Daily · {dayLabel(date)}</p>
      <h1 className="title mt-0.5 mb-4 text-[30px]">{title}</h1>
      <div className="rounded-2xl bg-fill p-4">
        <p className="text-[19px] leading-snug font-medium tracking-[-0.01em]">{summary}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {notes.map((n) => (
            <span key={n} className="text-sm text-dim">
              {n}
            </span>
          ))}
        </div>
      </div>
      <ul className="mt-5 space-y-2.5 text-[15px]">
        <li className="flex gap-3">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink" />
          One try. Everyone gets the same puzzle today.
        </li>
        <li className="flex gap-3">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink" />
          When you finish, see where you landed among everyone who played.
        </li>
        <li className="flex gap-3">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink" />A new puzzle every day at midnight.
        </li>
      </ul>
      {run > 0 && <p className="mt-5 text-[15px] text-dim">You’re on a {run}-day streak. Keep it going.</p>}
      <BottomBar>
        <Button size="lg" className="w-full" disabled={busy} onClick={onStart}>
          {busy ? 'Loading…' : 'Start'}
        </Button>
      </BottomBar>
    </div>
  )
}

/** Under a finished daily: streak, countdown, the other daily, and a way out. */
export function DailyFooter({ game, date }: { game: DailyGame; date: string }) {
  const other: DailyGame = game === 'deepcut' ? 'roulette' : 'deepcut'
  const otherDone = getRecord(other, date).done
  const navigate = useNavigate()
  const run = streak(game, date)
  const [left, setLeft] = useState(() => untilTomorrow())
  useEffect(() => {
    const t = setInterval(() => setLeft(untilTomorrow()), 30_000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-fill p-3.5">
          <p className="text-[13px] text-dim">Streak</p>
          <p className="tabnum mt-0.5 text-xl font-semibold">
            {run} {run === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="rounded-2xl bg-fill p-3.5">
          <p className="text-[13px] text-dim">Next puzzle</p>
          <p className="tabnum mt-0.5 text-xl font-semibold">{left}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {!otherDone ? (
          <Button size="lg" onClick={() => navigate(DAILY_PATH[other])}>
            {other === 'deepcut' ? 'Daily Deep Cut' : 'Daily Roulette'}
          </Button>
        ) : (
          <Button size="lg" onClick={() => navigate(game === 'deepcut' ? '/deep-cut' : '/roulette')}>
            Custom game
          </Button>
        )}
        <Button size="lg" variant="secondary" onClick={() => navigate('/')}>
          All games
        </Button>
      </div>
    </div>
  )
}
