import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Missing, useAsync } from '../components/DailyBits'
import { SpinReels } from '../components/Moments'
import { PlayerSearch } from '../components/PlayerSearch'
import { Scorecard } from '../components/Scorecard'
import { availableStats, BASIS_OPTIONS, ChoiceRow, LeagueSwitch, MODE_OPTIONS, SeasonsRow, seasonsLabel, seasonsPhraseParts, StatRow, statName, SummaryCard, U } from '../components/SetupBits'
import { ShareCard } from '../components/ShareCard'
import { BottomBar, Button, Dot, ErrorBox, ListGroup, Segmented, Spinner, TopBar } from '../components/ui'
import { frozenRanking } from '../daily/frozen'
import { deviceId } from '../daily/progress'
import { loadPlayers, loadSeason, loadSeasons } from '../data/loader'
import { buildRanking, seasonRangeLabel, type Ranking } from '../data/rankings'
import { statTitle, type Basis } from '../data/stats'
import type { PlayerInfo } from '../data/types'
import { useLeague, type LeagueData } from '../data/useLeague'
import { PASSES, type BidAction } from '../engine/bidfive'
import { DEPTHS, standings as dcStandings, STRIKES } from '../engine/deepcut'
import { RANK_POOLS, ROUND_RANGE, roundKey, rouletteStandings } from '../engine/roulette'
import { deepCutTone, rouletteTone, type ResultModel } from '../lib/results'
import { recordGame, store } from '../lib/storage'
import { siteUrl } from '../lib/share'
import { createParty, partyEnabled, partyInfo } from '../party/api'
import { CODE_RE, NAME_MAX, PARTY_MAX, type Member, type RoomSnapshot } from '../party/protocol'
import { guessGroup, replayRoulette, type RouletteStart } from '../party/roulette'
import { buildRouletteStart } from '../party/startRoulette'
import { buildDeepCutStart } from '../party/startDeepCut'
import { buildBidStart } from '../party/startBidFive'
import { replayBid, type BidMove, type BidStart, type OnlineBidSetup } from '../party/bidfive'
import { replayDeepCut, TIMERS, type DeepCutStart, type OnlineDeepCutSetup } from '../party/deepcut'
import { useParty } from '../party/useParty'
import { basisOf, combos, playedCosts, Reveal, RoundProgress, type Game, type Setup } from './Roulette'
import { DeepCutPlay, type Game as DeepCutGame } from './DeepCut'
import { BidResults, BUDGETS, cluesKey, Draft, shownKey } from './BidFive'

/**
 * Online parties: /party to start one, /party/:code to join. Each person plays on their own phone;
 * the room (worker/src/party.ts) keeps everyone in step. Rank Roulette (everyone guesses each round
 * at once), Deep Cut and Blind Bid Five (turns, with an optional timer).
 */
export default function PartyPage() {
  const params = useParams()
  // invite links are /party/?code=K7QM2 (a real page, so message apps show a preview); in-app links /party/K7QM2
  const [search] = useSearchParams()
  const raw = params.code ?? search.get('code') ?? undefined
  useEffect(() => {
    document.title = 'Sprivia party'
    return () => {
      document.title = 'Sprivia Games'
    }
  }, [])
  if (!partyEnabled) return <Missing title="Online play is off" text="This build of the site has no game server. Pass-and-play still works." />
  if (!raw) return <CreateParty />
  const code = raw.toUpperCase()
  if (!CODE_RE.test(code)) return <Missing title="No such party" text="Check the link or the code and try again." />
  return <JoinParty key={code} code={code} />
}

const savedName = () => store.get<string>('party.name', '')

/**
 * Parties this phone has joined, and the name it used in each. Joining a new party always asks for
 * a name (prefilled with the last one); coming back to one you're in (a reload, a reconnect) doesn't.
 */
