import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Chevron, OptionList, Sheet } from '../components/ui'
import { TodayPanel } from '../components/TodayPanel'
import { POOL_SIZE, type PoolSet } from '../daily/board'
import { dailiesDone } from '../daily/progress'
import { poolPlayed } from '../components/DailyBits'
import { localDate } from '../daily/types'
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

const PRACTICE: { set: PoolSet; to: string; title: string; blurb: string; tag?: string; art: ReactNode }[] = [
  {
    set: 'practice',
    to: '/practice',
    title: 'Practice',
    blurb: 'Deep Cut and Roulette, no limit.',
    // a corner of the puzzle grid
    art: (
      <span className="grid grid-cols-3 gap-[3px]">
        {['bg-accent', 'bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]', 'bg-faint', 'bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]', 'bg-faint', 'bg-faint', 'bg-faint', 'bg-faint', 'bg-faint'].map((c, i) => (
          <span key={i} className={`size-[7px] rounded-[2px] ${c}`} />
        ))}
      </span>
    ),
  },
  {
    set: 'filmroom',
    to: '/film-room',
    title: 'Film Room',
    blurb: 'Obscure stats and old eras.',
    tag: 'Hard',
    // a strip of film
    art: (
      <svg aria-hidden width="30" height="24" viewBox="0 0 30 24" fill="none">
        <rect x="1" y="1" width="28" height="22" rx="3" fill="var(--ink)" />
        {[4, 10, 16, 22].map((x) => (
          <g key={x} fill="var(--surface)">
            <rect x={x} y="3" width="3.5" height="2.5" rx="0.6" />
            <rect x={x} y="18.5" width="3.5" height="2.5" rx="0.6" />
          </g>
        ))}
        <path d="M12.5 8.5v7l6-3.5z" fill="var(--accent)" />
      </svg>
    ),
  },
]

const GAME_NAME = { deepcut: 'Deep Cut', roulette: 'Rank Roulette', bidfive: 'Blind Bid Five' }

export default function Home() {
  const meta = useMeta()
  const [theme, setTheme] = useTheme()
  const [settings, setSettings] = useState(false)
  const [today] = useState(localDate)
  // once all four dailies are done, practice and pass-and-play go first and the daily shrinks to a summary below
  const doneToday = dailiesDone(today) === 4
  const history = store.get<HistoryItem[]>('history', []).slice(0, 4)
  const updated = meta ? [meta.leagues.nba?.asOf, meta.leagues.nfl?.asOf].filter(Boolean).sort().pop() : null

  return (
    <div className="flex min-h-[calc(100dvh-3.25rem)] flex-col">
      <div className="flex h-11 items-center justify-between">
        <span className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
          <span className="size-2.5 rounded-full bg-accent" />
          Sprivia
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
      <p className="mt-1.5 mb-6 text-dim">Daily puzzles, practice, or games with friends.</p>

      {!doneToday && (
        <div className="mb-7">
          <TodayPanel date={today} compact={false} />
        </div>
      )}

      <h2 className="label mb-2">Practice · solo, with leaderboards</h2>
      <nav aria-label="Practice" className="mb-7 grid grid-cols-2 gap-2.5">
        {PRACTICE.map((p) => {
          const total = POOL_SIZE[p.set] * 4
          const played = poolPlayed(p.set)
          return (
            <Link key={p.to} to={p.to} className="card flex flex-col p-3.5 transition hover:border-faint active:scale-[0.99]">
              <span aria-hidden className="mb-3 grid size-11 place-items-center rounded-xl bg-fill">
                {p.art}
              </span>
              <span className="text-[17px] font-semibold tracking-[-0.01em]">{p.title}</span>
              <span className="mt-0.5 text-sm leading-snug text-balance text-dim">{p.blurb}</span>
              <span className="tabnum mt-auto pt-2 text-[12px] text-dim">
                {p.tag && <span className="font-semibold text-ink">{p.tag} · </span>}
                {played ? `${played} of ${total} played` : `${total} puzzles`}
              </span>
            </Link>
          )
        })}
      </nav>

      <h2 className="label mb-2">Online party · each on your own phone</h2>
      <Link to="/party" className="card mb-7 flex items-center gap-3.5 p-3.5 transition hover:border-faint active:scale-[0.99]">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-xl bg-fill">
          <svg width="40" height="32" viewBox="0 0 40 32" fill="none">
            <rect x="3" y="4" width="14" height="24" rx="3" stroke="var(--ink)" strokeWidth="1.5" />
            <rect x="23" y="4" width="14" height="24" rx="3" stroke="var(--ink)" strokeWidth="1.5" />
            <circle cx="10" cy="16" r="3" fill="var(--accent)" />
            <circle cx="30" cy="16" r="3" fill="var(--accent)" />
            <path d="M14 16h12" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="2 2" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold tracking-[-0.01em]">Online party</span>
          <span className="mt-0.5 block text-sm leading-snug text-dim">Send friends a link: Rank Roulette or Deep Cut, each on your own phone.</span>
        </span>
        <Chevron className="text-faint" />
      </Link>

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

      {doneToday && (
        <div className="mt-7">
          <TodayPanel date={today} compact />
        </div>
      )}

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

