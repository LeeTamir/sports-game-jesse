import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Missing, useAsync } from '../components/DailyBits'
import { SpinReels } from '../components/Moments'
import { PlayerSearch } from '../components/PlayerSearch'
import { Scorecard } from '../components/Scorecard'
import { BASIS_OPTIONS, ChoiceRow, LeagueSwitch, SeasonsRow, seasonsLabel, StatRow, statName, SummaryCard, U } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { BottomBar, Button, Dot, ErrorBox, ListGroup, Spinner, TopBar } from '../components/ui'
import { frozenRanking } from '../daily/frozen'
import { deviceId } from '../daily/progress'
import { loadSeason } from '../data/loader'
import { buildRanking, type Ranking } from '../data/rankings'
import { statTitle } from '../data/stats'
import type { PlayerInfo } from '../data/types'
import { useLeague, type LeagueData } from '../data/useLeague'
import { RANK_POOLS, ROUND_RANGE, roundKey, rouletteStandings } from '../engine/roulette'
import { rouletteTone, type ResultModel } from '../lib/results'
import { recordGame, store } from '../lib/storage'
import { siteUrl } from '../lib/share'
import { createParty, partyEnabled, partyInfo } from '../party/api'
import { CODE_RE, NAME_MAX, PARTY_MAX, type Member, type RoomSnapshot } from '../party/protocol'
import { guessGroup, replayRoulette, type RouletteStart } from '../party/roulette'
import { buildRouletteStart } from '../party/startRoulette'
import { useParty } from '../party/useParty'
import { basisOf, combos, playedCosts, Reveal, RoundProgress, type Game, type Setup } from './Roulette'

/**
 * Online parties: /party to start one, /party/:code to join. Each person plays on their own phone;
 * the room (worker/src/party.ts) keeps everyone in step. Phase 1 plays Rank Roulette, with everyone
 * guessing each round at the same time.
 */
export default function PartyPage() {
  const { code: raw } = useParams()
  if (!partyEnabled) return <Missing title="Online play is off" text="This build of the site has no game server. Pass-and-play still works." />
  if (!raw) return <CreateParty />
  const code = raw.toUpperCase()
  if (!CODE_RE.test(code)) return <Missing title="No such party" text="Check the link or the code and try again." />
  return <JoinParty key={code} code={code} />
}

const savedName = () => store.get<string>('party.name', '')

function NameField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className="label ml-1">Your name</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, NAME_MAX))}
        autoFocus={autoFocus}
        autoComplete="nickname"
        placeholder="So your friends know it’s you"
        className="mt-1.5 min-h-12 w-full rounded-xl bg-control px-3.5 text-[17px] outline-none focus:ring-2 focus:ring-accent"
      />
    </label>
  )
}

function CreateParty() {
  const navigate = useNavigate()
  const [name, setName] = useState(savedName)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const create = async () => {
    setBusy(true)
    setErr(null)
    try {
      store.set('party.name', name.trim())
      const r = await createParty(deviceId())
      navigate(`/party/${r.code}`, { state: { created: true } })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Couldn’t start a party.')
      setBusy(false)
    }
  }
  const joinCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return (
    <div>
      <TopBar back="/" backLabel="Back to games" />
      <h1 className="title mt-1 text-[30px] leading-tight">Online party</h1>
      <p className="mt-1.5 mb-6 text-dim">Everyone plays on their own phone. Start a party, send the link, and play Rank Roulette together: each round, everyone guesses at once.</p>
      <NameField value={name} onChange={setName} autoFocus={!name} />
      {err && <p className="mt-3 text-sm text-bad">{err}</p>}
      <Button size="lg" className="mt-4 w-full" disabled={busy || !name.trim()} onClick={create}>
        {busy ? 'Starting…' : 'Start a party'}
      </Button>

      <div className="mt-10">
        <h2 className="label mb-1.5 ml-1">Got a code?</h2>
        <div className="flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.slice(0, 5))}
            placeholder="K7QM2"
            autoCapitalize="characters"
            autoComplete="off"
            className="tabnum min-h-12 min-w-0 flex-1 rounded-xl bg-control px-3.5 text-[17px] tracking-[0.2em] uppercase outline-none focus:ring-2 focus:ring-accent"
          />
          <Button size="lg" variant="secondary" disabled={!CODE_RE.test(joinCode)} onClick={() => navigate(`/party/${joinCode}`)}>
            Join
          </Button>
        </div>
      </div>
    </div>
  )
}

