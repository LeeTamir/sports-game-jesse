import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { ScoreCounts, Standing } from '../daily/score'
import type { BoardRef } from '../daily/board'
import type { StandingState } from '../daily/useStanding'
import { localDate } from '../daily/types'

/** Who you're being compared with: today's players, a past day's (archive, not posted), or a practice puzzle's. */
export type StandingScope = 'today' | 'day' | 'archive' | 'pool'

export function standingScope(board: BoardRef, live: boolean): StandingScope {
  if (board.kind === 'pool') return 'pool'
  if (!live) return 'archive'
  return board.date === localDate() ? 'today' : 'day'
}

const WORDS: Record<StandingScope, { label: string; loading: string; sofar: string; first: string; footer: string }> = {
  today: { label: 'Today’s players', loading: 'Comparing with everyone who played today…', sofar: 'players so far today', first: 'You set the bar today. Check back later to see where you land.', footer: 'Updates as more people finish' },
  day: { label: 'That day’s players', loading: 'Comparing with everyone who played…', sofar: 'players so far', first: 'You set the bar. Check back later to see where you land.', footer: 'Updates as more people finish' },
  archive: { label: 'On the day', loading: 'Comparing with everyone who played that day…', sofar: 'players, counting you', first: 'Nobody else played this one on the day.', footer: 'Archive scores don’t change the day’s board' },
  pool: { label: 'Everyone who’s played it', loading: 'Comparing with everyone who’s played it…', sofar: 'players so far', first: 'You’re the first to finish this one. Check back later to see where you land.', footer: 'Updates as more people finish' },
}

/** Below this many players a percentile is noise, so the card shows a plain place instead. */
const MIN_FOR_PERCENTILE = 20
const MAX_BINS = 20

export interface Bin {
  lo: number
  hi: number
  players: number
  /** contains your score */
  you: boolean
  /** every score in it is worse than yours */
  beaten: boolean
}

export function makeBins(counts: ScoreCounts, score: number, higherIsBetter: boolean): Bin[] {
  const scores = counts.map(([s]) => s).concat(score)
  const min = Math.min(...scores)
  const max = Math.max(...scores)
  const width = Math.max(1, Math.ceil((max - min + 1) / MAX_BINS))
  const n = Math.floor((max - min) / width) + 1
  const bins: Bin[] = Array.from({ length: n }, (_, i) => {
    const lo = min + i * width
    const hi = Math.min(max, lo + width - 1)
    const you = score >= lo && score <= hi
    return { lo, hi, players: 0, you, beaten: !you && (higherIsBetter ? hi < score : lo > score) }
  })
  for (const [s, c] of counts) bins[Math.floor((s - min) / width)].players += c
  return bins
}

const fmt = (n: number) => n.toLocaleString()

/**
 * The short form of a standing: "Top x%" in the top half; below that "Better than x%" (it reads
 * better than "Top 93%"); a plain place while too few have played for a percentile to mean much.
 */
export function standingLabel({ n, place, top, better, score, counts }: Standing): string {
  if (n === 1) return 'First to finish'
  if (n < MIN_FOR_PERCENTILE) return `#${place} of ${n}`
  if (top <= 50) return `Top ${top}%`
  const tied = counts.find(([s]) => s === score)?.[1] ?? 1
  const beat = Math.floor(((n - better - tied) / n) * 100)
  return beat >= 1 ? `Better than ${beat}%` : `#${fmt(place)} of ${fmt(n)}`
}

/** A small histogram of today's scores with yours marked, for the home screen. */
export function MiniHistogram({ standing, higherIsBetter, className = '' }: { standing: Standing; higherIsBetter: boolean; className?: string }) {
  const bins = makeBins(standing.counts, standing.score, higherIsBetter)
  const peak = Math.max(1, ...bins.map((b) => b.players))
  return (
    <span aria-hidden className={`flex h-5 items-end gap-px ${className}`}>
      {bins.map((b, i) => (
        <span
          key={i}
          className={`block min-w-0 flex-1 rounded-t-[2px] ${b.you ? 'bg-accent' : b.beaten ? 'bg-[color-mix(in_srgb,var(--ink)_24%,var(--surface))]' : 'bg-[color-mix(in_srgb,var(--ink)_9%,var(--surface))]'}`}
          style={{ height: b.players ? `${Math.max(b.you ? 35 : 12, (b.players / peak) * 100)}%` : '0%' }}
        />
      ))}
    </span>
  )
}

/**
 * Where today's score landed among everyone who played: a "Top x%" headline and a histogram of the
 * day's scores with your bar marked. Tap or hover a bar to read it.
 */
