import { useCallback, useEffect, useState, type DependencyList, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { GAMES, LEAGUES, POOL_SIZE, type BoardRef, type PoolSet } from '../daily/board'
import { dailyRef, getRecord, saveRecord, streakAny, untilTomorrow, type DailyRecord } from '../daily/progress'
import { standingFor } from '../daily/score'
import { localDate, puzzleNumber, type DailyGame } from '../daily/types'
import type { League } from '../data/types'
import { PLAYER_COLORS, type GamePlayer } from '../engine/types'
import { store } from '../lib/storage'
import { BottomBar, Button, Spinner, TopBar } from './ui'

/**
 * Pieces shared by every ranked puzzle (the dailies, the archive, Practice and Film Room): one try,
 * one score, a leaderboard.
 */

export const YOU: GamePlayer[] = [{ name: 'You', color: PLAYER_COLORS[0] }]

export const GAME_TITLE: Record<DailyGame, string> = { deepcut: 'Deep Cut', roulette: 'Roulette' }
export const GAME_SLUG: Record<DailyGame, string> = { deepcut: 'deep-cut', roulette: 'roulette' }
export const slugToGame = (s?: string): DailyGame | null => (GAMES.find((g) => GAME_SLUG[g] === s) ?? null)
export const isLeague = (s?: string): s is League => LEAGUES.includes(s as League)
export const LEAGUE_NAME: Record<League, string> = { nba: 'NBA', nfl: 'NFL' }

export const SET_NAME: Record<PoolSet, string> = { practice: 'Practice', filmroom: 'Film Room' }
export const SET_PATH: Record<PoolSet, string> = { practice: '/practice', filmroom: '/film-room' }

export const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

/** Where a board is played. Today's dailies live at /daily/nba/deep-cut; other days add the date. */
export function boardPath(b: BoardRef, today = localDate()): string {
  if (b.kind === 'pool') return `${SET_PATH[b.set]}/${b.league}/${GAME_SLUG[b.game]}/${b.n}`
  return `/daily/${b.league}/${GAME_SLUG[b.game]}${b.date === today ? '' : `/${b.date}`}`
}

/** "Daily Deep Cut #1 · NBA", "Film Room Roulette #4 · NFL": for share cards and history. */
export function boardName(b: BoardRef): string {
  const n = b.kind === 'daily' ? puzzleNumber(b.date) : b.n
  return `${b.kind === 'daily' ? 'Daily' : SET_NAME[b.set]} ${GAME_TITLE[b.game]} #${n} · ${LEAGUE_NAME[b.league]}`
}

/** The sport tab the dailies were last left on, shared by the home panel and the archive. */
export function useLeagueTab(): [League, (l: League) => void] {
  const [tab, setTab] = useState<League>(() => store.get<League>('daily.tab', 'nba'))
  const set = useCallback((l: League) => {
    store.set('daily.tab', l)
    setTab(l)
  }, [])
  return [tab, set]
}

/** The first puzzle in a set not yet finished, starting after `after` and wrapping round; null if all are. */
export function nextUnplayed(set: PoolSet, league: League, game: DailyGame, after = 0): number | null {
  const size = POOL_SIZE[set]
  for (let i = 1; i <= size; i++) {
    const n = ((after + i - 1) % size) + 1
    if (!getRecord({ kind: 'pool', set, league, game, n }).done) return n
  }
  return null
}

/**
 * How a finished practice puzzle went, for shading its square: by your place among its players,
 * once it has enough of them (20, the same bar as "Top x%") for the place to mean something.
 */
export type PoolTone = 'top10' | 'half' | 'played' | 'started' | 'none'
export function poolTone(r: DailyRecord, game: DailyGame): PoolTone {
  if (!r.done) return r.picks.length ? 'started' : 'none'
  const score = r.serverScore ?? r.score
  if (!r.counts || score == null) return 'played'
  const st = standingFor(game, score, r.counts)
  if (st.n < 20) return 'played'
  return st.top <= 10 ? 'top10' : st.top <= 50 ? 'half' : 'played'
}

/** How many puzzles of a set are finished, across both sports and games. */
export function poolPlayed(set: PoolSet): number {
  let n = 0
  for (const league of LEAGUES) for (const game of GAMES) for (let i = 1; i <= POOL_SIZE[set]; i++) if (getRecord({ kind: 'pool', set, league, game, n: i }).done) n++
  return n
}

export type Async<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T }

