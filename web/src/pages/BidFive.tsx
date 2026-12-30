import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Court } from '../components/Court'
import { FlipCard } from '../components/Moments'
import { Avatar } from '../components/PlayerBits'
import { defaultRoster, PlayersSetup } from '../components/PlayersSetup'
import { ChoiceRow, LeagueSwitch, SummaryCard, U } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { BottomBar, Button, Dot, ErrorBox, ListGroup, Spinner, TopBar } from '../components/ui'
import { loadBidPool, loadPlayers } from '../data/loader'
import type { BidPoolFile, League, PlayerInfo } from '../data/types'
import { act, allowed, bidStandings, continueDraft, currentHint, initBidFive, PASSES, teamRating, type BidAction, type BidState, type HintKind, type PoolKind } from '../engine/bidfive'
import { randomSeed } from '../engine/rng'
import type { GamePlayer } from '../engine/types'
import { ratingTone, type ResultModel } from '../lib/results'
import { recordGame, store } from '../lib/storage'

export interface Setup {
  league: League
  pool: PoolKind
  hint: HintKind
  budget: number
}

export const BUDGETS = [5, 10, 25, 50, 100, 150, 200, 300, 500]
export const shownKey = (s: Pick<Setup, 'league' | 'pool'>) => `bid.shown.${s.league}.${s.pool}`
export const cluesKey = (l: League) => `bid.clues.${l}`

export default function BidFivePage() {
  const [setup, setSetup] = useState<Setup>(() => store.get<Setup>('bid.setup', { league: 'nba', pool: 'alltime', hint: 'clues', budget: 100 }))
  const [managers, setManagers] = useState<GamePlayer[]>(() => defaultRoster(2))
  const [pool, setPool] = useState<BidPoolFile | null>(null)
  const [photos, setPhotos] = useState<Map<string, PlayerInfo> | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [state, setState] = useState<BidState | null>(null)

  useEffect(() => store.set('bid.setup', setup), [setup])
  useEffect(() => {
    setPool(null)
    loadBidPool(setup.league).then(setPool, setErr)
    loadPlayers(setup.league).then(setPhotos, () => setPhotos(new Map()))
  }, [setup.league])

  // remember who was shown (the next draft skips them) and which clue each player last showed
  useEffect(() => {
    if (!state) return
    store.set(shownKey(state.config), state.shown)
    store.set(cluesKey(state.config.league), state.clueHistory)
  }, [state])

  const start = () => {
    if (!pool) return
    const exclude = store.get<string[]>(shownKey(setup), [])
    const clueHistory = store.get<Record<string, number>>(cluesKey(setup.league), {})
    setState(initBidFive({ ...setup, managers }, pool, { exclude, clueHistory, seed: randomSeed() }))
  }

  if (err) return <ErrorBox error={err} />
  if (state) return <Draft state={state} setState={setState} players={photos} onExit={() => setState(null)} onAgain={start} />
  if (!pool) return <Spinner />

  const lg = setup.league.toUpperCase()
  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 mb-4 text-[30px]">Blind Bid Five</h1>
      <div className="space-y-5">
        <LeagueSwitch value={setup.league} onChange={(league) => setSetup((s) => ({ ...s, league }))} />
        <SummaryCard
          text={
            <>
              Each manager gets <U>${setup.budget}</U> to draft a starting five of <U>{setup.pool === 'alltime' ? 'all-time' : 'current'}</U> <U>{lg}</U> players, hinted by{' '}
              <U>{setup.hint === 'stat' ? 'their best season' : 'trivia clues'}</U>.
            </>
          }
          notes={[`About $${Math.max(1, Math.round(setup.budget / 5))} per position`, `${PASSES} passes each`, 'Highest total rating wins']}
        />
        <ListGroup label="Draft" footer={setup.league === 'nfl' && setup.pool === 'alltime' ? 'NFL stats start in 1999, so all-time means 1999 on.' : undefined}>
          <ChoiceRow label="Budget" title="Budget per manager" value={setup.budget} onChange={(budget) => setSetup((s) => ({ ...s, budget }))} options={BUDGETS.map((b) => ({ value: b, label: `$${b}` }))} />
          <ChoiceRow
            label="Player pool"
            value={setup.pool}
            onChange={(p) => setSetup((s) => ({ ...s, pool: p }))}
            options={[
              { value: 'alltime', label: 'All-time', note: setup.league === 'nba' ? 'Every era since 1950-51' : 'Every season since 1999' },
              { value: 'current', label: 'Current', note: 'Players active this season' },
            ]}
          />
          <ChoiceRow
            label="Hints"
            value={setup.hint}
            onChange={(hint) => setSetup((s) => ({ ...s, hint }))}
            options={[
              { value: 'clues', label: 'Trivia clues', note: 'A different clue each time a player comes up' },
              { value: 'stat', label: 'Best-season stat line', note: 'Their best season’s numbers' },
            ]}
          />
        </ListGroup>
        <PlayersSetup players={managers} onChange={setManagers} min={2} noun="Manager" />
        <p className="ml-1 text-[13px] text-dim">Ratings and clues come from the stats. See Sources on the home screen for how.</p>
      </div>
      <BottomBar>
        <Button size="lg" className="w-full justify-between" disabled={managers.length < 2} onClick={start}>
          <span className="whitespace-nowrap">Start the draft</span>
          <span className="text-sm font-normal whitespace-nowrap opacity-60">{managers.length} managers</span>
        </Button>
      </BottomBar>
    </div>
  )
}

