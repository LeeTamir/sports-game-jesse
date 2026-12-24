import { useNavigate, useSearchParams } from 'react-router-dom'
import { boardPath, GAME_TITLE, isLeague, LEAGUE_NAME, nextUnplayed, poolTone, SET_NAME, SET_PATH, type PoolTone } from '../components/DailyBits'
import { Button, Chevron, Segmented, TopBar } from '../components/ui'
import { GAMES, LEAGUES, POOL_SIZE, type BoardRef, type PoolSet } from '../daily/board'
import { getRecord } from '../daily/progress'
import type { DailyGame } from '../daily/types'
import type { League } from '../data/types'
import { store } from '../lib/storage'

const BLURB: Record<PoolSet, string> = {
  practice: 'Deep Cut and Roulette puzzles to play whenever you like. Same one for everyone, so each has its own leaderboard.',
  filmroom: 'The hard set: minutes, tackles, field goals, free throws and the old eras. Each puzzle has its own leaderboard.',
}
const UNIT: Record<DailyGame, string> = { deepcut: 'pts', roulette: 'off' }

/** One hue, light to strong, for how well a finished puzzle went; unplayed squares stay neutral. Dark mode takes stronger steps so "played" still reads against the empty squares. */
const FILL: Record<PoolTone, string> = {
  top10: 'bg-accent',
  half: 'bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))] dark:bg-[color-mix(in_srgb,var(--accent)_62%,var(--surface))]',
  played: 'bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))] dark:bg-[color-mix(in_srgb,var(--accent)_32%,var(--surface))]',
  started: 'bg-control ring-2 ring-accent ring-inset',
  none: 'bg-control',
}
const TEXT: Record<PoolTone, string> = { top10: 'text-white', half: 'text-ink', played: 'text-ink', started: 'text-ink', none: 'text-dim hover:text-ink' }
const LEGEND: [PoolTone, string][] = [
  ['top10', 'Top 10%'],
  ['half', 'Top half'],
  ['played', 'Played'],
  ['started', 'In progress'],
]

/** /practice and /film-room: pick a sport and a game, then play the next puzzle or any one from the grid. */
export default function PoolHub({ set }: { set: PoolSet }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const saved = store.get<{ league: League; game: DailyGame }>(`pool.${set}.tab`, { league: 'nba', game: 'deepcut' })
  const qLeague = params.get('league') ?? undefined
  const league: League = isLeague(qLeague) ? qLeague : saved.league
  const game: DailyGame = GAMES.includes(params.get('game') as DailyGame) ? (params.get('game') as DailyGame) : saved.game
  const pick = (next: { league?: League; game?: DailyGame }) => {
    const v = { league, game, ...next }
    store.set(`pool.${set}.tab`, v)
    setParams(v, { replace: true })
  }

  const size = POOL_SIZE[set]
  const refs: Extract<BoardRef, { kind: 'pool' }>[] = Array.from({ length: size }, (_, i) => ({ kind: 'pool', set, league, game, n: i + 1 }))
  const records = refs.map((r) => getRecord(r))
  const played = records.filter((r) => r.done).length
  const next = nextUnplayed(set, league, game)
  const nextStarted = next != null && records[next - 1].picks.length > 0
  const other: PoolSet = set === 'practice' ? 'filmroom' : 'practice'

  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 text-[30px] leading-tight">{SET_NAME[set]}</h1>
      <p className="mt-1.5 mb-5 text-dim">{BLURB[set]}</p>

      <div className="space-y-2">
        <Segmented label="Sport" value={league} onChange={(l) => pick({ league: l })} options={LEAGUES.map((l) => ({ value: l, label: LEAGUE_NAME[l] }))} />
        <Segmented label="Game" value={game} onChange={(g) => pick({ game: g })} options={GAMES.map((g) => ({ value: g, label: GAME_TITLE[g] }))} />
      </div>

      <div className="card mt-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[17px] font-semibold">
              {LEAGUE_NAME[league]} {GAME_TITLE[game]}
            </p>
            <p className="tabnum mt-0.5 text-[13px] text-dim">
              {played} of {size} played
            </p>
          </div>
          {next != null ? (
            <Button onClick={() => navigate(boardPath(refs[next - 1]))} className="shrink-0">
              {nextStarted ? 'Continue' : 'Play'} #{next}
            </Button>
          ) : (
            <span className="text-[15px] font-medium text-good">All done</span>
          )}
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-control" aria-hidden>
          <div className="h-full rounded-full bg-accent" style={{ width: `${(played / size) * 100}%` }} />
        </div>
      </div>

      <ol aria-label={`${SET_NAME[set]} puzzles`} className="mt-4 grid grid-cols-10 gap-1">
        {refs.map((r, i) => {
          const rec = records[i]
          const score = rec.serverScore ?? rec.score
          const tone = poolTone(rec, game)
          const state = rec.done ? `done, ${score} ${UNIT[game]}${tone === 'top10' ? ', top 10%' : tone === 'half' ? ', top half' : ''}` : rec.picks.length ? 'in progress' : 'not played'
          return (
            <li key={r.n}>
              <button
                onClick={() => navigate(boardPath(r))}
                aria-label={`Puzzle ${r.n}: ${state}${r.n === next ? ', up next' : ''}`}
                className={`tabnum grid aspect-square w-full place-items-center rounded-[7px] text-[12px] font-semibold transition active:scale-90 ${FILL[tone]} ${r.n === next && tone === 'none' ? 'text-ink ring-[1.5px] ring-ink ring-inset' : TEXT[tone]}`}
              >
                {r.n}
              </button>
            </li>
          )
        })}
      </ol>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-dim" aria-label="Key">
        {LEGEND.map(([t, label]) => (
          <li key={t} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-[3px] ${t === 'started' ? 'ring-[1.5px] ring-accent ring-inset' : FILL[t]}`} />
            {label}
          </li>
        ))}
      </ul>

      <button onClick={() => navigate(`${SET_PATH[other]}?league=${league}&game=${game}`)} className="card mt-6 flex w-full items-center gap-3 p-4 text-left transition hover:border-faint">
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold">{other === 'filmroom' ? 'Want it harder? Try Film Room' : 'Too hard? Try Practice'}</span>
          <span className="mt-0.5 block text-[13px] text-dim">{other === 'filmroom' ? 'Obscure stats and old eras.' : 'The stats people know.'}</span>
        </span>
        <Chevron className="shrink-0 text-faint" />
      </button>
    </div>
  )
}