export function useAsync<T>(load: () => Promise<T>, deps: DependencyList): Async<T> {
  const [state, setState] = useState<Async<T>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      (error) => live && setState({ status: 'error', error }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

/** The saved record for a board, written through to storage on every change. */
export function useRecord(board: BoardRef): [DailyRecord, (f: (r: DailyRecord) => DailyRecord) => void] {
  const [record, setState] = useState(() => getRecord(board))
  const update = useCallback(
    (f: (r: DailyRecord) => DailyRecord) =>
      setState((prev) => {
        const next = f(prev)
        saveRecord(board, next)
        return next
      }),
    // the board is fixed for a mounted puzzle (pages remount per board)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  return [record, update]
}

/** Loading, "not here (yet)" and error states for a puzzle page. */
export function LoadGate<T>({ state, missing, children }: { state: Async<T>; missing: { title: string; text: string }; children: (data: T) => ReactNode }) {
  if (state.status === 'loading') return <Spinner />
  if (state.status === 'error') {
    const notFound = /HTTP 404|not found/i.test(String((state.error as Error)?.message))
    return <Missing {...(notFound ? missing : { title: 'Couldn’t load this puzzle', text: String((state.error as Error)?.message ?? state.error) })} />
  }
  return <>{children(state.data)}</>
}

export function Missing({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <div className="mt-10 text-center">
        <h1 className="title text-2xl">{title}</h1>
        <p className="mt-2 text-dim">{text}</p>
      </div>
    </div>
  )
}

const Bullet = ({ children }: { children: ReactNode }) => (
  <li className="flex gap-3">
    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink" />
    <span>{children}</span>
  </li>
)

/** The screen before a ranked puzzle starts: what it is and the one-try rule. */
export function RankedIntro({
  board,
  live,
  back,
  title,
  summary,
  notes,
  busy,
  onStart,
}: {
  board: BoardRef
  live: boolean
  back: string
  title: string
  summary: ReactNode
  notes: string[]
  busy: boolean
  onStart: () => void
}) {
  const today = localDate()
  const league = LEAGUE_NAME[board.league]
  let kicker: string
  let right: string
  let rules: string[]
  if (board.kind === 'daily') {
    kicker = `Daily · ${dayLabel(board.date)} · ${league}`
    right = `#${puzzleNumber(board.date)}`
    rules =
      board.date === today
        ? ['One try. Everyone gets the same puzzle today.', 'When you finish, see where you landed among everyone who played.', 'A new puzzle for each sport every day at midnight.']
        : live
          ? ['One try. Everyone got the same puzzle that day.', 'Its leaderboard is still open, so your score counts.']
          : ['One try, like on the day.', 'When you finish, see where you’d have landed among everyone who played that day.', 'Archive scores don’t change the day’s leaderboard.']
  } else {
    kicker = `${SET_NAME[board.set]} · ${league}`
    right = `#${board.n} of ${POOL_SIZE[board.set]}`
    rules = [
      ...(board.set === 'filmroom' ? ['The hard set: obscure stats and old eras. Expect to miss.'] : []),
      'One try per puzzle. Everyone gets the same one.',
      'When you finish, see where you landed among everyone who’s played it.',
    ]
  }
  const run = board.kind === 'daily' && board.date === today ? streakAny(today) : 0
  return (
    <div>
      <TopBar back={back} backLabel="Back" right={right} />
      <p className="mt-1 text-sm font-medium text-accent">{kicker}</p>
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
        {rules.map((r) => (
          <Bullet key={r}>{r}</Bullet>
        ))}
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

function useCountdown() {
  const [left, setLeft] = useState(() => untilTomorrow())
  useEffect(() => {
    const t = setInterval(() => setLeft(untilTomorrow()), 30_000)
    return () => clearInterval(t)
  }, [])
  return left
}

/** Under a finished ranked puzzle: where to go next. */
export function RankedFooter({ board }: { board: BoardRef }) {
  return board.kind === 'pool' ? <PoolFooter board={board} /> : <DailyFooter board={board} />
}

function DailyFooter({ board }: { board: Extract<BoardRef, { kind: 'daily' }> }) {
  const navigate = useNavigate()
  const today = localDate()
  const left = useCountdown()
  if (board.date !== today)
    return (
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" onClick={() => navigate('/daily/archive')}>
          Past puzzles
        </Button>
        <Button size="lg" variant="secondary" onClick={() => navigate('/')}>
          All games
        </Button>
      </div>
    )
  const run = streakAny(today)
  const other: League = board.league === 'nba' ? 'nfl' : 'nba'
  const otherGame: DailyGame = board.game === 'deepcut' ? 'roulette' : 'deepcut'
  // the same sport's other game first, then the other sport's
  const next = [dailyRef(today, board.league, otherGame), dailyRef(today, other, board.game), dailyRef(today, other, otherGame)].find((b) => !getRecord(b).done)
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
        {next ? (
          <Button size="lg" onClick={() => navigate(boardPath(next, today))}>
            {LEAGUE_NAME[next.league]} {GAME_TITLE[next.game]}
          </Button>
        ) : (
          <Button size="lg" onClick={() => navigate('/practice')}>
            Practice
          </Button>
        )}
        <Button size="lg" variant="secondary" onClick={() => navigate('/')}>
          All games
        </Button>
      </div>
    </div>
  )
}

function PoolFooter({ board }: { board: Extract<BoardRef, { kind: 'pool' }> }) {
  const navigate = useNavigate()
  const next = nextUnplayed(board.set, board.league, board.game, board.n)
  const hub = `${SET_PATH[board.set]}?league=${board.league}&game=${board.game}`
  return (
    <div className="grid grid-cols-2 gap-2">
      {next ? (
        <Button size="lg" onClick={() => navigate(boardPath({ ...board, n: next }))}>
          Next puzzle
        </Button>
      ) : (
        <Button size="lg" onClick={() => navigate('/')}>
          All games
        </Button>
      )}
      <Button size="lg" variant="secondary" onClick={() => navigate(hub)}>
        All puzzles
      </Button>
    </div>
  )
}
