import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Flash, RankReveal } from '../components/Moments'
import { Avatar, TeamChip } from '../components/PlayerBits'
import { PlayerSearch } from '../components/PlayerSearch'
import { defaultRoster, PlayersSetup } from '../components/PlayersSetup'
import { availableStats, BASIS_OPTIONS, ChoiceRow, LeagueSwitch, MODE_OPTIONS, SeasonsRow, seasonsPhraseParts, StatRow, statName, SummaryCard, U } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { BottomBar, Button, Dot, ErrorBox, ListGroup, Spinner, TopBar } from '../components/ui'
import { loadSeasons } from '../data/loader'
import { buildRanking, seasonRangeLabel, seasonsWithStat, type Entry, type RangeMode, type Ranking } from '../data/rankings'
import { formatValue, isStat, statDef, statTitle, type Basis } from '../data/stats'
import type { League, PlayerInfo } from '../data/types'
import { useLeague, type LeagueData } from '../data/useLeague'
import { DEPTHS, forfeitDeepCut, guessDeepCut, initDeepCut, standings, STRIKES, type DeepCutGuess, type DeepCutState } from '../engine/deepcut'
import { makeRng, randomSeed } from '../engine/rng'
import type { GamePlayer } from '../engine/types'
import { deepCutTone, type ResultModel } from '../lib/results'
import { recordGame, store } from '../lib/storage'

export interface Setup {
  league: League
  from: number
  to: number
  stat: string
  basis: Basis
  mode: RangeMode
  depth: number
  showValues: boolean
}

/** "Passing TDs" -> "passing TDs", "3-Pointers Made" -> "3-pointers made": lower case, acronyms kept. */
export const lowerStat = (title: string) => title.split(' ').map((w) => (/[A-Z]{2}/.test(w) ? w : w.toLowerCase())).join(' ')

/** "2004-05" -> "2004-05 season"; "2000-01 – 2009-10 · combined" -> "2000-01 to 2009-10, combined". */
export function seasonLine(rangeLabel: string): string {
  const [range, how] = rangeLabel.split(' · ')
  const words: Record<string, string> = { combined: 'combined', average: 'per-game average', 'best season': 'best single season' }
  return how ? `${range.replace(' – ', ' to ')}, ${words[how] ?? how}` : `${range} season`
}

export interface Game {
  setup: Setup
  ranking: Ranking
  title: string
  rangeLabel: string
  state: DeepCutState
  last?: DeepCutGuess
}

