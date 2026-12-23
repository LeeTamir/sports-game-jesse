import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DAILY_NAME, DailyFooter, DailyIntro, PuzzleGate, useDailyRecord, usePuzzle, YOU } from '../components/DailyBits'
import { DailyStanding } from '../components/DailyStanding'
import { Avatar } from '../components/PlayerBits'
import { Scorecard } from '../components/Scorecard'
import { ShareCard } from '../components/ShareCard'
import { ErrorBox, ListGroup, Spinner, TopBar } from '../components/ui'
import { frozenRanking } from '../daily/frozen'
import type { DailyRecord } from '../daily/progress'
import { HIGHER_IS_BETTER, type DailyPuzzle } from '../daily/types'
import { useStanding } from '../daily/useStanding'
import { loadSeason } from '../data/loader'
import { buildRanking } from '../data/rankings'
import { statTitle } from '../data/stats'
import { useLeague, type LeagueData } from '../data/useLeague'
import { finishRound, initRoulette, roundKey, startRound, submitGuess, type RouletteState } from '../engine/roulette'
import { recordGame } from '../lib/storage'
import { rouletteTone, type ResultModel } from '../lib/results'
import { playedCosts, RoulettePlay, type Game } from './Roulette'

export default function DailyRoulettePage() {
  const { date, puzzle } = usePuzzle()
  return <PuzzleGate puzzle={puzzle}>{(p) => <Daily puzzle={p} date={date} />}</PuzzleGate>
}

/** One pick per round: the finished rounds, plus the current round's pick once it's in. */
const picksOf = (s: RouletteState) => [...s.history.map((h) => h.guesses[0]?.id ?? null), ...(s.current?.guesses[0] ? [s.current.guesses[0].id] : [])]