/** Online play: moves go to the party, the controls show only on your turn, and only the host moves on. */
export interface OnlineDraft {
  /** your manager index, or -1 when watching */
  me: number
  host: boolean
  hostName: string
  /** whose turn, with the countdown */
  banner?: ReactNode
  onAct: (a: BidAction) => void
  onNext: () => void
}

export function Draft({
  state,
  setState,
  players,
  onExit,
  onAgain,
  online,
  renderResults,
}: {
  state: BidState
  setState: (s: BidState) => void
  players: Map<string, PlayerInfo> | null
  onExit: () => void
  onAgain: () => void
  online?: OnlineDraft
  renderResults?: (s: BidState) => ReactNode
}) {
  const { config } = state
  const a = state.auction
  const can = allowed(state)
  const [amount, setAmount] = useState(can.minBid)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState(a?.turn ?? 0)
  const recorded = useRef(false)

  useEffect(() => setAmount(can.minBid), [can.minBid, a?.turn])
  // the court follows the action: the manager on the clock, then the buyer after a sale
  useEffect(() => {
    if (a?.turn != null) setView(a.turn)
  }, [a?.turn])
  // after a sale, show the buyer's lineup so the new player is visible on the court
  useEffect(() => {
    if (state.phase === 'sold' && state.lastResult?.winner != null) setView(state.lastResult.winner)
  }, [state.phase, state.lastResult])
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [])
  useEffect(() => {
    if (state.phase === 'over' && !recorded.current) {
      recorded.current = true
      const top = bidStandings(state)[0]
      recordGame({ game: 'bidfive', summary: `${config.league.toUpperCase()} ${config.pool === 'alltime' ? 'all-time' : 'current'} · $${config.budget}`, winner: `${top.name}, ${top.rating}` })
    }
  }, [state, config])

  if (state.phase === 'over') return renderResults?.(state) ?? <BidResults state={state} players={players} onAgain={onAgain} onExit={onExit} />

  const cardId = a?.cardId ?? state.lastResult?.cardId
  const card = cardId ? state.cards[cardId] : undefined
  const sold = state.phase === 'sold'
  const revealed = sold || state.phase === 'discarded'
  const winner = sold && state.lastResult?.winner != null ? config.managers[state.lastResult.winner] : undefined
  const turn = a?.turn != null ? config.managers[a.turn] : undefined
  const high = a?.highBidder != null ? config.managers[a.highBidder] : undefined
  const sitting = a ? config.managers.filter((_, i) => !a.participants.includes(i)) : []
  const photo = card ? players?.get(card.id) : undefined
  const doAct = (action: BidAction) => {
    const r = act(state, action)
    setError(r.error ?? null)
    if (online) {
      if (!r.error) online.onAct(action)
    } else setState(r.state)
  }
  const myTurn = !online || (a?.turn != null && a.turn === online.me)
  const next = () => (online ? online.onNext() : setState(continueDraft(state)))
  const nextButton =
    !online || online.host ? (
      <Button size="lg" className="w-full" autoFocus onClick={next}>
        Next player
      </Button>
    ) : (
      <p className="rounded-2xl bg-fill py-3.5 text-center text-[15px] text-dim">Waiting for {online.hostName} to bring out the next player…</p>
    )
  const vm = state.managers[view]
  // whose money the bidding card shows: yours online, the bidder's on one phone
  const moneyFor = online ? (online.me >= 0 ? online.me : null) : (a?.turn ?? null)

  return (
    <div className="space-y-3">
      <TopBar back={online ? onExit : () => confirm('Quit this draft?') && onExit()} backLabel={online ? 'Leave party' : 'Quit draft'} right={`${config.league.toUpperCase()} ${config.pool === 'alltime' ? 'all-time' : 'current'} · $${config.budget} each`} />

      {card && (
        <FlipCard
          flipped={revealed}
          accent={winner?.color}
          front={
            <>
              <div className="flex items-center justify-between">
                <span className="rounded-lg bg-ink px-2.5 py-1 text-sm font-semibold text-inverse">{card.slot}</span>
                <span className="text-[13px] text-dim">{config.hint === 'stat' ? 'Mystery player · best season' : 'Mystery player · clue'}</span>
              </div>
              <motion.p key={cardId} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-auto text-[22px] leading-tight font-medium tracking-[-0.02em] text-balance">
                {currentHint(state)}
              </motion.p>
            </>
          }
          back={
            <>
              <div className="flex items-center justify-between">
                {winner ? (
                  <span className="rounded-lg px-2.5 py-1 text-sm font-semibold text-white" style={{ background: winner.color }}>
                    Sold to {winner.name} · ${state.lastResult?.price}
                  </span>
                ) : (
                  <span className="rounded-lg bg-control px-2.5 py-1 text-sm font-semibold text-dim">Nobody bid</span>
                )}
                <span className="text-[13px] text-dim">
                  {card.years[0]}–{card.years[1]}
                </span>
              </div>
              <div className="mt-auto flex items-center gap-3.5">
                <Avatar player={photo ?? { n: card.name, tm: [] }} size={60} />
                <div className="min-w-0 flex-1">
                  <p className="title truncate text-2xl">{card.name}</p>
                  <p className="truncate text-[13px] text-dim">{card.best}</p>
                </div>
                <div className="text-right">
                  <p className="tabnum text-[40px] leading-none font-semibold tracking-[-0.04em] text-accent">{card.rating}</p>
                  <p className="text-xs text-dim">rating</p>
                </div>
              </div>
            </>
          }
        />
      )}

      {online?.banner && state.phase === 'auction' && online.banner}

      <section className="card space-y-3 p-3.5" aria-live="polite">
        {state.phase === 'auction' && a && (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[15px] text-dim">
                High bid{' '}
                <b className="tabnum text-[22px] font-semibold text-ink">{a.high == null ? '—' : `$${a.high}`}</b> {high?.name}
                {a.claimant != null && a.claimant === a.highBidder ? ' (free)' : ''}
              </span>
              {turn && !online?.banner && (
                <span className="flex shrink-0 items-center gap-1.5 text-[15px] font-semibold">
                  <Dot color={turn.color} />
                  {turn.name}’s turn
                </span>
              )}
            </div>
            {a.claimant != null && a.highBidder === a.claimant && (
              <p className="text-sm text-dim">
                {config.managers[a.claimant].name} is out of money and gets this {a.slot} free unless someone pays $1.
              </p>
            )}
            {moneyFor != null && (
              <Money
                budget={state.managers[moneyFor].budget}
                held={a.highBidder === moneyFor && a.claimant !== moneyFor ? (a.high ?? 0) : 0}
                preview={myTurn && turn && can.bid && Number.isFinite(amount) ? amount : null}
                label={online ? 'Your money' : `${config.managers[moneyFor].name}’s money`}
              />
            )}
            {turn && myTurn && (
              <>
                {can.bid && (
                  <div className="flex items-center gap-2">
                    <button aria-label="Lower bid" onClick={() => setAmount((v) => Math.max(can.minBid, v - 1))} className="grid size-12 place-items-center rounded-xl bg-control text-xl">
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label="Bid amount"
                      value={amount}
                      min={can.minBid}
                      max={can.maxBid}
                      onChange={(e) => setAmount(Number(e.target.value))}
                      className="tabnum min-h-12 w-full min-w-0 bg-transparent text-center text-[26px] font-semibold tracking-tight outline-none"
                    />
                    <button aria-label="Raise bid" onClick={() => setAmount((v) => Math.min(can.maxBid, v + 1))} className="grid size-12 place-items-center rounded-xl bg-control text-xl">
                      +
                    </button>
                    <button onClick={() => setAmount(can.maxBid)} className="min-h-12 rounded-xl bg-control px-3 text-sm font-medium whitespace-nowrap">
                      Max
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-[1.6fr_1fr] gap-2">
                  <Button size="lg" disabled={!can.bid} onClick={() => doAct({ type: 'bid', amount })}>
                    {a.high == null ? `Bid $${amount}` : `Raise to $${amount}`}
                  </Button>
                  {a.high == null ? (
                    <Button size="lg" variant="secondary" disabled={!can.pass} onClick={() => doAct({ type: 'pass' })}>
                      Pass ({state.managers[a.turn!].passes})
                    </Button>
                  ) : (
                    <Button size="lg" variant="secondary" onClick={() => doAct({ type: 'drop' })}>
                      Drop out
                    </Button>
                  )}
                </div>
                {a.high == null && !can.pass && <p className="text-sm text-dim">No passes left, so {online ? 'you' : turn.name} must bid at least $1.</p>}
              </>
            )}
            {error && <p className="text-sm text-bad">{error}</p>}
            <AuctionLog state={state} />
            {sitting.length > 0 && <p className="text-[13px] text-dim">Sitting out (position filled): {sitting.map((m) => m.name).join(', ')}</p>}
          </>
        )}
        {state.phase === 'sold' && state.lastResult && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.12 }} className="space-y-3">
            <p className="text-[15px]">
              <b className="font-semibold">{winner?.name}</b> gets {card?.name} for <b className="font-semibold">${state.lastResult.price}</b>.
            </p>
            {nextButton}
          </motion.div>
        )}
        {state.phase === 'discarded' && (
          <div className="space-y-3">
            <p className="text-[15px]">
              Everyone passed on <b className="font-semibold">{card?.name}</b>, so they’re off the board.
            </p>
            {nextButton}
          </div>
        )}
      </section>

      <div className="flex items-center justify-between gap-2 pt-2">
        <motion.span key={view} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex min-w-0 items-center gap-2 text-[15px] font-semibold">
          <Dot color={config.managers[view].color} />
          <span className="truncate">
            {config.managers[view].name}’s team{online && view === online.me ? ' (you)' : ''}
          </span>
        </motion.span>
        <span className="tabnum shrink-0 text-right text-[13px] text-dim">
          {teamRating(state, view)} rating · ${vm.budget} · {vm.passes} {vm.passes === 1 ? 'pass' : 'passes'}
        </span>
      </div>
      <div className="card overflow-hidden">
        <Court league={config.league} manager={config.managers[view]} roster={vm.roster} cards={state.cards} highlight={state.phase === 'auction' && a?.participants.includes(view) ? a.slot : undefined} />
      </div>
    </div>
  )
}

