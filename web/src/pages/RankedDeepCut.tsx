import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { boardName, RankedFooter, RankedIntro, useRecord, YOU } from '../components/DailyBits'
import { DailyStanding, standingScope } from '../components/DailyStanding'
import { seasonsPhrase, statName } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { ErrorBox, Spinner } from '../components/ui'
import { frozenRanking } from '../daily/frozen'
import type { DailyRecord } from '../daily/progress'
import type { BoardRef } from '../daily/board'
import { HIGHER_IS_BETTER, type DailyDeepCut } from '../daily/types'
import { useStanding } from '../daily/useStanding'
import { loadSeasons } from '../data/loader'
import { buildRanking, seasonRangeLabel } from '../data/rankings'
import { statTitle } from '../data/stats'
import { useLeague, type LeagueData } from '../data/useLeague'
import { forfeitDeepCut, guessDeepCut, initDeepCut, STRIKES } from '../engine/deepcut'
import { deepCutTone, type ResultModel } from '../lib/results'
import { DeepCutPlay, type Game } from './DeepCut'

/**
 * A ranked Deep Cut: one of the dailies or a practice puzzle. The list is the puzzle's frozen key;
 * the score goes to its board's leaderboard (live false: a past daily, compared but not posted).
 * Mount one per board (key it by board id).
 */
export function RankedDeepCut({ board, dc, live, back }: { board: BoardRef; dc: DailyDeepCut; live: boolean; back: string }) {
  const league = useLeague(dc.league)
  const [record, setRecord] = useRecord(board)
  const [game, setGame] = useState<Game | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const navigate = useNavigate()

  /** Builds the game from the frozen key and replays any saved picks, so a reload resumes the run. */
  const open = async (data: LeagueData) => {
    setBusy(true)
    try {
      const metas = data.meta.seasons.filter((s) => s.season >= dc.from && s.season <= dc.to && s.stats.includes(dc.stat))
      const live = buildRanking(dc.league, dc.stat, dc.basis, dc.mode, await loadSeasons(dc.league, metas.map((m) => m.season)))
      const ranking = frozenRanking(live, dc.entries, dc.depth)
      let state = initDeepCut(YOU, ranking, dc.depth)
      for (const id of record.picks) state = id ? guessDeepCut(state, id, ranking.explain(id)).state : forfeitDeepCut(state)
      const how = ranking.seasons.length > 1 ? (dc.basis === 'pergame' ? ' · average' : ' · combined') : ''
      setGame({
        setup: { league: dc.league, from: dc.from, to: dc.to, stat: dc.stat, basis: dc.basis, mode: dc.mode, depth: dc.depth, showValues: false },
        ranking,
        title: statTitle(dc.league, dc.stat, dc.basis),
        rangeLabel: seasonRangeLabel(data.meta.seasons, ranking.seasons) + how,
        state,
      })
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  // already started (or finished) today: go straight back in
  const resumed = useRef(false)
  useEffect(() => {
    if (league.status === 'ready' && !resumed.current && (record.picks.length || record.done)) {
      resumed.current = true
      open(league.data)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league.status])

  // save every pick as it happens
  useEffect(() => {
    if (!game) return
    const picks = game.state.log.map((g) => g.id)
    const done = game.state.over
    setRecord((r) => (r.done ? r : { ...r, picks, done, score: done ? game.state.scores[0] : undefined }))
  }, [game, setRecord])

  if (league.status === 'error') return <ErrorBox error={league.error} />
  if (league.status === 'loading' || (busy && !game) || (!game && (record.picks.length || record.done) && !err)) return <Spinner />
  const data = league.data

  if (game)
    return (
      <DeepCutPlay
        game={game}
        data={data}
        onChange={setGame}
        onAgain={() => {}}
        onSetup={() => navigate(back)}
        backLabel="Back"
        renderResults={(g) => <Results game={g} board={board} live={live} record={record} setRecord={setRecord} />}
      />
    )

  const basis = dc.basis
  return (
    <>
      <RankedIntro
        board={board}
        live={live}
        back={back}
        title="Deep Cut 50"
        busy={busy}
        onStart={() => open(data)}
        summary={
          <>
            Name the top {dc.depth} {data.meta.name} players in {statName(dc.league, dc.stat, basis).toLowerCase()} {seasonsPhrase(data.meta, dc.from, dc.to)}
            {dc.from !== dc.to && (basis === 'pergame' ? ', averaged' : ', added up')}.
          </>
        }
        notes={[`#1 scores 1 point, #${dc.depth} scores ${dc.depth}`, `${STRIKES} strikes and you’re out`, ...(basis === 'pergame' ? ['Must play 70% of games'] : [])]}
      />
      {err != null && <ErrorBox error={err} />}
    </>
  )
}

function Results({ game, board, live, record, setRecord }: { game: Game; board: BoardRef; live: boolean; record: DailyRecord; setRecord: (f: (r: DailyRecord) => DailyRecord) => void }) {
  const onRecord = useCallback((r: DailyRecord) => setRecord(() => r), [setRecord])
  const standing = useStanding(board, record, onRecord, live)
  const { state } = game
  const score = state.scores[0]
  const top = standing.status === 'ready' && standing.standing.n >= 20 && standing.standing.top <= 50 ? standing.standing.top : null
  const model = useMemo<ResultModel>(
    () => ({
      game: boardName(board),
      context: `${game.title} · ${game.rangeLabel}`,
      headline: `${score} points${top ? ` · Top ${top}%` : ''}`,
      rows: [
        {
          name: 'You',
          color: YOU[0].color,
          score: `${score} pts`,
          cells: state.log
            .filter((g) => g.result !== 'forfeit')
            .map((g) => (g.result === 'hit' ? { value: `#${g.rank}`, tone: deepCutTone(g.rank!, state.depth) } : { value: '×', tone: 'miss' as const })),
        },
      ],
      legend: [
        { tone: 'lo', text: 'Top third' },
        { tone: 'mid', text: 'Middle' },
        { tone: 'hi', text: 'Deep cut' },
        { tone: 'miss', text: 'Strike' },
      ],
    }),
    [state, score, top, board, game.title, game.rangeLabel],
  )
  const found = Object.keys(state.found).length
  return (
    <div className="mt-4 space-y-4">
      <div>
        <h2 className="title text-[28px] leading-tight">{score} points</h2>
        <p className="mt-0.5 text-dim">
          {found} of {state.list.length} found
        </p>
      </div>
      <DailyStanding state={standing} higherIsBetter={HIGHER_IS_BETTER.deepcut} unit="pts" scope={standingScope(board, live)} />
      <ShareCard model={model} />
      <RankedFooter board={board} />
    </div>
  )
}
