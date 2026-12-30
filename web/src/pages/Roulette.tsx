import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Handoff, RankReveal, SpinReels } from '../components/Moments'
import { Avatar, TeamChip } from '../components/PlayerBits'
import { PlayerSearch } from '../components/PlayerSearch'
import { defaultRoster, PlayersSetup } from '../components/PlayersSetup'
import { Scorecard } from '../components/Scorecard'
import { BASIS_OPTIONS, ChoiceRow, LeagueSwitch, SeasonsRow, seasonsLabel, StatRow, statName, SummaryCard, U } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { BottomBar, Button, Dot, ErrorBox, ListGroup, Spinner, TopBar } from '../components/ui'
import { loadSeason } from '../data/loader'
import { buildRanking, type Ranking } from '../data/rankings'
import { formatValue, isStat, statDef, STATS, statTitle, type Basis } from '../data/stats'
import type { League, PlayerInfo } from '../data/types'
import { useLeague, type LeagueData } from '../data/useLeague'
import { hashString, makeRng, randomSeed } from '../engine/rng'
import { finishRound, initRoulette, pickTarget, RANK_POOLS, ROUND_RANGE, roundKey, rouletteStandings, startRound, submitGuess, type RouletteState } from '../engine/roulette'
import type { GamePlayer } from '../engine/types'
import { rouletteTone, type ResultModel } from '../lib/results'
import { recordGame, store } from '../lib/storage'

export interface Setup {
  league: League
  from: number
  to: number
  stat: string
  basis: Basis
  pool: number
  rounds: number
}

export type Stage = 'spin' | 'handoff' | 'guess' | 'reveal'

export interface Game {
  setup: Setup
  state: RouletteState
  rankings: Record<string, Ranking>
  rng: number
  stage: Stage
}

/** Season/stat pairs available for a setup: each can be used once per game. */
export function combos(data: LeagueData, s: Setup): { season: number; stat: string }[] {
  const keys = new Set(STATS[s.league].map((d) => d.key))
  return data.meta.seasons
    .filter((m) => m.season >= s.from && m.season <= s.to)
    .flatMap((m) => (s.stat === 'random' ? m.stats.filter((k) => keys.has(k)) : m.stats.includes(s.stat) ? [s.stat] : []).map((stat) => ({ season: m.season, stat })))
}

const setupKey = (s: Setup) => `roulette.best.${hashString(JSON.stringify([s.league, s.from, s.to, s.stat, s.league === 'nba' ? s.basis : 'total', s.pool, s.rounds]))}`
export const basisOf = (s: Setup): Basis => (s.league === 'nba' ? s.basis : 'total')

/** played[round][player] costs from the game history. */
export const playedCosts = (s: RouletteState) => s.history.map((h) => s.players.map((_, i) => h.guesses[i]?.cost ?? h.round.max))