export function DailyStanding({ state, higherIsBetter, unit, onRetry, scope = 'today' }: { state: StandingState & { refresh: () => void }; higherIsBetter: boolean; unit: string; onRetry?: () => void; scope?: StandingScope }) {
  const words = WORDS[scope]
  if (state.status === 'off') return null
  const standing = state.status === 'ready' ? state.standing : state.standing
  return (
    <section className="card p-4" aria-label="Standings">
      {standing ? (
        <StandingBody standing={standing} higherIsBetter={higherIsBetter} unit={unit} words={words} />
      ) : state.status === 'loading' ? (
        <div className="py-6 text-center text-sm text-dim">{words.loading}</div>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-dim">
        {state.status === 'error' ? (
          <>
            <span className="text-bad">{state.message} Your score is saved.</span>
            <button className="shrink-0 font-medium text-ink underline underline-offset-2" onClick={onRetry ?? state.refresh}>
              Try again
            </button>
          </>
        ) : (
          standing && (
            <>
              <span>{state.status === 'ready' && state.refreshing ? 'Updating…' : words.footer}</span>
              <button className="shrink-0 font-medium text-ink underline underline-offset-2" onClick={state.refresh}>
                Refresh
              </button>
            </>
          )
        )}
      </div>
    </section>
  )
}

function StandingBody({ standing, higherIsBetter, unit, words }: { standing: Standing; higherIsBetter: boolean; unit: string; words: (typeof WORDS)[StandingScope] }) {
  const { n, place, score, counts } = standing
  const bins = useMemo(() => makeBins(counts, score, higherIsBetter), [counts, score, higherIsBetter])
  const youIndex = bins.findIndex((b) => b.you)
  const [focus, setFocus] = useState<number | null>(null)
  const peak = Math.max(1, ...bins.map((b) => b.players))
  const shown = bins[focus ?? youIndex]
  const range = (b: Bin) => (b.lo === b.hi ? `${fmt(b.lo)}` : `${fmt(b.lo)}–${fmt(b.hi)}`)

  const enough = n >= MIN_FOR_PERCENTILE
  const headline = standingLabel(standing)
  const sub =
    n === 1
      ? words.first
      : enough
        ? `#${fmt(place)} of ${fmt(n)} ${words.sofar}${place === 1 ? ' · in the lead' : ''}`
        : `Only ${n} players so far, so no percentile yet.`

  return (
    <>
      <p className="label">{words.label}</p>
      <motion.p key={headline} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="title mt-1 text-[34px] leading-none">
        {headline}
      </motion.p>
      <p className="mt-1.5 text-[15px] text-dim">{sub}</p>

      {n > 1 && (
        <div className="mt-4">
          <div className="relative flex h-24 items-end gap-[2px] border-b border-line" onMouseLeave={() => setFocus(null)} role="img" aria-label={`Histogram of ${n} scores; yours is in the highlighted bar`}>
            {bins.map((b, i) => {
              const h = b.players ? Math.max(4, (b.players / peak) * 100) : 0
              return (
                <button
                  key={i}
                  type="button"
                  tabIndex={-1}
                  aria-hidden
                  onMouseEnter={() => setFocus(i)}
                  onFocus={() => setFocus(i)}
                  onClick={() => setFocus((f) => (f === i ? null : i))}
                  className="relative flex h-full min-w-0 flex-1 items-end"
                >
                  <motion.span
                    initial={{ height: 0 }}
                    animate={{ height: `${h}%` }}
                    transition={{ duration: 0.5, delay: i * 0.015, ease: 'easeOut' }}
                    className={`block w-full rounded-t-[4px] ${b.you ? 'bg-accent' : b.beaten ? 'bg-[color-mix(in_srgb,var(--ink)_24%,var(--surface))]' : 'bg-[color-mix(in_srgb,var(--ink)_9%,var(--surface))]'} ${focus === i && !b.you ? 'brightness-90' : ''}`}
                  />
                  {b.you && (
                    <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold whitespace-nowrap" style={{ bottom: `calc(${h}% + 4px)` }}>
                      You
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-dim">
            <span>
              {fmt(bins[0].lo)}
              {!higherIsBetter && ' · better'}
            </span>
            <span>
              {higherIsBetter && 'better · '}
              {fmt(bins[bins.length - 1].hi)} {unit}
            </span>
          </div>
          <p className="mt-2 text-[13px]" aria-live="polite">
            <span className="tabnum font-medium">
              {range(shown)} {unit}
            </span>
            <span className="text-dim">
              {' '}
              · {fmt(shown.players)} {shown.players === 1 ? 'player' : 'players'}
              {shown.you && ' · your score'}
            </span>
          </p>
          <table className="sr-only">
            <caption>Scores</caption>
            <thead>
              <tr>
                <th>Score</th>
                <th>Players</th>
              </tr>
            </thead>
            <tbody>
              {counts.map(([s, c]) => (
                <tr key={s}>
                  <td>
                    {s} {unit}
                    {s === score ? ' (you)' : ''}
                  </td>
                  <td>{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
