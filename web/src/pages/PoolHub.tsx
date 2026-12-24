import { useNavigate, useSearchParams } from 'react-router-dom'
import { boardPath, GAME_TITLE, isLeague, LEAGUE_NAME, nextUnplayed, SET_NAME, SET_PATH } from '../components/DailyBits'
import { Button, Segmented, TopBar } from '../components/ui'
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

      <div className="card mt-4 flex items-center justify-between gap-3 p-4">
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

      <ol aria-label={`${SET_NAME[set]} puzzles`} className="mt-4 grid grid-cols-6 gap-1.5 sm:grid-cols-8">
        {refs.map((r, i) => {
          const rec = records[i]
          const score = rec.serverScore ?? rec.score
          const state = rec.done ? `done, ${score} ${UNIT[game]}` : rec.picks.length ? 'in progress' : 'not played'
          return (
            <li key={r.n}>
              <button
                onClick={() => navigate(boardPath(r))}
                aria-label={`Puzzle ${r.n}: ${state}`}
                className={`flex aspect-square w-full flex-col items-center justify-center rounded-xl text-[15px] leading-none font-semibold transition active:scale-95 ${
                  rec.done ? 'bg-ink text-inverse' : rec.picks.length ? 'bg-control ring-2 ring-accent ring-inset' : 'bg-control text-dim hover:text-ink'
                }`}
              >
                <span className="tabnum">{r.n}</span>
                {rec.done && score != null && <span className="tabnum mt-1 text-[10px] font-medium opacity-70">{score}</span>}
              </button>
            </li>
          )
        })}
      </ol>
      <p className="mt-3 text-[13px] text-dim">Filled squares are done, with your score ({UNIT[game]}).</p>

      <button onClick={() => navigate(`${SET_PATH[other]}?league=${league}&game=${game}`)} className="card mt-6 flex w-full items-center justify-between p-4 text-left transition hover:border-faint">
        <span>
          <span className="block text-[17px] font-semibold">{other === 'filmroom' ? 'Want it harder?' : 'Too hard?'}</span>
          <span className="mt-0.5 block text-[13px] text-dim">{other === 'filmroom' ? 'Film Room has the obscure stats and old eras.' : 'Practice sticks to the stats people know.'}</span>
        </span>
        <span className="shrink-0 text-[15px] font-medium">{SET_NAME[other]} →</span>
      </button>
    </div>
  )
}
