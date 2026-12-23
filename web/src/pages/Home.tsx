import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Chevron, OptionList, Sheet } from '../components/ui'
import { DAILY_PATH, dayLabel } from '../components/DailyBits'
import { getRecord, streak } from '../daily/progress'
import { standingFor } from '../daily/score'
import { localDate, puzzleNumber, type DailyGame, type DailyPuzzle } from '../daily/types'
import { loadDaily } from '../data/loader'
import { useMeta } from '../data/useLeague'
import { store, type HistoryItem } from '../lib/storage'
import { useTheme, type Theme } from '../lib/theme'

const GAMES: { to: string; title: string; blurb: string; art: ReactNode }[] = [
  {
    to: '/deep-cut',
    title: 'Deep Cut 50',
    blurb: 'Name the top players in a stat. Deeper picks score more.',
    art: (
      <span className="flex w-full flex-col gap-1 px-3">
        <span className="h-1 w-full rounded bg-ink" />
        <span className="h-1 w-[78%] rounded bg-ink" />
        <span className="h-1 w-[60%] rounded bg-accent" />
        <span className="h-1 w-[42%] rounded bg-faint" />
      </span>
    ),
  },
  {
    to: '/roulette',
    title: 'Rank Roulette',
    blurb: 'Spin a season and a rank. Guess who finished there.',
    art: (
      <span className="flex gap-1">
        <span className="tabnum grid h-7 w-5 place-items-center rounded-[5px] border border-line bg-surface text-[13px] font-semibold">19</span>
        <span className="tabnum grid h-7 w-5 place-items-center rounded-[5px] bg-ink text-[13px] font-semibold text-inverse">37</span>
      </span>
    ),
  },
  {
    to: '/bid-five',
    title: 'Blind Bid Five',
    blurb: 'Bid on mystery players and build the best starting five.',
    art: (
      <svg aria-hidden width="40" height="32" viewBox="0 0 40 32" fill="none">
        <path d="M3 32V22a17 17 0 0 1 34 0v10" stroke="var(--faint)" strokeWidth="1.5" />
        <circle cx="20" cy="6" r="3.5" fill="var(--accent)" />
        <circle cx="7" cy="14" r="3.5" fill="var(--ink)" />
        <circle cx="33" cy="14" r="3.5" fill="var(--ink)" />
        <circle cx="13" cy="26" r="3.5" fill="var(--ink)" />
        <circle cx="27" cy="26" r="3.5" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>
    ),
  },
]

const GAME_NAME = { deepcut: 'Deep Cut', roulette: 'Rank Roulette', bidfive: 'Blind Bid Five' }

