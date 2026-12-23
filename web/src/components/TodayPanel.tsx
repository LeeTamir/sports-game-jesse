import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getRecord, streakAny, untilTomorrow, type DailyRecord } from '../daily/progress'
import { standingFor } from '../daily/score'
import { addDays, HIGHER_IS_BETTER, puzzleNumber, type DailyGame, type DailyPuzzle } from '../daily/types'
import { useStanding } from '../daily/useStanding'
import { loadDaily } from '../data/loader'
import { shareText, siteUrl } from '../lib/share'
import { DAILY_PATH, dayLabel, useDailyRecord } from './DailyBits'
import { MiniHistogram, standingLabel } from './DailyStanding'
import { Button } from './ui'

const GAMES: { game: DailyGame; title: string; unit: string }[] = [
  { game: 'deepcut', title: 'Deep Cut', unit: 'pts' },
  { game: 'roulette', title: 'Roulette', unit: 'off' },
]

function useCountdown() {
  const [left, setLeft] = useState(() => untilTomorrow())
  useEffect(() => {
    const t = setInterval(() => setLeft(untilTomorrow()), 30_000)
    return () => clearInterval(t)
  }, [])
  return left
}

/**
 * Today's two shared puzzles at the top of the home screen. Once both are finished it shrinks to a
 * compact summary (the home page then puts pass-and-play first).
 */
export function TodayPanel({ date, compact }: { date: string; compact: boolean }) {
  const [puzzle, setPuzzle] = useState<DailyPuzzle | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    loadDaily(date).then(setPuzzle, () => setMissing(true))
  }, [date])
  const left = useCountdown()
  const number = puzzleNumber(date)
  if (number < 1 || missing) return null

  return (
    <section aria-label="Daily puzzles" className="card overflow-hidden">
      <div className="flex items-baseline justify-between px-4 pt-3.5 pb-2.5">
        <h2 className="text-[15px] font-semibold">
          Daily #{number}
          <span className="font-normal text-dim"> · {compact ? 'Done for today' : dayLabel(date)}</span>
        </h2>
        <span className="tabnum text-[13px] text-dim">New in {left}</span>
      </div>
      <div className="divide-y divide-line-soft border-y border-line-soft">
        {GAMES.map((g) => (
          <Row key={g.game} {...g} date={date} puzzle={puzzle} compact={compact} />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
        <WeekStrip date={date} />
        {compact && <ShareBoth date={date} number={number} />}
      </div>
    </section>
  )
}

function Row({ game, title, unit, date, puzzle, compact }: { game: DailyGame; title: string; unit: string; date: string; puzzle: DailyPuzzle | null; compact: boolean }) {
  const navigate = useNavigate()
  const [record, setRecord] = useDailyRecord(game, date)
  const onRecord = useCallback((r: DailyRecord) => setRecord(() => r), [setRecord])
  // keeps a finished score's standing fresh (and retries an upload that failed earlier)
  const standing = useStanding(game, date, record, onRecord)
  const st = standing.status === 'ready' ? standing.standing : undefined
  const score = record.serverScore ?? record.score
  const league = puzzle?.[game].league.toUpperCase()
  const go = () => navigate(DAILY_PATH[game])

  let progress = ''
  if (!record.done && record.picks.length && puzzle) {
    if (game === 'deepcut') {
      const key = new Set(puzzle.deepcut.entries.map((e) => e.id))
      progress = `${record.picks.filter((id) => id && key.has(id)).length} found`
    } else progress = `${record.picks.length} of ${puzzle.roulette.rounds.length}`
  }

  return (
    <button onClick={go} className={`flex w-full items-center gap-3 px-4 text-left transition hover:bg-fill/60 ${compact ? 'min-h-14 py-2' : 'min-h-[68px] py-3'}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold tracking-[-0.01em]">{title}</span>
        <span className="mt-0.5 block text-[13px] text-dim">
          {league}
          {record.done && score != null && (
            <>
              {league && ' · '}
              <span className="tabnum text-ink">
                {score} {unit}
              </span>
            </>
          )}
        </span>
      </span>
      {record.done ? (
        <span className="flex w-[104px] shrink-0 flex-col items-end gap-1">
          {st ? (
            <>
              <span className="text-[15px] font-semibold whitespace-nowrap">{standingLabel(st)}</span>
              {st.n > 1 && <MiniHistogram standing={st} higherIsBetter={HIGHER_IS_BETTER[game]} className="w-full" />}
            </>
          ) : (
            <span className="flex items-center gap-1.5 text-[15px] font-medium text-good">
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Done
            </span>
          )}
        </span>
      ) : record.picks.length ? (
        <span className="flex shrink-0 flex-col items-end">
          <span className="rounded-full bg-control px-3.5 py-1.5 text-[15px] font-semibold">Continue</span>
          {progress && <span className="mt-1 text-[12px] text-dim">{progress}</span>}
        </span>
      ) : (
        <span className="shrink-0 rounded-full bg-ink px-4 py-1.5 text-[15px] font-semibold text-inverse">Play</span>
      )}
    </button>
  )
}

/** Monday to Sunday of this week: filled when both dailies were finished, half when one was. */
function WeekStrip({ date }: { date: string }) {
  const today = new Date(`${date}T12:00:00`)
  const monday = addDays(date, -((today.getDay() + 6) % 7))
  const run = streakAny(date)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  return (
    <div className="flex items-center gap-3">
      <ol className="flex gap-1" aria-label="This week">
        {days.map((d) => {
          const n = (getRecord('deepcut', d).done ? 1 : 0) + (getRecord('roulette', d).done ? 1 : 0)
          const label = new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })
          const future = d > date
          return (
            <li key={d} className="flex flex-col items-center gap-1" aria-label={`${dayLabel(d)}: ${future ? 'upcoming' : `${n} of 2 done`}`}>
              <span className={`text-[10px] leading-none ${d === date ? 'font-semibold text-ink' : 'text-faint'}`}>{label}</span>
              <span
                className={`block size-3 rounded-full ${n === 2 ? 'bg-accent' : n === 1 ? 'bg-[linear-gradient(90deg,var(--accent)_50%,var(--control)_50%)]' : future ? 'border border-dashed border-line' : 'bg-control'} ${d === date ? 'ring-[1.5px] ring-ink ring-offset-[1.5px] ring-offset-surface' : ''}`}
              />
            </li>
          )
        })}
      </ol>
      {run > 0 && <span className="text-[13px] whitespace-nowrap text-dim">{run}-day streak</span>}
    </div>
  )
}

function ShareBoth({ date, number }: { date: string; number: number }) {
  const [status, setStatus] = useState<string | null>(null)
  const share = async () => {
    const lines = [`Box Score Daily #${number}`]
    for (const { game, title, unit } of GAMES) {
      const r = getRecord(game, date)
      if (!r.done) continue
      const score = r.serverScore ?? r.score
      const st = r.counts && score != null ? standingFor(game, score, r.counts) : null
      const label = st && st.n >= 20 && st.top <= 50 ? ` (Top ${st.top}%)` : ''
      lines.push(`${title}: ${score} ${unit}${label}`)
    }
    lines.push(siteUrl())
    const res = await shareText(lines.join('\n'))
    setStatus(res === 'copied' ? 'Copied' : res === 'shared' ? 'Shared' : 'Couldn’t share')
    setTimeout(() => setStatus(null), 2500)
  }
  return (
    <Button size="sm" variant="secondary" onClick={share} className="shrink-0">
      {status ?? 'Share both'}
    </Button>
  )
}