export default function DeepCutPage() {
  const [setup, setSetup] = useState<Setup>(() => {
    const s = store.get<Setup>('deepcut.setup', { league: 'nba', from: 0, to: 0, stat: 'pts', basis: 'pergame', mode: 'sum', depth: 50, showValues: false })
    return s.stat === 'random' || isStat(s.league, s.stat) ? s : { ...s, stat: s.league === 'nba' ? 'pts' : 'rush_yds' }
  })
  const [players, setPlayers] = useState<GamePlayer[]>(() => defaultRoster(1))
  const [game, setGame] = useState<Game | null>(null)
  const [starting, setStarting] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const league = useLeague(setup.league)

  // default to the most recent complete season once metadata arrives
  useEffect(() => {
    if (league.status !== 'ready') return
    const ss = league.data.meta.seasons
    const lo = ss[0].season
    const hi = ss[ss.length - 1].season
    if (!setup.from || setup.from < lo || setup.to > hi) {
      const latestComplete = [...ss].reverse().find((s) => s.complete)?.season ?? hi
      setSetup((s) => ({ ...s, from: latestComplete, to: latestComplete }))
    }
  }, [league, setup.from, setup.to])
  useEffect(() => store.set('deepcut.setup', setup), [setup])

  const start = async (s: Setup, data: LeagueData) => {
    setStarting(true)
    setErr(null)
    try {
      const rng = makeRng(randomSeed())
      const stat = s.stat === 'random' ? rng.pick(availableStats(data.meta, s.from, s.to)) : s.stat
      let metas = seasonsWithStat(data.meta.seasons, s.from, s.to, stat)
      if (s.mode === 'random' && metas.length > 1) metas = [rng.pick(metas)]
      const seasons = await loadSeasons(s.league, metas.map((m) => m.season))
      const basis = s.league === 'nba' ? s.basis : 'total'
      const ranking = buildRanking(s.league, stat, basis, s.mode, seasons)
      const range = seasonRangeLabel(data.meta.seasons, ranking.seasons)
      const how = ranking.seasons.length > 1 ? (ranking.mode === 'best' ? ' · best season' : basis === 'pergame' ? ' · average' : ' · combined') : ''
      setGame({ setup: { ...s, stat }, ranking, title: statTitle(s.league, stat, basis), rangeLabel: range + how, state: initDeepCut(players, ranking, s.depth) })
    } catch (e) {
      setErr(e)
    } finally {
      setStarting(false)
    }
  }

  if (league.status === 'error') return <ErrorBox error={league.error} />
  if (league.status === 'loading') return <Spinner />
  const data = league.data

  if (game) return <DeepCutPlay game={game} data={data} onChange={setGame} onAgain={() => start(setup, data)} onSetup={() => setGame(null)} />

  const meta = data.meta
  const multi = setup.to > setup.from
  const basis: Basis = setup.league === 'nba' ? setup.basis : 'total'
  const statOk = setup.stat === 'random' || availableStats(meta, setup.from, setup.to).includes(setup.stat)
  const statWords = setup.stat === 'random' ? 'a surprise stat' : statName(setup.league, setup.stat, basis).toLowerCase()
  const [seasonLead, seasonValue] = seasonsPhraseParts(meta, setup.from, setup.to)
  const modeWords = multi ? (setup.mode === 'best' ? 'best single season' : setup.mode === 'random' ? 'one random season' : basis === 'pergame' ? 'averaged' : 'added up') : null
  const summary = (
    <>
      Name the <U>top {setup.depth}</U> <U>{meta.name}</U> players in <U>{statWords}</U> {seasonLead && `${seasonLead} `}
      <U>{seasonValue}</U>
      {modeWords && (
        <>
          , <U>{modeWords}</U>
        </>
      )}
      .
    </>
  )

  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 mb-4 text-[30px]">Deep Cut 50</h1>
      <div className="space-y-5">
        <LeagueSwitch value={setup.league} onChange={(l) => setSetup((s) => ({ ...s, league: l, stat: l === 'nba' ? 'pts' : 'rush_yds', from: 0, to: 0 }))} />
        <SummaryCard
          text={summary}
          notes={[`#1 scores 1 point, #${setup.depth} scores ${setup.depth}`, `${STRIKES} strikes and you’re out`, ...(basis === 'pergame' ? ['Must play 70% of games'] : [])]}
        />
        <ListGroup label="Challenge">
          <StatRow meta={meta} from={setup.from} to={setup.to} value={setup.stat} basis={basis} onChange={(stat) => setSetup((s) => ({ ...s, stat }))} />
          <SeasonsRow meta={meta} from={setup.from} to={setup.to} onChange={(from, to) => setSetup((s) => ({ ...s, from, to }))} />
          <ChoiceRow label="List length" value={setup.depth} onChange={(depth) => setSetup((s) => ({ ...s, depth }))} options={DEPTHS.map((d) => ({ value: d, label: `Top ${d}` }))} />
        </ListGroup>
        <ListGroup label="Scoring">
          {setup.league === 'nba' && <ChoiceRow label="Count" value={setup.basis} onChange={(b) => setSetup((s) => ({ ...s, basis: b }))} options={BASIS_OPTIONS} />}
          {multi && <ChoiceRow label="Across seasons" title="Ranking across several seasons" value={setup.mode} onChange={(mode) => setSetup((s) => ({ ...s, mode }))} options={MODE_OPTIONS(setup.league, basis)} />}
          <ChoiceRow
            label="Hints"
            value={setup.showValues ? 'on' : 'off'}
            onChange={(v) => setSetup((s) => ({ ...s, showValues: v === 'on' }))}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'Show stat values', note: 'Each empty slot shows the number to aim for' },
            ]}
          />
        </ListGroup>
        <PlayersSetup players={players} onChange={setPlayers} />
        {err != null && <ErrorBox error={err} />}
      </div>
      <BottomBar>
        <Button size="lg" className="w-full justify-between" disabled={starting || !statOk} onClick={() => start(setup, data)}>
          <span>{starting ? 'Building the list…' : 'Start'}</span>
          <span className="text-sm font-normal opacity-60">{players.length === 1 ? 'Solo' : `${players.length} players · pass the phone`}</span>
        </Button>
      </BottomBar>
    </div>
  )
}