function JoinParty({ code }: { code: string }) {
  const location = useLocation()
  const created = !!(location.state as { created?: boolean } | null)?.created
  const info = useAsync(() => partyInfo(code), [code])
  const [name, setName] = useState(savedName)
  // a saved name goes straight in; otherwise ask first
  const [joined, setJoined] = useState(() => created || savedName() !== '')

  if (info.status === 'loading') return <Spinner label="Finding the party" />
  if (info.status === 'error') {
    const gone = (info.error as { status?: number }).status === 404
    return <Missing title={gone ? 'This party has ended' : 'Couldn’t reach the party'} text={gone ? 'Ask for a new link, or start your own.' : 'Check your connection and try again.'} />
  }
  if (!joined)
    return (
      <div>
        <TopBar back="/" backLabel="Back to games" />
        <p className="mt-1 text-sm font-medium text-accent">Online party · {code}</p>
        <h1 className="title mt-0.5 text-[30px] leading-tight">{info.data.host ? `Join ${info.data.host}’s party` : 'Join the party'}</h1>
        <p className="mt-1.5 mb-6 text-dim">
          {info.data.players} {info.data.players === 1 ? 'player' : 'players'} so far{info.data.phase === 'playing' ? ', in the middle of a game. You’ll watch this one and play the next.' : '.'}
        </p>
        <NameField value={name} onChange={setName} autoFocus />
        <Button
          size="lg"
          className="mt-4 w-full"
          disabled={!name.trim()}
          onClick={() => {
            store.set('party.name', name.trim())
            setJoined(true)
          }}
        >
          Join
        </Button>
      </div>
    )
  return <Room code={code} name={name.trim() || savedName()} />
}

function Room({ code, name }: { code: string; name: string }) {
  const [device] = useState(deviceId)
  const party = useParty(code, device, name, true)
  const navigate = useNavigate()
  const leave = () => {
    if (!confirm('Leave this party?')) return
    party.leave()
    navigate('/')
  }

  if (party.fatal)
    return (
      <div>
        <TopBar back="/" backLabel="Back to games" />
        <div className="mt-10 text-center">
          <h1 className="title text-2xl">{party.fatal}</h1>
          <Button size="lg" className="mt-6" onClick={() => navigate('/party')}>
            Start a party
          </Button>
        </div>
      </div>
    )
  if (!party.room || !party.you) return <Spinner label="Joining" />
  const { room, you } = party
  return (
    <>
      {party.conn === 'reconnecting' && (
        <div role="status" className="fixed inset-x-0 top-0 z-50 bg-ink py-1.5 text-center text-[13px] font-medium text-inverse">
          Reconnecting…
        </div>
      )}
      {party.notice && (
        <div role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl bg-ink px-4 py-2.5 text-center text-[14px] text-inverse shadow-lg">
          {party.notice}
        </div>
      )}
      {room.phase === 'playing' && room.start?.kind === 'roulette' ? (
        <OnlineRoulette room={room} you={you} send={party.send} onLeave={leave} />
      ) : (
        <Lobby room={room} you={you} send={party.send} onLeave={leave} />
      )}
    </>
  )
}

type Send = ReturnType<typeof useParty>['send']

const hostName = (room: RoomSnapshot) => room.members.find((m) => m.id === room.hostId)?.name ?? 'the host'

// --- lobby

const DEFAULT_SETUP: Setup = { league: 'nba', from: 0, to: 0, stat: 'random', basis: 'pergame', pool: 25, rounds: 5 }