const joinedName = (code: string): string | null => store.get<Record<string, string>>('party.joined', {})[code] ?? null
function rememberJoin(code: string, name: string) {
  const all = store.get<Record<string, string>>('party.joined', {})
  delete all[code]
  // newest last; keep the last 20
  store.set('party.joined', Object.fromEntries([...Object.entries(all), [code, name]].slice(-20)))
  store.set('party.name', name)
}
function forgetJoin(code: string) {
  const all = store.get<Record<string, string>>('party.joined', {})
  delete all[code]
  store.set('party.joined', all)
}

function NameField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className="label ml-1">Your name</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, NAME_MAX))}
        onFocus={(e) => e.target.select()}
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
      const r = await createParty(deviceId())
      rememberJoin(r.code, name.trim())
      navigate(`/party/${r.code}`)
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
      <p className="mt-1.5 mb-6 text-dim">Everyone plays on their own phone. Start a party and send the link. Play Rank Roulette (everyone guesses each round at once), Deep Cut (take turns naming players) or Blind Bid Five (bid on mystery players for your starting five).</p>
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
  const info = useAsync(() => partyInfo(code), [code])
  const [name, setName] = useState(() => joinedName(code) ?? savedName())
  // already in this party (a reload or reconnect): straight back in; otherwise pick a name first
  const [joined, setJoined] = useState(() => joinedName(code) != null)
  const [attempt, setAttempt] = useState(0)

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
            rememberJoin(code, name.trim())
            setJoined(true)
          }}
        >
          Join
        </Button>
      </div>
    )
  return (
    <Room
      key={attempt}
      code={code}
      name={name.trim() || savedName()}
      onRejoin={() => {
        setJoined(false)
        setAttempt((n) => n + 1)
      }}
    />
  )
}