function Daily({ puzzle, date }: { puzzle: DailyPuzzle; date: string }) {
  const rl = puzzle.roulette
  const league = useLeague(rl.league)
  const [record, setRecord] = useDailyRecord('roulette', date)
  const [game, setGame] = useState<Game | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const navigate = useNavigate()

  /** Starts the next of today's fixed rounds, judged by its frozen key. */
  const nextRound = useCallback(
    async (g: Game): Promise<Game> => {
      const r = rl.rounds[g.state.history.length]
      const live = buildRanking(rl.league, r.stat, rl.basis, 'random', [await loadSeason(rl.league, r.season)])
      const ranking = frozenRanking(live, r.entries, r.target + r.max)
      const state = startRound(g.state, { season: r.season, stat: r.stat, target: r.target, max: r.max })
      return { ...g, state, rankings: { ...g.rankings, [roundKey(r.season, r.stat)]: ranking }, stage: 'spin' }
    },
    [rl],
  )

  /** Replays saved picks, so a reload lands on the next unplayed round. */
  const open = async () => {
    setBusy(true)
    try {
      let g: Game = {
        setup: { league: rl.league, from: rl.from, to: rl.to, stat: 'random', basis: rl.basis, pool: rl.pool, rounds: rl.rounds.length },
        state: initRoulette(YOU, rl.rounds.length, rl.pool),
        rankings: {},
        rng: 0,
        stage: 'spin',
      }
      for (const id of record.picks) {
        g = await nextRound(g)
        const r = g.state.current!.round
        const ranking = g.rankings[roundKey(r.season, r.stat)]
        g = { ...g, state: finishRound(submitGuess(g.state, id ?? '', ranking.explain(id ?? '')).state) }
      }
      if (g.state.phase !== 'over') g = await nextRound(g)
      setGame(g)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  const resumed = useRef(false)
  useEffect(() => {
    if (league.status === 'ready' && !resumed.current && (record.picks.length || record.done)) {
      resumed.current = true
      open()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league.status])

  // save every pick as it's made; the run is done once the last round is closed
  useEffect(() => {
    if (!game) return
    const done = game.state.phase === 'over'
    setRecord((r) => (r.done ? r : { ...r, picks: picksOf(game.state), done, score: done ? game.state.totals[0] : undefined }))
  }, [game, setRecord])

  if (league.status === 'error') return <ErrorBox error={league.error} />
  if (league.status === 'loading' || (busy && !game) || (!game && (record.picks.length || record.done) && !err)) return <Spinner />
  const data = league.data

  if (game)
    return (
      <RoulettePlay
        game={game}
        data={data}
        setGame={setGame}
        nextRound={nextRound}
        onSetup={() => navigate('/')}
        onAgain={() => {}}
        confirmLeave={false}
        renderResults={(g) => <Results game={g} data={data} puzzle={puzzle} date={date} record={record} setRecord={setRecord} />}
      />
    )

  const first = data.meta.seasons.find((s) => s.season === rl.from)?.label
  const last = data.meta.seasons.find((s) => s.season === rl.to)?.label
  return (
    <>
      <DailyIntro
        game="roulette"
        puzzle={puzzle}
        date={date}
        title="Rank Roulette"
        busy={busy}
        onStart={open}
        summary={
          <>
            {rl.rounds.length} {data.meta.name} rounds. Each one spins a season from {first} to {last} and a rank from 1 to {rl.pool}, in any stat.
          </>
        }
        notes={['You score how far off you are', `Worst miss costs ${rl.pool}`, 'Lower is better']}
      />
      {err != null && <ErrorBox error={err} />}
    </>
  )
}

function Results({
  game,
  data,
  puzzle,
  date,
  record,
  setRecord,
}: {
  game: Game
  data: LeagueData
  puzzle: DailyPuzzle
  date: string
  record: DailyRecord
  setRecord: (f: (r: DailyRecord) => DailyRecord) => void
}) {
  const onRecord = useCallback((r: DailyRecord) => setRecord(() => r), [setRecord])
  const standing = useStanding('roulette', date, record, onRecord)
  const { state, setup } = game
  const total = state.totals[0]
  const top = standing.status === 'ready' && standing.standing.n >= 20 && standing.standing.top <= 50 ? standing.standing.top : null
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    saved.current = true
    recordGame({ game: 'roulette', summary: `${DAILY_NAME.roulette} #${puzzle.number}`, winner: `${total} off` })
  }, [puzzle.number, total])

  const model = useMemo<ResultModel>(
    () => ({
      game: `${DAILY_NAME.roulette} #${puzzle.number}`,
      context: `${setup.league.toUpperCase()} · ranks 1–${state.pool} · ${state.totalRounds} rounds`,
      headline: `${total} off${top ? ` · Top ${top}%` : ''}`,
      rows: [
        {
          name: 'You',
          color: YOU[0].color,
          score: `${total} off`,
          cells: state.history.map((h) => {
            const cost = h.guesses[0]?.cost ?? h.round.max
            return { value: String(cost), tone: rouletteTone(cost, h.round.max) }
          }),
        },
      ],
      legend: [
        { tone: 'good', text: 'Exact' },
        { tone: 'none', text: 'Ranks off' },
        { tone: 'miss', text: 'Max miss' },
      ],
    }),
    [state, setup.league, total, top, puzzle.number],
  )
  const seasonLabel = (n: number) => data.meta.seasons.find((s) => s.season === n)?.label

  return (
    <div className="space-y-5">
      <TopBar back="/" backLabel="Back to games" right="Final" />
      <div>
        <p className="text-sm font-medium text-accent">
          {DAILY_NAME.roulette} #{puzzle.number}
        </p>
        <h1 className="title mt-0.5 text-[30px] leading-tight">{total} off</h1>
        <p className="mt-1 text-dim">
          {state.history.filter((h) => h.guesses[0]?.cost === 0).length} exact across {state.totalRounds} rounds. Lower is better.
        </p>
      </div>
      <DailyStanding state={standing} higherIsBetter={HIGHER_IS_BETTER.roulette} unit="off" />
      <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} />
      <ListGroup label="The answers">
        {state.history.map((h, r) => {
          const round = puzzle.roulette.rounds[r]
          const answer = round.entries.find((e) => e.rank === round.target)
          const p = answer ? data.players.get(answer.id) : undefined
          const mine = h.guesses[0] ? data.players.get(h.guesses[0].id) : undefined
          return (
            <div key={r} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
              {p ? <Avatar league={setup.league} player={p} size={34} /> : <span className="size-[34px]" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">
                  #{h.round.target} {p?.n}
                </p>
                <p className="truncate text-[13px] text-dim">
                  {statTitle(setup.league, h.round.stat, setup.basis)}, {seasonLabel(h.round.season)}
                  {mine && mine.id !== p?.id ? ` · you: ${mine.n}` : ''}
                </p>
              </div>
              <span className={`tabnum text-sm font-semibold ${h.guesses[0]?.cost === 0 ? 'text-good' : 'text-dim'}`}>{h.guesses[0]?.cost === 0 ? 'Exact' : `+${h.guesses[0]?.cost ?? h.round.max}`}</span>
            </div>
          )
        })}
      </ListGroup>
      <ShareCard model={model} />
      <DailyFooter game="roulette" date={date} />
    </div>
  )
}