function Lobby({ room, you, send, onLeave }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void }) {
  const host = room.hostId === you
  const [mine, setMine] = useState<Setup>(() => (room.settings as Setup | null) ?? store.get<Setup>('party.roulette', DEFAULT_SETUP))
  const setup = host ? mine : ((room.settings as Setup | null) ?? null)
  const league = useLeague(setup?.league ?? 'nba')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [shared, setShared] = useState<string | null>(null)

  const update = (patch: Partial<Setup>) => {
    const next = { ...mine, ...patch }
    setMine(next)
    store.set('party.roulette', next)
    send({ type: 'settings', settings: next })
  }

  // the host fills in a season range the league actually has, and tells everyone
  useEffect(() => {
    if (!host || league.status !== 'ready') return
    const ss = league.data.meta.seasons
    const lo = ss[0].season
    const hi = ss[ss.length - 1].season
    if (!mine.from || mine.from < lo || mine.to > hi) update({ from: Math.max(lo, hi - 9), to: hi })
    else if (!room.settings) send({ type: 'settings', settings: mine })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, league.status, mine.league])

  const url = `${siteUrl()}/party/${room.code}`
  const invite = async () => {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> }
    if (nav.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await nav.share({ title: 'Sprivia party', text: `Join my Sprivia party (code ${room.code})`, url })
        return
      } catch {
        // cancelled: copy instead
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setShared('Link copied')
    } catch {
      setShared('Couldn’t copy')
    }
    setTimeout(() => setShared(null), 2500)
  }

  const online = room.members.filter((m) => m.online)
  const start = async (data: LeagueData) => {
    if (!setup) return
    setBusy(true)
    setErr(null)
    try {
      const players = online.map(({ id, name, color }) => ({ id, name, color }))
      send({ type: 'start', start: await buildRouletteStart(setup, data, players) })
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <TopBar back={onLeave} backLabel="Leave party" right={<span className="tabnum tracking-[0.15em]">{room.code}</span>} />
      <p className="mt-1 text-sm font-medium text-accent">Online party</p>
      <h1 className="title mt-0.5 text-[30px] leading-tight">{host ? 'Your party' : `${hostName(room)}’s party`}</h1>

      <div className="card mt-4 flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Invite friends</p>
          <p className="mt-0.5 truncate text-[13px] text-dim">{url.replace(/^https?:\/\//, '')}</p>
        </div>
        <Button onClick={invite} className="shrink-0">
          {shared ?? 'Share link'}
        </Button>
      </div>

      <div className="mt-6">
        <ListGroup label={`Players · ${room.members.length} of ${PARTY_MAX}`}>
          {room.members.map((m) => (
            <MemberRow key={m.id} m={m} you={you} hostId={room.hostId} onRemove={host && m.id !== you ? () => confirm(`Remove ${m.name}?`) && send({ type: 'kick', id: m.id }) : undefined} />
          ))}
        </ListGroup>
      </div>

      <div className="mt-6">
        <h2 className="label mb-2 ml-1">Game · Rank Roulette</h2>
        {!setup || league.status !== 'ready' ? (
          league.status === 'error' ? <ErrorBox error={league.error} /> : <Spinner />
        ) : host ? (
          <RouletteSettings setup={setup} data={league.data} onChange={update} />
        ) : (
          <SettingsSummary setup={setup} data={league.data} />
        )}
        {!host && <p className="mt-2 ml-1 text-[13px] text-dim">{hostName(room)} picks the settings.</p>}
      </div>
      {err != null && <ErrorBox error={err} />}

      <BottomBar>
        {host ? (
          <Button size="lg" className="w-full justify-between" disabled={busy || league.status !== 'ready' || !setup} onClick={() => league.status === 'ready' && start(league.data)}>
            <span>{busy ? 'Spinning up…' : 'Start'}</span>
            <span className="text-sm font-normal opacity-60">
              {online.length} {online.length === 1 ? 'player' : 'players'}
            </span>
          </Button>
        ) : (
          <p className="rounded-2xl bg-fill py-4 text-center text-[15px] text-dim">Waiting for {hostName(room)} to start…</p>
        )}
      </BottomBar>
    </div>
  )
}

function MemberRow({ m, you, hostId, onRemove }: { m: Member; you: string; hostId: string; onRemove?: () => void }) {
  return (
    <div className="flex min-h-[52px] items-center gap-3 px-4 py-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-full text-[14px] font-semibold text-white" style={{ background: m.color, opacity: m.online ? 1 : 0.4 }}>
        {m.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-medium">
          {m.name}
          {m.id === you && <span className="font-normal text-dim"> (you)</span>}
        </span>
        <span className="block text-[12px] text-dim">
          {m.id === hostId ? 'Host' : 'Player'}
          {!m.online && ' · offline'}
        </span>
      </span>
      {onRemove && (
        <button onClick={onRemove} className="text-[13px] font-medium text-dim underline underline-offset-2 hover:text-ink">
          Remove
        </button>
      )}
    </div>
  )
}

function summaryText(setup: Setup, data: LeagueData) {
  const range = seasonsLabel(data.meta, setup.from, setup.to)
  const seasonWords = setup.from === setup.to ? `${range} only` : /^Last/.test(range) ? `the ${range.toLowerCase()}` : /^\d{4}s$/.test(range) ? `the ${range}` : range
  return (
    <>
      <U>{setup.rounds}</U> <U>{data.meta.name}</U> rounds. Each one spins a season from <U>{seasonWords}</U> and a rank from <U>1 to {setup.pool}</U>, in{' '}
      <U>{setup.stat === 'random' ? 'any stat' : statName(setup.league, setup.stat, basisOf(setup)).toLowerCase()}</U>. Everyone guesses at once.
    </>
  )
}
const NOTES = (setup: Setup) => ['You score how far off you are', `Worst miss costs ${setup.pool}`, 'Lowest total wins']

function SettingsSummary({ setup, data }: { setup: Setup; data: LeagueData }) {
  return <SummaryCard text={summaryText(setup, data)} notes={NOTES(setup)} />
}

function RouletteSettings({ setup, data, onChange }: { setup: Setup; data: LeagueData; onChange: (p: Partial<Setup>) => void }) {
  const meta = data.meta
  const available = combos(data, setup).length
  return (
    <div className="space-y-4">
      <LeagueSwitch value={setup.league} onChange={(l) => onChange({ league: l, stat: 'random', from: 0, to: 0 })} />
      <SummaryCard text={summaryText(setup, data)} notes={NOTES(setup)} />
      <ListGroup footer={available < setup.rounds ? `Only ${available} season and stat pairs fit these settings, so the game will be ${available} rounds.` : undefined}>
        <ChoiceRow label="Rounds" value={setup.rounds} onChange={(rounds) => onChange({ rounds })} options={Array.from({ length: ROUND_RANGE[1] - ROUND_RANGE[0] + 1 }, (_, i) => ({ value: i + ROUND_RANGE[0], label: String(i + ROUND_RANGE[0]) }))} />
        <SeasonsRow meta={meta} from={setup.from} to={setup.to} onChange={(from, to) => onChange({ from, to })} />
        <StatRow meta={meta} from={setup.from} to={setup.to} value={setup.stat} basis={basisOf(setup)} label="Stats" anyLabel="Any stat" onChange={(stat) => onChange({ stat })} />
        <ChoiceRow label="Rank range" value={setup.pool} onChange={(pool) => onChange({ pool })} options={RANK_POOLS.map((p) => ({ value: p, label: `1–${p}` }))} />
        {setup.league === 'nba' && <ChoiceRow label="Count" value={setup.basis} onChange={(basis) => onChange({ basis })} options={BASIS_OPTIONS} />}
      </ListGroup>
    </div>
  )
}

// --- the game

function OnlineRoulette({ room, you, send, onLeave }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void }) {
  const start = room.start as RouletteStart
  const setup = start.setup
  const league = useLeague(setup.league)
  const [rankings, setRankings] = useState<Ranking[] | null>(null)
  const [err, setErr] = useState<unknown>(null)

  // each round judged by its frozen list, explained from the live data like a daily
  useEffect(() => {
    let live = true
    setRankings(null)
    Promise.all(
      start.rounds.map(async (r) => {
        const ranking = buildRanking(setup.league, r.stat, basisOf(setup), 'random', [await loadSeason(setup.league, r.season)])
        return frozenRanking(ranking, r.entries, r.target + r.max)
      }),
    ).then(
      (rs) => live && setRankings(rs),
      (e) => live && setErr(e),
    )
    return () => {
      live = false
    }
  }, [start, setup])

  const state = useMemo(() => (rankings ? replayRoulette(start, room.log, (i, id) => rankings[i].explain(id)) : null), [start, room.log, rankings])

  if (err != null || league.status === 'error') return <ErrorBox error={err ?? (league.status === 'error' ? league.error : null)} />
  if (!state || !rankings || league.status !== 'ready') return <Spinner label="Loading the rounds" />
  return <RouletteRoom room={room} you={you} send={send} onLeave={onLeave} start={start} state={state} rankings={rankings} data={league.data} />
}

function RouletteRoom({
  room,
  you,
  send,
  onLeave,
  start,
  state,
  rankings,
  data,
}: {
  room: RoomSnapshot
  you: string
  send: Send
  onLeave: () => void
  start: RouletteStart
  state: ReturnType<typeof replayRoulette>
  rankings: Ranking[]
  data: LeagueData
}) {
  const setup = start.setup
  const host = room.hostId === you
  const playing = start.players.some((p) => p.id === you)
  const r = state.history.length
  const [spun, setSpun] = useState(-1)
  const [picks, setPicks] = useState<Record<number, PlayerInfo>>({})
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [r, state.phase])

  const top = <TopBar back={onLeave} backLabel="Leave party" right={<RoundProgress state={state} />} />
  const watching = !playing && <p className="mb-3 rounded-xl bg-fill px-3.5 py-2.5 text-[14px] text-dim">You’re watching this game. You’ll play in the next one.</p>

  if (state.phase === 'over') return <OnlineResults room={room} you={you} send={send} onLeave={onLeave} start={start} state={state} data={data} />
  const cur = state.current!
  const round = cur.round
  const ranking = rankings[r]
  const seasonLabel = data.meta.seasons.find((s) => s.season === round.season)?.label ?? ''
  const title = statTitle(setup.league, round.stat, basisOf(setup))

  if (state.phase === 'reveal') {
    const game: Game = { setup, state, rankings: { [roundKey(round.season, round.stat)]: ranking }, rng: 0, stage: 'reveal' }
    const last = r + 1 >= state.totalRounds
    return (
      <div>
        {top}
        {watching}
        <Reveal key={r} game={game} data={data} ranking={ranking} title={title} seasonLabel={seasonLabel}>
          {host ? (
            <Button size="lg" className="w-full" onClick={() => send({ type: 'host-act', payload: { t: 'next', round: r } })}>
              {last ? 'See final scores' : 'Next round'}
            </Button>
          ) : (
            <p className="rounded-2xl bg-fill py-4 text-center text-[15px] text-dim">Waiting for {hostName(room)} to {last ? 'show the final scores' : 'start the next round'}…</p>
          )}
        </Reveal>
      </div>
    )
  }

  // guessing
  const group = guessGroup(r)
  const inBy = room.sealed[group] ?? []
  const mineIn = inBy.includes(you)
  const waiting = start.players.filter((p) => !inBy.includes(p.id))
  const rangeLabels = data.meta.seasons.filter((m) => m.season >= setup.from && m.season <= setup.to).map((m) => m.label)
  const onPick = (p: PlayerInfo) => {
    setPicks((x) => ({ ...x, [r]: p }))
    send({ type: 'seal', group, payload: { id: p.id } })
  }
  const revealNow = () => {
    if (waiting.length && !confirm(`${waiting.map((p) => p.name).join(', ')} ${waiting.length === 1 ? 'hasn’t' : 'haven’t'} picked yet. Reveal anyway? No pick costs ${round.max}.`)) return
    send({ type: 'unseal', group })
  }

  return (
    <div>
      {top}
      {watching}
      {spun !== r ? (
        <div>
          <h1 className="title mt-2 text-[28px] leading-tight">{title}</h1>
          <p className="mt-1 mb-4 text-sm text-dim">
            {data.meta.name} · {rangeLabels.length > 1 ? `${rangeLabels[0]} to ${rangeLabels[rangeLabels.length - 1]}` : seasonLabel} · ranks 1–{state.pool}
          </p>
          <SpinReels key={r} seasons={rangeLabels} season={seasonLabel} rank={round.target} max={state.pool} onDone={() => setTimeout(() => setSpun(r), 600)} />
        </div>
      ) : (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <div className="mt-2 rounded-2xl bg-fill p-4">
            <p className="text-sm text-dim">
              {title} · {seasonLabel}
            </p>
            <p className="mt-1 text-xl font-medium">
              Who finished <span className="tabnum font-semibold">#{round.target}</span>?
            </p>
          </div>
          {playing && !mineIn && (
            <PlayerSearch
              league={setup.league}
              index={data.index}
              dupNames={data.dupNames}
              onPick={onPick}
              accent={start.players.find((p) => p.id === you)?.color}
              isTaken={() => false}
              boost={(p) => (p.f <= round.season && p.t >= round.season ? 3 : 0)}
            />
          )}
          {playing && mineIn && (
            <div className="card p-4">
              <p className="text-[13px] text-dim">Your pick is in</p>
              <p className="mt-0.5 text-[17px] font-semibold">{picks[r]?.n ?? 'Locked'}</p>
              <p className="mt-1 text-[13px] text-dim">Picks reveal together once everyone’s in.</p>
            </div>
          )}
        </motion.div>
      )}

      <div className="mt-5">
        <h2 className="label mb-2 ml-1">
          {inBy.length} of {start.players.length} in
        </h2>
        <ul className="card divide-y divide-line-soft overflow-hidden">
          {start.players.map((p) => {
            const done = inBy.includes(p.id)
            const online = room.members.find((m) => m.id === p.id)?.online ?? false
            return (
              <li key={p.id} className="flex min-h-12 items-center gap-2.5 px-4 py-2">
                <Dot color={p.color} />
                <span className="min-w-0 flex-1 truncate text-[15px]">
                  {p.name}
                  {p.id === you && <span className="text-dim"> (you)</span>}
                </span>
                <span className={`text-[13px] font-medium ${done ? 'text-good' : 'text-dim'}`}>{done ? 'In' : online ? 'Picking…' : 'Offline'}</span>
              </li>
            )
          })}
        </ul>
      </div>
      <div className="mt-5">
        <h2 className="label mb-2 ml-1">Scorecard</h2>
        <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} />
      </div>
      {host && (
        <BottomBar>
          <Button size="lg" variant={waiting.length ? 'secondary' : 'primary'} className="w-full" onClick={revealNow}>
            {waiting.length ? `Reveal now (${waiting.length} still picking)` : 'Reveal'}
          </Button>
        </BottomBar>
      )}
    </div>
  )
}