function Room({ code, name, onRejoin }: { code: string; name: string; onRejoin: () => void }) {
  const [device] = useState(deviceId)
  const party = useParty(code, device, name, true)
  const navigate = useNavigate()
  const leave = () => {
    if (!confirm('Leave this party?')) return
    party.leave()
    forgetJoin(code)
    navigate('/')
  }
  // removed: no longer a member, so coming back asks for a name again
  useEffect(() => {
    if (party.kicked) forgetJoin(code)
  }, [party.kicked, code])

  if (party.fatal)
    return (
      <div>
        <TopBar back="/" backLabel="Back to games" />
        <div className="mt-10 text-center">
          <h1 className="title text-2xl">{party.fatal}</h1>
          <div className="mt-6 flex justify-center gap-2">
            {party.kicked && (
              <Button size="lg" onClick={onRejoin}>
                Join again
              </Button>
            )}
            <Button size="lg" variant={party.kicked ? 'secondary' : 'primary'} onClick={() => navigate('/party')}>
              Start a party
            </Button>
          </div>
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
      ) : room.phase === 'playing' && room.start?.kind === 'deepcut' ? (
        <OnlineDeepCut room={room} you={you} send={party.send} onLeave={leave} offset={party.offset} />
      ) : room.phase === 'playing' && room.start?.kind === 'bidfive' ? (
        <OnlineBidFive room={room} you={you} send={party.send} onLeave={leave} offset={party.offset} />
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
const DEFAULT_DC: OnlineDeepCutSetup = { league: 'nba', from: 0, to: 0, stat: 'pts', basis: 'pergame', mode: 'sum', depth: 50, showValues: false, timer: 0 }

const DEFAULT_BID: OnlineBidSetup = { league: 'nba', pool: 'alltime', hint: 'clues', budget: 100, timer: 0 }

type PartyGame = 'roulette' | 'deepcut' | 'bidfive'
const GAMES: PartyGame[] = ['roulette', 'deepcut', 'bidfive']
const GAME_NAME: Record<PartyGame, string> = { roulette: 'Rank Roulette', deepcut: 'Deep Cut', bidfive: 'Blind Bid Five' }
const GAME_TAB: Record<PartyGame, string> = { roulette: 'Roulette', deepcut: 'Deep Cut', bidfive: 'Bid Five' }

/** The host's choices for every game, so switching games keeps each one's settings. */
interface PartySettings {
  game: PartyGame
  roulette: Setup
  deepcut: OnlineDeepCutSetup
  bidfive: OnlineBidSetup
}

function readSettings(raw: unknown): PartySettings | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Partial<PartySettings>
  if (o.game && GAMES.includes(o.game)) return { game: o.game, roulette: o.roulette ?? DEFAULT_SETUP, deepcut: o.deepcut ?? DEFAULT_DC, bidfive: o.bidfive ?? DEFAULT_BID }
  // the first build sent Roulette's settings on their own
  return { game: 'roulette', roulette: raw as Setup, deepcut: DEFAULT_DC, bidfive: DEFAULT_BID }
}

function Lobby({ room, you, send, onLeave }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void }) {
  const host = room.hostId === you
  const [mine, setMine] = useState<PartySettings>(() => readSettings(room.settings) ?? readSettings(store.get<PartySettings | null>('party.settings', null)) ?? { game: 'roulette', roulette: DEFAULT_SETUP, deepcut: DEFAULT_DC, bidfive: DEFAULT_BID })
  const settings = host ? mine : readSettings(room.settings)
  const game = settings?.game ?? 'roulette'
  const league = useLeague(settings ? settings[game].league : 'nba')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [shared, setShared] = useState<string | null>(null)

  const publish = (next: PartySettings) => {
    setMine(next)
    store.set('party.settings', next)
    send({ type: 'settings', settings: next })
  }
  // a guest keeps a copy of the host's settings, so they carry on if hosting passes to them
  useEffect(() => {
    if (host) return
    const r = readSettings(room.settings)
    if (r) setMine(r)
  }, [host, room.settings])
  const updateRoulette = (patch: Partial<Setup>) => publish({ ...mine, roulette: { ...mine.roulette, ...patch } })
  const updateDeepCut = (patch: Partial<OnlineDeepCutSetup>) => publish({ ...mine, deepcut: { ...mine.deepcut, ...patch } })
  const updateBid = (patch: Partial<OnlineBidSetup>) => publish({ ...mine, bidfive: { ...mine.bidfive, ...patch } })

  // the host fills in a season range the league actually has, and tells everyone
  useEffect(() => {
    if (!host || league.status !== 'ready') return
    if (game === 'bidfive') {
      if (!room.settings) send({ type: 'settings', settings: mine })
      return
    }
    const ss = league.data.meta.seasons
    const lo = ss[0].season
    const hi = ss[ss.length - 1].season
    const cur = mine[game] as Setup | OnlineDeepCutSetup
    if (cur.from && cur.from >= lo && cur.to <= hi) {
      if (!room.settings || !readSettings(room.settings)?.deepcut) send({ type: 'settings', settings: mine })
      return
    }
    if (game === 'roulette') updateRoulette({ from: Math.max(lo, hi - 9), to: hi })
    else {
      const latest = [...ss].reverse().find((x) => x.complete)?.season ?? hi
      updateDeepCut({ from: latest, to: latest })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, league.status, game, mine[game].league])

  const url = `${siteUrl()}/party/?code=${room.code}`
  const me = room.members.find((m) => m.id === you)?.name
  const invite = async () => {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> }
    if (nav.share && matchMedia('(pointer: coarse)').matches) {
      try {
        const who = host ? (me ?? 'I') : `${hostName(room)}’s party`
        const text = host ? `${who} invited you to play ${GAME_NAME[game]} on Sprivia. Code ${room.code}.` : `Join ${who} on Sprivia: ${GAME_NAME[game]}. Code ${room.code}.`
        await nav.share({ title: 'Sprivia party', text, url })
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
  const dcStatOk = (data: LeagueData) => mine.deepcut.stat === 'random' || availableStats(data.meta, mine.deepcut.from, mine.deepcut.to).includes(mine.deepcut.stat)
  const start = async (data: LeagueData) => {
    setBusy(true)
    setErr(null)
    try {
      const players = online.map(({ id, name, color }) => ({ id, name, color }))
      const next =
        game === 'roulette' ? await buildRouletteStart(mine.roulette, data, players) : game === 'deepcut' ? await buildDeepCutStart(mine.deepcut, data, players) : await buildBidStart(mine.bidfive, players)
      send({ type: 'start', start: next })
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
          <p className="mt-0.5 truncate text-[13px] text-dim">
            {siteUrl().replace(/^https?:\/\//, '')} · code <span className="tabnum font-medium tracking-[0.12em] text-ink">{room.code}</span>
          </p>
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
        <h2 className="label mb-2 ml-1">{host ? 'Game' : `Game · ${GAME_NAME[game]}`}</h2>
        {host && (
          <Segmented
            label="Game"
            className="mb-4"
            value={game}
            onChange={(g) => publish({ ...mine, game: g })}
            options={GAMES.map((g) => ({ value: g, label: GAME_TAB[g] }))}
          />
        )}
        {!settings || league.status !== 'ready' ? (
          league.status === 'error' ? <ErrorBox error={league.error} /> : <Spinner />
        ) : game === 'roulette' ? (
          host ? (
            <RouletteSettings setup={settings.roulette} data={league.data} onChange={updateRoulette} />
          ) : (
            <SettingsSummary setup={settings.roulette} data={league.data} />
          )
        ) : game === 'deepcut' ? (
          host ? (
            <DeepCutSettings setup={settings.deepcut} data={league.data} onChange={updateDeepCut} />
          ) : (
            <SummaryCard text={deepCutSummary(settings.deepcut, league.data)} notes={deepCutNotes(settings.deepcut)} />
          )
        ) : host ? (
          <BidSettings setup={settings.bidfive} onChange={updateBid} />
        ) : (
          <SummaryCard text={bidSummary(settings.bidfive)} notes={bidNotes(settings.bidfive)} />
        )}
        {game === 'bidfive' && online.length < 2 && <p className="mt-2 ml-1 text-[13px] text-dim">Blind Bid Five needs at least 2 players.</p>}
        {!host && <p className="mt-2 ml-1 text-[13px] text-dim">{hostName(room)} picks the game and settings.</p>}
      </div>
      {err != null && <ErrorBox error={err} />}

      <BottomBar>
        {host ? (
          <Button
            size="lg"
            className="w-full justify-between"
            disabled={busy || league.status !== 'ready' || !settings || (game === 'deepcut' && league.status === 'ready' && !dcStatOk(league.data)) || (game === 'bidfive' && online.length < 2)}
            onClick={() => league.status === 'ready' && start(league.data)}
          >
            <span className="truncate">{busy ? (game === 'deepcut' ? 'Building the list…' : game === 'bidfive' ? 'Dealing…' : 'Spinning up…') : `Start ${GAME_NAME[game]}`}</span>
            <span className="shrink-0 text-sm font-normal opacity-60">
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

function deepCutSummary(setup: OnlineDeepCutSetup, data: LeagueData) {
  const basis: Basis = setup.league === 'nba' ? setup.basis : 'total'
  const multi = setup.to > setup.from
  const statWords = setup.stat === 'random' ? 'a surprise stat' : statName(setup.league, setup.stat, basis).toLowerCase()
  const [lead, value] = seasonsPhraseParts(data.meta, setup.from, setup.to)
  const modeWords = multi ? (setup.mode === 'best' ? 'best single season' : setup.mode === 'random' ? 'one random season' : basis === 'pergame' ? 'averaged' : 'added up') : null
  return (
    <>
      Name the <U>top {setup.depth}</U> <U>{data.meta.name}</U> players in <U>{statWords}</U> {lead && `${lead} `}
      <U>{value}</U>
      {modeWords && (
        <>
          , <U>{modeWords}</U>
        </>
      )}
      . Take turns{setup.timer ? (
        <>
          , <U>{setup.timer} seconds</U> each
        </>
      ) : null}
      .
    </>
  )
}
const deepCutNotes = (setup: OnlineDeepCutSetup) => [`#1 scores 1 point, #${setup.depth} scores ${setup.depth}`, `${STRIKES} strikes and you’re out`, ...(setup.timer ? ['Running out of time is a strike'] : [])]

function DeepCutSettings({ setup, data, onChange }: { setup: OnlineDeepCutSetup; data: LeagueData; onChange: (p: Partial<OnlineDeepCutSetup>) => void }) {
  const meta = data.meta
  const basis: Basis = setup.league === 'nba' ? setup.basis : 'total'
  const multi = setup.to > setup.from
  const statOk = setup.stat === 'random' || availableStats(meta, setup.from, setup.to).includes(setup.stat)
  return (
    <div className="space-y-4">
      <LeagueSwitch value={setup.league} onChange={(l) => onChange({ league: l, stat: l === 'nba' ? 'pts' : 'rush_yds', from: 0, to: 0 })} />
      <SummaryCard text={deepCutSummary(setup, data)} notes={deepCutNotes(setup)} />
      <ListGroup footer={statOk ? undefined : 'That stat wasn’t recorded in these seasons. Pick another stat or other seasons.'}>
        <StatRow meta={meta} from={setup.from} to={setup.to} value={setup.stat} basis={basis} onChange={(stat) => onChange({ stat })} />
        <SeasonsRow meta={meta} from={setup.from} to={setup.to} onChange={(from, to) => onChange({ from, to })} />
        <ChoiceRow label="List length" value={setup.depth} onChange={(depth) => onChange({ depth })} options={DEPTHS.map((d) => ({ value: d, label: `Top ${d}` }))} />
        <ChoiceRow label="Turn timer" value={setup.timer} onChange={(timer) => onChange({ timer })} options={TIMERS.map((t) => ({ value: t, label: t ? `${t} seconds` : 'Off', ...(t ? {} : { note: 'The host can skip someone who’s gone' }) }))} />
      </ListGroup>
      <ListGroup label="Scoring">
        {setup.league === 'nba' && <ChoiceRow label="Count" value={setup.basis} onChange={(b) => onChange({ basis: b })} options={BASIS_OPTIONS} />}
        {multi && <ChoiceRow label="Across seasons" title="Ranking across several seasons" value={setup.mode} onChange={(mode) => onChange({ mode })} options={MODE_OPTIONS(setup.league, basis)} />}
        <ChoiceRow
          label="Hints"
          value={setup.showValues ? 'on' : 'off'}
          onChange={(v) => onChange({ showValues: v === 'on' })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'Show stat values', note: 'Each empty slot shows the number to aim for' },
          ]}
        />
      </ListGroup>
    </div>
  )
}

function bidSummary(setup: OnlineBidSetup) {
  return (
    <>
      Each manager gets <U>${setup.budget}</U> to draft a starting five of <U>{setup.pool === 'alltime' ? 'all-time' : 'current'}</U> <U>{setup.league.toUpperCase()}</U> players, hinted by{' '}
      <U>{setup.hint === 'stat' ? 'their best season' : 'trivia clues'}</U>. Bid in turns{setup.timer ? (
        <>
          , <U>{setup.timer} seconds</U> each
        </>
      ) : null}
      .
    </>
  )
}
const bidNotes = (setup: OnlineBidSetup) => [`About $${Math.max(1, Math.round(setup.budget / 5))} per position`, `${PASSES} passes each`, 'Highest total rating wins']

function BidSettings({ setup, onChange }: { setup: OnlineBidSetup; onChange: (p: Partial<OnlineBidSetup>) => void }) {
  return (
    <div className="space-y-4">
      <LeagueSwitch value={setup.league} onChange={(league) => onChange({ league })} />
      <SummaryCard text={bidSummary(setup)} notes={bidNotes(setup)} />
      <ListGroup footer={setup.league === 'nfl' && setup.pool === 'alltime' ? 'NFL stats start in 1999, so all-time means 1999 on.' : undefined}>
        <ChoiceRow label="Budget" title="Budget per manager" value={setup.budget} onChange={(budget) => onChange({ budget })} options={BUDGETS.map((b) => ({ value: b, label: `$${b}` }))} />
        <ChoiceRow
          label="Player pool"
          value={setup.pool}
          onChange={(pool) => onChange({ pool })}
          options={[
            { value: 'alltime', label: 'All-time', note: setup.league === 'nba' ? 'Every era since 1950-51' : 'Every season since 1999' },
            { value: 'current', label: 'Current', note: 'Players active this season' },
          ]}
        />
        <ChoiceRow
          label="Hints"
          value={setup.hint}
          onChange={(hint) => onChange({ hint })}
          options={[
            { value: 'clues', label: 'Trivia clues', note: 'A different clue each time a player comes up' },
            { value: 'stat', label: 'Best-season stat line', note: 'Their best season’s numbers' },
          ]}
        />
        <ChoiceRow
          label="Turn timer"
          value={setup.timer}
          onChange={(timer) => onChange({ timer })}
          options={TIMERS.map((t) => ({ value: t, label: t ? `${t} seconds` : 'Off', note: t ? 'Out of time: drop out, pass, or bid the minimum' : 'The host can skip someone who’s gone' }))}
        />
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

// --- Deep Cut

function OnlineDeepCut({ room, you, send, onLeave, offset }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void; offset: number }) {
  const start = room.start as DeepCutStart
  const setup = start.setup
  const basis: Basis = setup.league === 'nba' ? setup.basis : 'total'
  const league = useLeague(setup.league)
  const [ranking, setRanking] = useState<Ranking | null>(null)
  const [err, setErr] = useState<unknown>(null)

  // the frozen list, with misses explained from the live data (like a daily)
  useEffect(() => {
    let live = true
    setRanking(null)
    loadSeasons(setup.league, start.seasons)
      .then((seasons) => frozenRanking(buildRanking(setup.league, setup.stat, basis, start.mode, seasons), start.entries, start.depth))
      .then(
        (r) => live && setRanking(r),
        (e) => live && setErr(e),
      )
    return () => {
      live = false
    }
  }, [start, setup, basis])

  const replay = useMemo(() => (ranking ? replayDeepCut(start, room.log, (id) => ranking.explain(id), room.startedAt ?? 0) : null), [start, room.log, room.startedAt, ranking])

  if (err != null || league.status === 'error') return <ErrorBox error={err ?? (league.status === 'error' ? league.error : null)} />
  if (!replay || !ranking || league.status !== 'ready') return <Spinner label="Building the list" />
  const { state, turnStart } = replay
  const data = league.data
  const host = room.hostId === you
  const me = start.players.findIndex((p) => p.id === you)
  const myTurn = !state.over && me === state.turn
  const n = state.log.length
  const current = start.players[state.turn]
  const how = ranking.seasons.length > 1 ? (ranking.mode === 'best' ? ' · best season' : basis === 'pergame' ? ' · average' : ' · combined') : ''
  const game: DeepCutGame = {
    setup,
    ranking,
    title: statTitle(setup.league, setup.stat, basis),
    rangeLabel: seasonRangeLabel(data.meta.seasons, ranking.seasons) + how,
    state,
    last: state.log[state.log.length - 1],
  }
  const banner = (
    <TurnBanner
      key={n}
      mine={myTurn}
      name={current.name}
      color={current.color}
      offline={!(room.members.find((m) => m.id === current.id)?.online ?? false)}
      watching={me < 0}
      deadline={setup.timer ? turnStart + setup.timer * 1000 : null}
      limit={setup.timer * 1000}
      offset={offset}
      onExpire={me >= 0 ? () => send({ type: 'act', payload: { t: 'timeout', n } }) : undefined}
      onSkip={host && !myTurn ? () => confirm(`Skip ${current.name}’s turn? It counts as a strike.`) && send({ type: 'host-act', payload: { t: 'skip', n } }) : undefined}
    />
  )
  return (
    <DeepCutPlay
      game={game}
      data={data}
      onChange={() => {}}
      onAgain={() => {}}
      onSetup={onLeave}
      backLabel="Leave party"
      online={{
        myTurn,
        banner,
        onPick: (p) => send({ type: 'act', payload: { t: 'guess', n, id: p.id } }),
        onForfeit: () => confirm('End your run? You won’t get any more turns this game.') && send({ type: 'act', payload: { t: 'forfeit', n } }),
      }}
      renderResults={(g) => <OnlineDeepCutResults game={g} room={room} you={you} send={send} onLeave={onLeave} />}
    />
  )
}

/** Whose turn it is, with the countdown. Remounts each turn (keyed by move count). */
function TurnBanner({
  mine,
  name,
  color,
  offline,
  watching,
  deadline,
  limit,
  offset,
  onExpire,
  onSkip,
}: {
  mine: boolean
  name: string
  color: string
  offline: boolean
  watching: boolean
  deadline: number | null
  limit: number
  offset: number
  onExpire?: () => void
  onSkip?: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const claimed = useRef(0)
  useEffect(() => {
    if (deadline == null) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [deadline])
  const left = deadline == null ? null : Math.max(0, deadline - (now + offset))
  // past the deadline (with a little slack for clock drift), any phone in the game claims the timeout;
  // the room's timestamps decide whether it counts, so claim again in a moment if it didn't
  useEffect(() => {
    if (deadline == null || !onExpire || now + offset < deadline + 400) return
    if (Date.now() - claimed.current < 2500) return
    claimed.current = Date.now()
    onExpire()
  }, [now, deadline, offset, onExpire])
  const secs = left == null ? null : Math.ceil(left / 1000)
  const urgent = secs != null && secs <= 10
  return (
    <div className={`overflow-hidden rounded-2xl ${mine ? 'bg-ink text-inverse' : 'bg-fill'}`}>
      <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
        <Dot color={color} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold">{mine ? 'Your turn' : `${name} is up`}</span>
          {!mine && (
            <span className="block text-[13px] text-dim">
              {offline ? 'Offline right now' : watching ? 'You’re watching this game' : 'Wait for your turn'}
            </span>
          )}
        </span>
        {secs != null && <span className={`tabnum text-[22px] font-semibold ${urgent ? 'text-bad' : ''}`}>{secs}s</span>}
        {onSkip && (offline || deadline == null) && (
          <button onClick={onSkip} className="shrink-0 text-[13px] font-medium underline underline-offset-2">
            Skip
          </button>
        )}
      </div>
      {left != null && limit > 0 && (
        <div className="h-1 bg-[color-mix(in_srgb,currentColor_12%,transparent)]">
          <div className={`h-full ${urgent ? 'bg-bad' : 'bg-accent'}`} style={{ width: `${(left / limit) * 100}%`, transition: 'width 250ms linear' }} />
        </div>
      )}
    </div>
  )
}

function OnlineDeepCutResults({ game, room, you, send, onLeave }: { game: DeepCutGame; room: RoomSnapshot; you: string; send: Send; onLeave: () => void }) {
  const { state } = game
  const host = room.hostId === you
  const order = dcStandings(state)
  const tie = order.length > 1 && order[0].score === order[1].score
  const headline = order.length === 1 ? `${order[0].score} points` : tie ? 'A tie at the top' : `${order[0].name} wins`
  const model: ResultModel = {
    game: `Deep Cut ${state.depth} · online`,
    context: `${game.title} · ${game.rangeLabel}`,
    headline,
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
  }
  return (
    <div className="mt-4 space-y-4">
      <h2 className="title text-[28px] leading-tight">{headline}</h2>
      {order.length > 1 && (
        <section className="card divide-y divide-line-soft overflow-hidden">
          {order.map((p, i) => (
            <div key={p.index} className="flex min-h-[54px] items-center justify-between px-4">
              <span className="flex items-center gap-2.5 text-base">
                <span className="tabnum w-4 text-sm text-dim">{i + 1}</span>
                <Dot color={p.color} />
                {p.name}
                {room.start?.players[p.index]?.id === you && <span className="text-dim">(you)</span>}
              </span>
              <span className="tabnum text-xl font-semibold">{p.score}</span>
            </div>
          ))}
        </section>
      )}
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

// --- Blind Bid Five

function OnlineBidFive({ room, you, send, onLeave, offset }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void; offset: number }) {
  const start = room.start as BidStart
  const setup = start.setup
  const [photos, setPhotos] = useState<Map<string, PlayerInfo> | null>(null)
  useEffect(() => {
    loadPlayers(setup.league).then(setPhotos, () => setPhotos(new Map()))
  }, [setup.league])
  const { state, moves, turnStart } = useMemo(() => replayBid(start, room.log, room.startedAt ?? 0), [start, room.log, room.startedAt])

  // like a one-phone draft: the next draft on this phone skips these players and moves on to fresh clues
  const over = state.phase === 'over'
  useEffect(() => {
    if (!over) return
    store.set(shownKey(setup), state.shown)
    store.set(cluesKey(setup.league), { ...store.get<Record<string, number>>(cluesKey(setup.league), {}), ...state.clueHistory })
  }, [over, setup, state.shown, state.clueHistory])

  const host = room.hostId === you
  const me = start.players.findIndex((p) => p.id === you)
  const a = state.auction
  const current = state.phase === 'auction' && a?.turn != null ? start.players[a.turn] : null
  const banner = current && (
    <TurnBanner
      key={moves}
      mine={a!.turn === me}
      name={current.name}
      color={current.color}
      offline={!(room.members.find((m) => m.id === current.id)?.online ?? false)}
      watching={me < 0}
      deadline={setup.timer ? turnStart + setup.timer * 1000 : null}
      limit={setup.timer * 1000}
      offset={offset}
      onExpire={me >= 0 ? () => send({ type: 'act', payload: { t: 'timeout', n: moves } }) : undefined}
      onSkip={host && a!.turn !== me ? () => confirm(`Skip ${current.name}’s turn? They drop out, pass, or bid the minimum.`) && send({ type: 'host-act', payload: { t: 'skip', n: moves } }) : undefined}
    />
  )
  const toMove = (action: BidAction): BidMove => (action.type === 'bid' ? { t: 'bid', n: moves, amount: action.amount } : { t: action.type, n: moves })

  return (
    <Draft
      state={state}
      setState={() => {}}
      players={photos}
      onExit={onLeave}
      onAgain={() => {}}
      online={{ me, host, hostName: hostName(room), banner, onAct: (action) => send({ type: 'act', payload: toMove(action) }), onNext: () => send({ type: 'host-act', payload: { t: 'next', n: moves } }) }}
      renderResults={(s) => <BidResults state={s} players={photos} onAgain={() => {}} onExit={onLeave} backLabel="Leave party" actions={<PartyEndActions room={room} you={you} send={send} onLeave={onLeave} />} />}
    />
  )
}

/** The end of an online game: the host takes everyone back to the lobby; everyone else waits or leaves. */
function PartyEndActions({ room, you, send, onLeave }: { room: RoomSnapshot; you: string; send: Send; onLeave: () => void }) {
  return room.hostId === you ? (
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
  )
}
