import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { boardPath, dayLabel, GAME_TITLE, LEAGUE_NAME, useLeagueTab } from '../components/DailyBits'
import { Segmented, TopBar } from '../components/ui'
import { GAMES, LEAGUES } from '../daily/board'
import { dailyRef, getRecord } from '../daily/progress'
import { addDays, DAILY_EPOCH, daysBetween, localDate, puzzleNumber } from '../daily/types'

const UNIT = { deepcut: 'pts', roulette: 'off' } as const

/** /daily/archive: every past daily, still playable. */
export default function Archive() {
  const navigate = useNavigate()
  const [today] = useState(localDate)
  const [league, setLeague] = useLeagueTab()
  const count = Math.max(0, daysBetween(DAILY_EPOCH, today))
  const dates = Array.from({ length: count }, (_, i) => addDays(today, -(i + 1)))

  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 text-[30px] leading-tight">Past puzzles</h1>
      <p className="mt-1.5 mb-5 text-dim">Every daily stays playable. You’ll see where you’d have landed on the day; scores more than two days late don’t change that day’s board.</p>
      <Segmented label="Sport" value={league} onChange={setLeague} options={LEAGUES.map((l) => ({ value: l, label: LEAGUE_NAME[l] }))} />

      {dates.length === 0 ? (
        <p className="mt-10 text-center text-dim">Nothing here yet. Today’s puzzles move here tomorrow.</p>
      ) : (
        <ul className="card mt-4 divide-y divide-line-soft overflow-hidden">
          {dates.map((d) => (
            <li key={d} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">#{puzzleNumber(d)}</span>
                <span className="block text-[13px] text-dim">{dayLabel(d)}</span>
              </span>
              {GAMES.map((g) => {
                const ref = dailyRef(d, league, g)
                const r = getRecord(ref)
                const score = r.serverScore ?? r.score
                return (
                  <button
                    key={g}
                    onClick={() => navigate(boardPath(ref, today))}
                    aria-label={`${GAME_TITLE[g]}, ${dayLabel(d)}: ${r.done ? `${score} ${UNIT[g]}` : r.picks.length ? 'in progress' : 'not played'}`}
                    className={`flex w-[92px] shrink-0 flex-col items-center rounded-xl px-2 py-1.5 transition active:scale-95 ${r.done ? 'bg-fill' : 'bg-control'}`}
                  >
                    <span className="text-[11px] text-dim">{GAME_TITLE[g]}</span>
                    <span className={`tabnum text-[14px] font-semibold ${r.done ? '' : r.picks.length ? 'text-accent' : ''}`}>{r.done ? `${score} ${UNIT[g]}` : r.picks.length ? 'Continue' : 'Play'}</span>
                  </button>
                )
              })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