function OnlineResults({
  room,
  you,
  send,
  onLeave,
  start,
  state,
  data,
}: {
  room: RoomSnapshot
  you: string
  send: Send
  onLeave: () => void
  start: RouletteStart
  state: ReturnType<typeof replayRoulette>
  data: LeagueData
}) {
  const setup = start.setup
  const host = room.hostId === you
  const order = rouletteStandings(state)
  const tie = order.length > 1 && order[0].total === order[1].total
  const headline = order.length === 1 ? `${order[0].total} off` : tie ? 'A tie at the top' : `${order[0].name} wins`
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    saved.current = true
    recordGame({ game: 'roulette', summary: `Online · ${setup.league.toUpperCase()} · ${state.totalRounds} rounds`, winner: `${order[0].name}, ${order[0].total} off` })
  }, [order, setup.league, state.totalRounds])

  const model: ResultModel = {
    game: 'Rank Roulette · online',
    context: `${setup.league.toUpperCase()} · ranks 1–${state.pool} · ${state.totalRounds} rounds`,
    headline,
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
      <TopBar back={onLeave} backLabel="Leave party" right="Final" />
      <div>
        <h1 className="title text-[30px] leading-tight">{headline}</h1>
        <p className="mt-1 text-dim">{order.length > 1 ? (tie ? `${order.filter((p) => p.total === order[0].total).map((p) => p.name).join(' and ')} at ${order[0].total}.` : `${order[0].total} total, ${order[1].total - order[0].total} ahead of ${order[1].name}.`) : `${state.totalRounds} rounds.`}</p>
      </div>
      <Scorecard players={state.players} totalRounds={state.totalRounds} played={playedCosts(state)} />
      <ListGroup label="Rounds">
        {state.history.map((h, i) => (
          <div key={i} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[15px]">
            <span className="tabnum w-4 text-sm text-dim">{i + 1}</span>
            <span className="flex-1">
              #{h.round.target} in {statTitle(setup.league, h.round.stat, basisOf(setup)).toLowerCase()}, {seasonLabel(h.round.season)}
            </span>
          </div>
        ))}
      </ListGroup>
      <ShareCard model={model} />
      {host ? (
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={() => send({ type: 'lobby' })}>
            Back to lobby
          </Button>
          <Button size="lg" variant="secondary" onClick={onLeave}>
            Leave party
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="rounded-2xl bg-fill py-4 text-center text-[15px] text-dim">Waiting for {hostName(room)} to set up the next game…</p>
          <Button size="lg" variant="secondary" className="w-full" onClick={onLeave}>
            Leave party
          </Button>
        </div>
      )}
    </div>
  )
}