export default function Home() {
  const meta = useMeta()
  const [theme, setTheme] = useTheme()
  const [settings, setSettings] = useState(false)
  const history = store.get<HistoryItem[]>('history', []).slice(0, 4)
  const updated = meta ? [meta.leagues.nba?.asOf, meta.leagues.nfl?.asOf].filter(Boolean).sort().pop() : null

  return (
    <div className="flex min-h-[calc(100dvh-3.25rem)] flex-col">
      <div className="flex h-11 items-center justify-between">
        <span className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
          <span className="size-2.5 rounded-full bg-accent" />
          Box Score
        </span>
        <button aria-label="Settings" onClick={() => setSettings(true)} className="-mr-2.5 grid size-11 place-items-center text-dim hover:text-ink">
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8}>
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="17" r="2" />
          </svg>
        </button>
      </div>

      <h1 className="title mt-7 text-4xl leading-tight">Pick a game</h1>
      <p className="mt-1.5 mb-6 text-dim">Today’s puzzles, or one phone passed around.</p>

      <DailyCards />

      <h2 className="label mb-2">Pass and play · 1–6 players</h2>
      <nav aria-label="Games" className="space-y-2.5">
        {GAMES.map((g) => (
          <Link key={g.to} to={g.to} className="card flex items-center gap-3.5 p-3.5 transition hover:border-faint active:scale-[0.99]">
            <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-xl bg-fill">
              {g.art}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold tracking-[-0.01em]">{g.title}</span>
              <span className="mt-0.5 block text-sm leading-snug text-dim">{g.blurb}</span>
            </span>
            <Chevron className="text-faint" />
          </Link>
        ))}
      </nav>

      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="label mb-2">Recent on this phone</h2>
          <ul className="border-t border-line">
            {history.map((h, i) => (
              <li key={i} className="flex justify-between gap-3 border-b border-line py-3 text-[15px]">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{GAME_NAME[h.game]}</span>
                  <span className="text-dim"> · {h.summary}</span>
                </span>
                {h.winner && <span className="shrink-0">{h.winner}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="mt-auto space-y-2 pt-10 text-[13px] text-dim">
        {updated && (
          <p className="flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-good" />
            Stats updated {new Date(updated + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          </p>
        )}
        <p>
          Not affiliated with the NBA or NFL.{' '}
          <Link to="/about" className="underline underline-offset-2">
            Sources
          </Link>{' '}
          ·{' '}
          <Link to="/credits" className="underline underline-offset-2">
            Photo credits
          </Link>
        </p>
      </footer>

      <Sheet open={settings} title="Settings" onClose={() => setSettings(false)}>
        <h4 className="label mt-3">Appearance</h4>
        <OptionList<Theme>
          value={theme}
          onPick={setTheme}
          options={[
            { value: 'system', label: 'Match my device' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <h4 className="label mt-5">About</h4>
        <div className="divide-y divide-line-soft">
          <Link to="/about" className="flex min-h-[52px] items-center justify-between text-[17px]">
            Sources and methods <Chevron className="text-faint" />
          </Link>
          <Link to="/credits" className="flex min-h-[52px] items-center justify-between text-[17px]">
            Photo credits <Chevron className="text-faint" />
          </Link>
        </div>
      </Sheet>
    </div>
  )
}

const DAILY_CARDS: { game: DailyGame; title: string; unit: string }[] = [
  { game: 'deepcut', title: 'Deep Cut', unit: 'pts' },
  { game: 'roulette', title: 'Roulette', unit: 'off' },
]

/** Today's two shared puzzles, with where this device stands on each. */
function DailyCards() {
  const [date] = useState(localDate)
  const [puzzle, setPuzzle] = useState<DailyPuzzle | null>(null)
  useEffect(() => {
    loadDaily(date).then(setPuzzle, () => setPuzzle(null))
  }, [date])
  const number = puzzleNumber(date)
  if (number < 1) return null
  return (
    <section aria-label="Daily puzzles" className="mb-7">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="label">Daily · #{number}</h2>
        <span className="text-[13px] text-dim">{dayLabel(date)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {DAILY_CARDS.map(({ game, title, unit }) => {
          const r = getRecord(game, date)
          const score = r.serverScore ?? r.score
          const st = r.done && r.counts && score != null ? standingFor(game, score, r.counts) : null
          const run = streak(game, date)
          const league = puzzle?.[game].league
          return (
            <Link key={game} to={DAILY_PATH[game]} className="card flex flex-col p-3.5 transition hover:border-faint active:scale-[0.99]">
              <span className="flex h-4 items-center justify-between text-[12px] font-medium tracking-wide text-dim">
                {league?.toUpperCase()}
                {r.done && (
                  <svg aria-label="Done" viewBox="0 0 16 16" className="size-4 text-good" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              <span className="mt-1.5 text-lg font-semibold tracking-[-0.01em]">{title}</span>
              <span className={`mt-0.5 text-sm ${r.done ? 'tabnum' : 'font-medium text-accent'}`}>
                {r.done ? `${score} ${unit}${st && st.n >= 20 && st.top <= 50 ? ` · Top ${st.top}%` : ''}` : r.picks.length ? 'Continue' : 'Play today’s'}
              </span>
              <span className="mt-0.5 text-[13px] text-dim">{run > 0 ? `${run}-day streak` : 'Same for everyone'}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