export default function RoulettePage() {
  const [setup, setSetup] = useState<Setup>(() => {
    const s = store.get<Setup>('roulette.setup', { league: 'nba', from: 0, to: 0, stat: 'random', basis: 'pergame', pool: 50, rounds: 5 })
    return s.stat === 'random' || isStat(s.league, s.stat) ? s : { ...s, stat: 'random' }
  })
  const [players, setPlayers] = useState<GamePlayer[]>(() => defaultRoster(2))
  const [game, setGame] = useState<Game | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const league = useLeague(setup.league)

  useEffect(() => {
    if (league.status !== 'ready') return
    const ss = league.data.meta.seasons
    const lo = ss[0].season
    const hi = ss[ss.length - 1].season
    if (!setup.from || setup.from < lo || setup.to > hi) setSetup((s) => ({ ...s, from: Math.max(lo, hi - 9), to: hi }))
  }, [league, setup.from, setup.to])
  useEffect(() => store.set('roulette.setup', setup), [setup])

  const nextRound = useCallback(async (g: Game, data: LeagueData): Promise<Game> => {
    const rng = makeRng(g.rng)
    const used = new Set(g.state.usedKeys)
    const pool = rng.shuffle(combos(data, g.setup).filter((c) => !used.has(roundKey(c.season, c.stat))))
    for (const c of pool.slice(0, 40)) {
      const season = await loadSeason(g.setup.league, c.season)
      const ranking = buildRanking(g.setup.league, c.stat, basisOf(g.setup), 'random', [season])
      const target = pickTarget(rng, ranking, g.setup.pool)
      if (target == null) continue
      const state = startRound(g.state, { season: c.season, stat: c.stat, target, max: g.setup.pool })
      return { ...g, state, rankings: { ...g.rankings, [roundKey(c.season, c.stat)]: ranking }, rng: rng.state(), stage: 'spin' }
    }
    return { ...g, state: { ...g.state, phase: 'over', totalRounds: g.state.history.length }, rng: rng.state() }
  }, [])

  const start = async (data: LeagueData) => {
    setBusy(true)
    setErr(null)
    try {
      const n = Math.min(setup.rounds, combos(data, setup).length)
      const g: Game = { setup, state: initRoulette(players, n, setup.pool), rankings: {}, rng: randomSeed(), stage: 'spin' }
      setGame(await nextRound(g, data))
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  if (league.status === 'error') return <ErrorBox error={league.error} />
  if (league.status === 'loading') return <Spinner />
  const data = league.data
  if (game) return <RoulettePlay game={game} data={data} setGame={setGame} nextRound={nextRound} onSetup={() => setGame(null)} onAgain={() => start(data)} />

  const meta = data.meta
  const available = combos(data, setup).length
  const range = seasonsLabel(meta, setup.from, setup.to)
  const seasonWords = setup.from === setup.to ? `${range} only` : /^Last/.test(range) ? `the ${range.toLowerCase()}` : /^\d{4}s$/.test(range) ? `the ${range}` : range
  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 mb-4 text-[30px]">Rank Roulette</h1>
      <div className="space-y-5">
        <LeagueSwitch value={setup.league} onChange={(l) => setSetup((s) => ({ ...s, league: l, stat: 'random', from: 0, to: 0 }))} />
        <SummaryCard
          text={
            <>
              <U>{setup.rounds}</U> <U>{meta.name}</U> rounds. Each one spins a season from <U>{seasonWords}</U> and a rank from <U>1 to {setup.pool}</U>, in{' '}
              <U>{setup.stat === 'random' ? 'any stat' : statName(setup.league, setup.stat, basisOf(setup)).toLowerCase()}</U>.
            </>
          }
          notes={['You score how far off you are', `Worst miss costs ${setup.pool}`, 'Lowest total wins']}
        />
        <ListGroup label="Challenge" footer={available < setup.rounds ? `Only ${available} season and stat pairs fit these settings, so the game will be ${available} rounds.` : undefined}>
          <ChoiceRow label="Rounds" value={setup.rounds} onChange={(rounds) => setSetup((s) => ({ ...s, rounds }))} options={Array.from({ length: ROUND_RANGE[1] - ROUND_RANGE[0] + 1 }, (_, i) => ({ value: i + ROUND_RANGE[0], label: String(i + ROUND_RANGE[0]) }))} />
          <SeasonsRow meta={meta} from={setup.from} to={setup.to} onChange={(from, to) => setSetup((s) => ({ ...s, from, to }))} />
          <StatRow meta={meta} from={setup.from} to={setup.to} value={setup.stat} basis={basisOf(setup)} label="Stats" anyLabel="Any stat" onChange={(stat) => setSetup((s) => ({ ...s, stat }))} />
          <ChoiceRow label="Rank range" value={setup.pool} onChange={(pool) => setSetup((s) => ({ ...s, pool }))} options={RANK_POOLS.map((p) => ({ value: p, label: `1–${p}` }))} />
        </ListGroup>
        {setup.league === 'nba' && (
          <ListGroup label="Scoring">
            <ChoiceRow label="Count" value={setup.basis} onChange={(b) => setSetup((s) => ({ ...s, basis: b }))} options={BASIS_OPTIONS} />
          </ListGroup>
        )}
        <PlayersSetup players={players} onChange={setPlayers} />
        {err != null && <ErrorBox error={err} />}
      </div>
      <BottomBar>
        <Button size="lg" className="w-full justify-between" disabled={busy || available === 0} onClick={() => start(data)}>
          <span>{busy ? 'Spinning up…' : 'Start'}</span>
          <span className="text-sm font-normal opacity-60">{players.length === 1 ? 'Solo · beat your best' : `${players.length} players · pass the phone`}</span>
        </Button>
      </BottomBar>
    </div>
  )
}

export function RoundProgress({ state }: { state: RouletteState }) {
  const now = state.history.length
  return (
    <span className="flex items-center gap-2">
      Round {Math.min(now + 1, state.totalRounds)} of {state.totalRounds}
      <span aria-hidden className="flex gap-[3px]">
        {Array.from({ length: state.totalRounds }, (_, i) => (
          <span key={i} className={`h-1 w-3 rounded-full ${i < now ? 'bg-ink' : i === now ? 'bg-accent' : 'bg-control'}`} />
        ))}
      </span>
    </span>
  )
}

/** The play screen. The daily wraps it, passing its own rounds, results and back button. */
export function RoulettePlay({
  game,
  data,
  setGame,
  nextRound,
  onSetup,
  onAgain,
  confirmLeave = true,
  renderResults,
}: {
  game: Game
  data: LeagueData
  setGame: (g: Game) => void
  nextRound: (g: Game, d: LeagueData) => Promise<Game>
  onSetup: () => void
  onAgain: () => void
  confirmLeave?: boolean
  renderResults?: (g: Game) => ReactNode
}) {
  const { state, setup } = game
  const [spun, setSpun] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const solo = state.players.length === 1
  const cur = state.current
  const round = cur?.round
  const ranking = round ? game.rankings[roundKey(round.season, round.stat)] : undefined
  const seasonLabel = round ? (data.meta.seasons.find((s) => s.season === round.season)?.label ?? '') : ''
  const basis = basisOf(setup)
  const title = round ? statTitle(setup.league, round.stat, basis) : ''
  const rangeLabels = data.meta.seasons.filter((m) => m.season >= setup.from && m.season <= setup.to).map((m) => m.label)
  const onSpun = useCallback(() => setSpun(true), [])
  useEffect(() => setSpun(false), [round?.season, round?.stat])
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [game.stage, state.history.length])

  if (state.phase === 'over') return renderResults?.(game) ?? <RouletteResults game={game} data={data} onAgain={onAgain} onSetup={onSetup} />
  if (!cur || !round || !ranking) return <Spinner />

  const guesser = state.players[cur.order[Math.min(cur.turn, cur.order.length - 1)]]
  const first = state.players[cur.order[0]]
  const top = <TopBar back={() => (!confirmLeave || confirm('Leave this game?')) && onSetup()} backLabel="Leave game" right={<RoundProgress state={state} />} />

  const onPick = (p: PlayerInfo) => {
    const r = submitGuess(state, p.id, ranking.explain(p.id))
    if (r.error === 'taken') {
      setNotice(`${p.n} was already named this round. Pick someone else.`)
      return
    }
    setNotice(null)
    setGame({ ...game, state: r.state, stage: r.state.phase === 'reveal' ? 'reveal' : solo ? 'guess' : 'handoff' })
  }

  return (
    <div>
      {top}
      <AnimatePresence>
        {game.stage === 'handoff' && (
          <Handoff
            player={guesser}
            onReady={() => setGame({ ...game, stage: 'guess' })}
            note={
              <>
                Who finished <b className="text-ink">#{round.target}</b> in {title.toLowerCase()}, {seasonLabel}? Keep your pick to yourself.
              </>
            }
          />
        )}
      </AnimatePresence>

      {game.stage === 'spin' && (
        <div>
          <h1 className="title mt-2 text-[28px] leading-tight">{title}</h1>
          <p className="mt-1 mb-4 text-sm text-dim">
            {data.meta.name} · {rangeLabels.length > 1 ? `${rangeLabels[0]} to ${rangeLabels[rangeLabels.length - 1]}` : seasonLabel} · ranks 1–{state.pool}
          </p>
          <SpinReels seasons={rangeLabels} season={seasonLabel} rank={round.target} max={state.pool} onDone={onSpun} />
          <motion.div animate={{ opacity: spun ? 1 : 0.25 }}>
            <p className="mt-4 text-xl leading-snug font-medium tracking-[-0.01em]">
              Who finished #{round.target} in {title.toLowerCase()} in {seasonLabel}?
            </p>
            {!solo && <p className="mt-1 text-sm text-dim">{first.name} guesses first this round. Picks stay hidden until everyone’s in.</p>}
          </motion.div>
          <div className="mt-6">
            <h2 className="label mb-2 ml-1">Scorecard</h2>
            <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} />
          </div>
          <BottomBar>
            <Button size="lg" className="w-full" disabled={!spun} onClick={() => setGame({ ...game, stage: solo ? 'guess' : 'handoff' })}>
              {solo ? 'Make your pick' : `Pass to ${first.name}`}
            </Button>
          </BottomBar>
        </div>
      )}

      {game.stage === 'guess' && (
        <div className="space-y-4">
          <div className="mt-2 rounded-2xl bg-fill p-4">
            <p className="text-sm text-dim">
              {title} · {seasonLabel}
            </p>
            <p className="mt-1 text-xl font-medium">
              Who finished <span className="tabnum font-semibold">#{round.target}</span>?
            </p>
          </div>
          <p className="flex items-center gap-2 text-[15px] font-medium">
            <Dot color={guesser.color} />
            {solo ? 'Your pick' : `${guesser.name}’s pick`}
          </p>
          <PlayerSearch
            league={setup.league}
            index={data.index}
            dupNames={data.dupNames}
            onPick={onPick}
            accent={guesser.color}
            isTaken={(id) => cur.guesses.some((g) => g?.id === id)}
            boost={(p) => (p.f <= round.season && p.t >= round.season ? 3 : 0)}
          />
          {notice && <p className="text-sm text-dim">{notice}</p>}
        </div>
      )}

      {game.stage === 'reveal' && (
        <Reveal game={game} data={data} ranking={ranking} title={title} seasonLabel={seasonLabel}>
          <Button
            size="lg"
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const after = finishRound(state)
              const g = { ...game, state: after }
              setGame(after.phase === 'over' ? g : await nextRound(g, data))
              setBusy(false)
            }}
          >
            {state.history.length + 1 >= state.totalRounds ? 'See final scores' : 'Next round'}
          </Button>
        </Reveal>
      )}
    </div>
  )
}