function AuctionLog({ state }: { state: BidState }) {
  const a = state.auction
  if (!a?.log.length) return null
  const verb = { bid: 'bid', pass: 'passed', drop: 'dropped out', 'auto-drop': 'can’t top it', claim: 'claims it for $0' }
  return (
    <ul className="space-y-0.5 border-t border-line-soft pt-2.5 text-sm text-dim">
      <AnimatePresence initial={false}>
        {a.log
          .slice(-3)
          .reverse()
          .map((l, i) => (
            <motion.li key={a.log.length - i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-1.5">
              <Dot color={state.config.managers[l.m].color} />
              <span className="text-ink">{state.config.managers[l.m].name}</span> {verb[l.action]}
              {l.action === 'bid' && <span className="tabnum text-ink">${l.amount}</span>}
            </motion.li>
          ))}
      </AnimatePresence>
    </ul>
  )
}

export function BidResults({
  state,
  players,
  onAgain,
  onExit,
  backLabel = 'Back to setup',
  actions,
}: {
  state: BidState
  players: Map<string, PlayerInfo> | null
  onAgain: () => void
  onExit: () => void
  backLabel?: string
  /** replaces Draft again / Change setup (online: the party's buttons) */
  actions?: ReactNode
}) {
  const order = bidStandings(state)
  const { config } = state
  const model: ResultModel = {
    game: 'Blind Bid Five',
    context: `${config.league.toUpperCase()} ${config.pool === 'alltime' ? 'all-time' : 'current'} · $${config.budget}`,
    headline: `${order[0].name} wins`,
    rows: order.map((o) => ({
      name: o.name,
      color: o.color,
      score: String(o.rating),
      cells: state.slots.map((s) => {
        const r = state.cards[state.managers[o.index].roster[s]!.cardId].rating
        return { label: s, value: String(r), tone: ratingTone(r) }
      }),
    })),
    legend: [
      { tone: 'hi', text: '95+' },
      { tone: 'mid', text: '88+' },
      { tone: 'lo', text: '80+' },
      { tone: 'none', text: 'Under 80' },
    ],
  }
  return (
    <div className="space-y-5">
      <TopBar back={onExit} backLabel={backLabel} right="Draft complete" />
      <div>
        <h1 className="title text-[30px] leading-tight">{order[0].name} wins</h1>
        <p className="mt-1 text-dim">
          {order[0].rating} total rating{order.length > 1 ? `, ${order[0].rating - order[1].rating} ahead of ${order[1].name}` : ''}.
        </p>
      </div>
      {order.map((o, k) => (
        <section key={o.index} className="card overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-3">
            <span className="flex items-center gap-2 font-medium">
              <span className="tabnum text-sm text-dim">{k + 1}</span>
              <Dot color={o.color} />
              {o.name}
            </span>
            <span className="tabnum text-xl font-semibold">{o.rating}</span>
          </div>
          <Court league={config.league} manager={o} roster={state.managers[o.index].roster} cards={state.cards} />
          <ul className="divide-y divide-line-soft border-t border-line-soft">
            {state.slots.map((s) => {
              const r = state.managers[o.index].roster[s]!
              const c = state.cards[r.cardId]
              const p = players?.get(c.id)
              return (
                <li key={s} className="flex min-h-12 items-center gap-3 px-4 text-[15px]">
                  <span className="w-9 text-sm text-dim">{s}</span>
                  <Avatar player={p ?? { n: c.name, tm: [] }} size={28} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="tabnum text-sm text-dim">${r.price}</span>
                  <span className="tabnum w-7 text-right font-semibold">{c.rating}</span>
                </li>
              )
            })}
          </ul>
          <p className="px-4 py-2 text-right text-[13px] text-dim">${o.left} left</p>
        </section>
      ))}
      <ShareCard model={model} />
      {actions ?? (
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={onAgain}>
            Draft again
          </Button>
          <Button size="lg" variant="secondary" onClick={onExit}>
            Change setup
          </Button>
        </div>
      )}
    </div>
  )
}

/** Money for the bidder: what's left, and as the bid changes, what winning at that price would leave. */
function Money({ budget, held, preview, label }: { budget: number; held: number; preview: number | null; label: string }) {
  const left = preview != null ? Math.max(0, budget - preview) : budget - held
  const note = preview != null ? ' if you win' : held ? ` · $${held} held on the high bid` : ''
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-fill px-3.5 py-2.5" aria-live="polite">
      <span className="min-w-0 text-[13px] text-dim">
        {label}
        {note}
      </span>
      <span className="tabnum flex shrink-0 items-baseline gap-1.5 text-[22px] font-semibold tracking-tight">
        {preview != null && (
          <>
            <span className="text-[17px] font-medium text-dim">${budget}</span>
            <span className="text-[15px] text-dim">→</span>
          </>
        )}
        <motion.span key={left} initial={{ opacity: 0.4, y: -3 }} animate={{ opacity: 1, y: 0 }} className={preview != null ? 'text-accent' : ''}>
          ${left}
        </motion.span>
      </span>
    </div>
  )
}