/** The play screen. The daily wraps it, passing its own results and back button. */
export function DeepCutPlay({
  game,
  data,
  onChange,
  onAgain,
  onSetup,
  backLabel = 'Back to setup',
  renderResults,
  online,
}: {
  game: Game
  data: LeagueData
  onChange: (g: Game) => void
  onAgain: () => void
  onSetup: () => void
  backLabel?: string
  renderResults?: (g: Game) => ReactNode
  /** online play: moves go to the party instead of being applied here, and only on your turn */
  online?: { myTurn: boolean; banner: ReactNode; onPick: (p: PlayerInfo) => void; onForfeit: () => void }
}) {
  const { state, ranking, setup } = game
  const league = setup.league
  const basis = ranking.basis
  const short = statDef(league, ranking.stat).short + (league === 'nba' && basis === 'pergame' ? '/G' : '')
  const [notice, setNotice] = useState<string | null>(null)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())
  const recorded = useRef(false)
  const current = state.players[state.turn]
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [])

  const boost = useCallback((p: PlayerInfo) => (p.t >= Math.min(...ranking.seasons) && p.f <= Math.max(...ranking.seasons) ? 2 : 0), [ranking.seasons])

  const onPick = (p: PlayerInfo) => {
    const r = guessDeepCut(state, p.id, ranking.explain(p.id))
    if (r.error === 'already-named') {
      setNotice(`${p.n} has already been named.`)
      return
    }
    setNotice(null)
    onChange({ ...game, state: r.state, last: r.guess })
    if (r.guess?.result === 'hit') requestAnimationFrame(() => rowRefs.current.get(p.id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  useEffect(() => {
    if (state.over && !recorded.current) {
      recorded.current = true
      const top = standings(state)[0]
      recordGame({ game: 'deepcut', summary: `${game.title}, ${game.rangeLabel.split(' · ')[0]}`, winner: state.players.length > 1 ? `${top.name}, ${top.score}` : `${top.score} pts` })
    }
  }, [state, game.title, game.rangeLabel])

  const found = Object.keys(state.found).length
  return (
    <div>
      <TopBar back={onSetup} backLabel={backLabel} />
      <h1 className="title mt-1 text-[28px] leading-tight">
        {data.meta.name} top {state.depth} in {lowerStat(game.title)}
      </h1>
      <p className="mt-1 mb-4 text-[17px] text-dim">{seasonLine(game.rangeLabel)}</p>

      <Scoreboard state={state} />

      {!state.over ? (
        <div className="mt-3 space-y-3">
          {online?.banner}
          {(!online || online.myTurn) && (
            <PlayerSearch
              league={league}
              index={data.index}
              dupNames={data.dupNames}
              onPick={online ? online.onPick : onPick}
              isTaken={(id) => !!state.guessed[id]}
              boost={boost}
              accent={current.color}
              placeholder={online ? 'Your turn: name a player' : state.players.length > 1 ? `${current.name}, name a player` : 'Name a player'}
            />
          )}
          <LastGuess last={game.last} data={data} game={game} short={short} />
          {notice && <p className="text-sm text-dim">{notice}</p>}
          {(!online || online.myTurn) && (
            <button onClick={() => (online ? online.onForfeit() : onChange({ ...game, state: forfeitDeepCut(state), last: undefined }))} className="text-sm text-dim underline underline-offset-2">
              End {state.players.length > 1 && !online ? `${current.name}’s` : 'my'} run
            </button>
          )}
        </div>
      ) : (
        (renderResults?.(game) ?? <DeepCutResults game={game} onAgain={onAgain} onSetup={onSetup} />)
      )}

      <div className="mt-6 mb-2 flex items-center justify-between">
        <h2 className="label">{state.over ? 'The full list' : 'The list'}</h2>
        <span className="tabnum text-[13px] text-dim">
          {found} of {state.list.length} found
        </span>
      </div>
      <div aria-hidden className="mb-2 h-1 overflow-hidden rounded-full bg-control">
        <motion.div className="h-full bg-ink" initial={false} animate={{ width: `${(found / Math.max(1, state.list.length)) * 100}%` }} />
      </div>
      <ol className="card divide-y divide-line-soft overflow-hidden">
        {state.list.map((e, i) => (
          <LadderRow
            key={e.id}
            ref={(el) => {
              if (el) rowRefs.current.set(e.id, el)
            }}
            entry={e}
            tie={state.list[i - 1]?.rank === e.rank || state.list[i + 1]?.rank === e.rank}
            finder={state.found[e.id] != null ? state.players[state.found[e.id]] : undefined}
            reveal={state.over}
            showValue={setup.showValues}
            player={data.players.get(e.id)}
            league={league}
            value={formatValue(e.value, league, basis)}
            season={e.season && ranking.seasons.length > 1 ? data.meta.seasons.find((s) => s.season === e.season)?.label : undefined}
          />
        ))}
      </ol>
    </div>
  )
}

function Scoreboard({ state }: { state: DeepCutState }) {
  const cols = state.players.length === 1 ? 'grid-cols-1' : state.players.length === 2 || state.players.length === 4 ? 'grid-cols-2' : 'grid-cols-3'
  return (
    <div className={`grid gap-2 ${cols}`}>
      {state.players.map((p, i) => {
        const out = state.strikes[i] >= STRIKES
        const on = i === state.turn && !state.over
        return (
          <div key={i} className={`rounded-[14px] px-3 py-2.5 ${on ? 'border-[1.5px] border-ink bg-surface' : 'border border-line'} ${out ? 'opacity-45' : ''}`}>
            <div className="flex items-center justify-between text-sm font-medium">
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                <Dot color={p.color} />
                {p.name}
              </span>
              {on && state.players.length > 1 && <span className="text-xs text-dim">Up now</span>}
              {out && <span className="text-xs text-dim">Out</span>}
            </div>
            <div className="mt-1 flex items-end justify-between">
              <motion.span key={state.scores[i]} initial={{ y: 4, opacity: 0.4 }} animate={{ y: 0, opacity: 1 }} className={`tabnum text-[30px] leading-none font-semibold tracking-[-0.03em] ${on ? '' : 'text-dim'}`}>
                {state.scores[i]}
              </motion.span>
              <span className="flex gap-1" aria-label={`${state.strikes[i]} of ${STRIKES} strikes`}>
                {Array.from({ length: STRIKES }, (_, k) => (
                  <span key={k} className={`size-2 rounded-full ${k < state.strikes[i] ? 'bg-bad' : 'bg-control'}`} />
                ))}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function LastGuess({ last, data, game, short }: { last?: DeepCutGuess; data: LeagueData; game: Game; short: string }) {
  if (!last) return null
  const pl = game.state.players[last.player]
  // online: someone else's turn ending shows up here too
  if (last.result === 'forfeit')
    return game.state.players.length > 1 ? <p className="text-sm text-dim">{pl.name} ended their run.</p> : null
  if (last.result === 'timeout')
    return (
      <Flash show tone="bad" key={`timeout-${game.state.log.length}`}>
        <span className="font-semibold">Time’s up.</span> Strike for {pl.name}.
      </Flash>
    )
  const name = data.players.get(last.id)?.n ?? 'That player'
  const fmt = (v: number | null | undefined) => (v == null ? '' : formatValue(v, game.setup.league, game.ranking.basis))
  const verdict = game.ranking.explain(last.id)
  if (last.result === 'hit') {
    return (
      <Flash show tone="good" key={last.id}>
        <span className="font-semibold">
          {name} is <RankReveal rank={last.rank!} />
        </span>
        <span className="text-dim">
          {' '}
          · {fmt(last.value)} {short} ·{' '}
        </span>
        <span className="font-semibold text-good">
          +{last.points}
          {game.state.players.length > 1 ? ` ${pl.name}` : ''}
        </span>
      </Flash>
    )
  }
  const why =
    last.result === 'outside'
      ? `ranked #${last.rank} (${fmt(last.value)}), outside the top ${game.state.depth}.`
      : last.result === 'unqualified' && verdict.kind === 'unqualified'
        ? `didn’t qualify: ${verdict.g} games${game.ranking.mode === 'best' ? ' in their busiest season' : ''}, needs ${verdict.need}.`
        : `has no ${statDef(game.setup.league, game.ranking.stat).label.toLowerCase()} in ${game.rangeLabel.split(' · ')[0]}.`
  return (
    <Flash show tone="bad" key={last.id}>
      <span className="font-semibold">Strike.</span> {name} {why}
    </Flash>
  )
}

const LadderRow = ({
  entry,
  tie,
  finder,
  reveal,
  showValue,
  player,
  league,
  value,
  season,
  ref,
}: {
  entry: Entry
  tie: boolean
  finder?: GamePlayer
  reveal: boolean
  showValue: boolean
  player?: PlayerInfo
  league: League
  value: string
  season?: string
  ref: (el: HTMLLIElement | null) => void
}) => {
  const lit = !!finder
  const visible = lit || reveal
  return (
    <li ref={ref}>
      <motion.div
        initial={false}
        animate={lit ? { backgroundColor: ['color-mix(in srgb, var(--accent) 14%, var(--surface))', 'var(--surface)'] } : {}}
        transition={{ duration: 1.4 }}
        className="flex min-h-12 items-center gap-3 px-3.5"
      >
        <span className={`tabnum w-8 shrink-0 text-sm ${visible ? 'text-dim' : 'text-faint'}`}>
          {tie ? 'T' : ''}
          {entry.rank}
        </span>
        <AnimatePresence initial={false}>
          {visible && player ? (
            <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} className={`flex min-w-0 flex-1 items-center gap-3 ${lit ? '' : 'opacity-60'}`}>
              <Avatar league={league} player={player} size={28} />
              <span className="min-w-0 truncate text-[15px] font-medium">{player.n}</span>
              {entry.team && <TeamChip league={league} abbr={entry.team} />}
              {season && <span className="text-xs text-faint">{season}</span>}
            </motion.span>
          ) : (
            <span className="h-2 flex-1 rounded bg-fill" style={{ maxWidth: `${36 + ((entry.rank * 37) % 20)}%` }} />
          )}
        </AnimatePresence>
        {!visible && <span className="flex-1" />}
        {lit && <Dot color={finder.color} className="!size-1.5" />}
        {(visible || showValue) && <span className={`tabnum shrink-0 text-[15px] font-semibold ${visible ? '' : 'text-faint'}`}>{value}</span>}
      </motion.div>
    </li>
  )
}

function DeepCutResults({ game, onAgain, onSetup }: { game: Game; onAgain: () => void; onSetup: () => void }) {
  const { state } = game
  const order = standings(state)
  const multi = state.players.length > 1
  const model = useMemo<ResultModel>(
    () => ({
      game: `Deep Cut ${state.depth}`,
      context: `${game.title} · ${game.rangeLabel}`,
      headline: multi ? `${order[0].name} wins` : `${order[0].score} points`,
      rows: order.map((p) => ({
        name: p.name,
        color: p.color,
        score: `${p.score} pts`,
        cells: state.log
          .filter((g) => g.player === p.index && g.result !== 'forfeit')
          .map((g) => (g.result === 'hit' ? { value: `#${g.rank}`, tone: deepCutTone(g.rank!, state.depth) } : { value: '×', tone: 'miss' as const })),
      })),
      legend: [
        { tone: 'lo', text: 'Top third' },
        { tone: 'mid', text: 'Middle' },
        { tone: 'hi', text: 'Deep cut' },
        { tone: 'miss', text: 'Strike' },
      ],
    }),
    [state, multi, order, game.title, game.rangeLabel],
  )
  return (
    <div className="mt-4 space-y-4">
      {multi && (
      <section className="card divide-y divide-line-soft overflow-hidden">
        {order.map((p, i) => (
          <div key={p.index} className="flex min-h-[54px] items-center justify-between px-4">
            <span className="flex items-center gap-2.5 text-base">
              <span className="tabnum w-4 text-sm text-dim">{i + 1}</span>
              <Dot color={p.color} />
              {p.name}
              {i === 0 && multi && <span className="text-sm text-accent">Winner</span>}
            </span>
            <span className="tabnum text-xl font-semibold">{p.score}</span>
          </div>
        ))}
      </section>
      )}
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