export function Reveal({ game, data, ranking, title, seasonLabel, children }: { game: Game; data: LeagueData; ranking: Ranking; title: string; seasonLabel: string; children: React.ReactNode }) {
  const state = game.state
  const cur = state.current!
  const round = cur.round
  const [shown, setShown] = useState(0)
  const answers = ranking.entries.filter((e) => e.rank === round.target)
  const done = shown >= cur.order.length
  useEffect(() => {
    if (done) return
    const t = setTimeout(() => setShown((s) => s + 1), shown === 0 ? 300 : 1000)
    return () => clearTimeout(t)
  }, [shown, done])
  const fmt = (v: number | null) => (v == null ? '—' : formatValue(v, game.setup.league, ranking.basis))
  const short = statDef(game.setup.league, round.stat).short + (ranking.basis === 'pergame' ? '/G' : '')
  const pending = state.players.map((_, i) => (done || cur.order.indexOf(i) < shown ? (cur.guesses[i]?.cost ?? round.max) : null))

  return (
    <div className="space-y-4">
      <div className="mt-2">
        <p className="text-sm text-dim">
          {title} · {seasonLabel}
        </p>
        <p className="title text-[28px]">#{round.target}</p>
      </div>
      <ul className="card divide-y divide-line-soft overflow-hidden">
        {cur.order.map((pi, k) => {
          const g = cur.guesses[pi]
          const pl = state.players[pi]
          const info = g ? data.players.get(g.id) : undefined
          return (
            <li key={pi} className="flex min-h-16 items-center gap-3 px-3.5 py-2.5">
              {k < shown && g ? (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex w-full items-center gap-3">
                  {info && <Avatar league={game.setup.league} player={info} size={36} />}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[13px] text-dim">
                      <Dot color={pl.color} />
                      {pl.name}
                    </p>
                    <p className="truncate font-medium">{info?.n}</p>
                    <p className="text-[13px] text-dim">
                      {g.kind === 'ranked' ? `${fmt(g.value)} ${short}` : g.kind === 'unqualified' ? `Didn’t qualify (${fmt(g.value)})` : 'No stats that season'}
                    </p>
                  </div>
                  <div className="text-right">
                    {g.rank != null ? <RankReveal rank={g.rank} className="block text-xl font-semibold" /> : <span className="block text-xl font-semibold text-dim">DNQ</span>}
                    <span className={`tabnum text-sm font-medium ${g.cost === 0 ? 'text-good' : g.cost >= round.max ? 'text-bad' : 'text-dim'}`}>{g.cost === 0 ? 'Exact' : `+${g.cost}`}</span>
                  </div>
                </motion.div>
              ) : k < shown ? (
                // online: the host opened the round before this player picked
                <span className="flex w-full items-center justify-between gap-1.5 text-[15px] text-dim">
                  <span className="flex items-center gap-1.5">
                    <Dot color={pl.color} />
                    {pl.name} · no pick
                  </span>
                  <span className="tabnum text-sm font-medium text-bad">+{round.max}</span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-[15px] text-dim">
                  <Dot color={pl.color} />
                  {pl.name}’s pick…
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {done && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-fill p-4">
          <p className="label mb-2">{answers.length > 1 ? 'The answers (tied)' : 'The answer'}</p>
          <div className="space-y-2">
            {answers.map((a) => {
              const p = data.players.get(a.id)
              return (
                p && (
                  <div key={a.id} className="flex items-center gap-3">
                    <Avatar league={game.setup.league} player={p} size={40} />
                    <div>
                      <p className="font-semibold">{p.n}</p>
                      <p className="flex items-center gap-2 text-sm text-dim">
                        <TeamChip league={game.setup.league} abbr={a.team} />
                        {fmt(a.value)} {short}
                      </p>
                    </div>
                  </div>
                )
              )
            })}
          </div>
        </motion.div>
      )}
      <div>
        <h2 className="label mb-2 ml-1">Scorecard</h2>
        <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} pending={pending} />
      </div>
      {done && <BottomBar>{children}</BottomBar>}
    </div>
  )
}

function RouletteResults({ game, data, onAgain, onSetup }: { game: Game; data: LeagueData; onAgain: () => void; onSetup: () => void }) {
  const { state, setup } = game
  const order = rouletteStandings(state)
  const solo = state.players.length === 1
  const key = setupKey(setup)
  const [best] = useState(() => store.get<number | null>(key, null))
  const isBest = solo && (best == null || state.totals[0] < best)
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    saved.current = true
    if (isBest) store.set(key, state.totals[0])
    recordGame({ game: 'roulette', summary: `${setup.league.toUpperCase()} · ${state.totalRounds} rounds`, winner: solo ? `${state.totals[0]} off` : `${order[0].name}, ${order[0].total} off` })
  }, [isBest, key, state, setup, order, solo])

  const basis = basisOf(setup)
  const model: ResultModel = {
    game: 'Rank Roulette',
    context: `${setup.league.toUpperCase()} · ranks 1–${state.pool} · ${state.totalRounds} rounds`,
    headline: solo ? `${state.totals[0]} off` : `${order[0].name} wins`,
    rows: order.map((p) => ({
      name: p.name,
      color: p.color,
      score: `${p.total} off`,
      cells: state.history.map((h) => {
        const cost = h.guesses[p.index]?.cost ?? h.round.max
        return { value: String(cost), tone: rouletteTone(cost, h.round.max) }
      }),
    })),
    legend: [
      { tone: 'good', text: 'Exact' },
      { tone: 'none', text: 'Ranks off' },
      { tone: 'miss', text: 'Max miss' },
    ],
  }
  const seasonLabel = (n: number) => data.meta.seasons.find((s) => s.season === n)?.label

  return (
    <div className="space-y-5">
      <TopBar back={onSetup} backLabel="Back to setup" right="Final" />
      <div>
        <h1 className="title text-[30px] leading-tight">{solo ? (isBest ? 'New personal best' : `${state.totals[0]} off`) : `${order[0].name} wins`}</h1>
        <p className="mt-1 text-dim">
          {solo
            ? best != null && !isBest
              ? `Your best for this setup is ${best}.`
              : `${state.totals[0]} total across ${state.totalRounds} rounds.`
            : `${order[0].total} total, ${order.length > 1 ? `${order[1].total - order[0].total} ahead of ${order[1].name}` : ''}.`}
        </p>
      </div>
      <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} />
      <ListGroup label="Rounds">
        {state.history.map((h, r) => (
          <div key={r} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[15px]">
            <span className="tabnum w-4 text-sm text-dim">{r + 1}</span>
            <span className="flex-1">
              #{h.round.target} in {statTitle(setup.league, h.round.stat, basis).toLowerCase()}, {seasonLabel(h.round.season)}
            </span>
          </div>
        ))}
      </ListGroup>
      <ShareCard model={model} />
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" onClick={onAgain}>
          Play again
        </Button>
        <Button size="lg" variant="secondary" onClick={onSetup}>
          Change setup
        </Button>
      </div>
    </div>
  )
}
