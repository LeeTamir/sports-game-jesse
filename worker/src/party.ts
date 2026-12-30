/**
 * One online party: a Durable Object per room code. Phones connect over WebSocket; the room keeps
 * who's in it, the host's game settings, the game's start message and its ordered log of moves, and
 * passes every change to everyone. It knows no game rules (see web/src/party/protocol.ts).
 *
 * Uses WebSocket hibernation, so an idle room costs nothing: state lives in storage and each socket
 * remembers its player through its attachment. A room is deleted after a day without activity. If
 * the host drops for more than 30 seconds, the longest-standing player online takes over.
 */
import { DurableObject } from 'cloudflare:workers'
import { PLAYER_COLORS } from '../../web/src/engine/types'
import { GROUP_RE, NAME_MAX, PARTY_MAX, type ClientMsg, type GameStart, type LogEntry, type Member, type PartyInfo, type RoomSnapshot, type ServerMsg } from '../../web/src/party/protocol'

interface StoredMember {
  id: string
  name: string
  color: string
  joined: number
}

interface Room {
  code: string
  created: number
  active: number
  hostId: string
  members: StoredMember[]
  kicked: string[]
  phase: 'lobby' | 'playing'
  settings: unknown
  start: GameStart | null
  startedAt: number | null
  log: LogEntry[]
  sealed: Record<string, { by: string; payload: unknown }[]>
  /** groups already opened: no more sealed moves for them */
  opened: string[]
  /** when the host's last connection closed (null while they're here) */
  hostAway: number | null
}

const IDLE_MS = 24 * 3600_000
const HOST_GRACE_MS = 30_000
const MAX_MESSAGE = 300_000
const MAX_LOG = 2000
const DEVICE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const cleanName = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '') || 'Player'

export class PartyRoom extends DurableObject {
  private room: Room | null = null

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<Room>('room')) ?? null
    })
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/init' && req.method === 'POST') {
      if (this.room) return new Response('taken', { status: 409 })
      const { code, device } = (await req.json()) as { code: string; device: string }
      const now = Date.now()
      this.room = { code, created: now, active: now, hostId: device, members: [], kicked: [], phase: 'lobby', settings: null, start: null, startedAt: null, log: [], sealed: {}, opened: [], hostAway: null }
      await this.save()
      return new Response('created', { status: 201 })
    }
    if (!this.room) return new Response('no such party', { status: 404 })
    if (url.pathname === '/info') {
      const r = this.room
      const info: PartyInfo = { code: r.code, host: r.members.find((m) => m.id === r.hostId)?.name ?? '', players: r.members.length, phase: r.phase, full: r.members.length >= PARTY_MAX }
      return Response.json(info)
    }
    if (req.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      this.ctx.acceptWebSocket(pair[1])
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    return new Response('not found', { status: 404 })
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const r = this.room
    if (!r) return this.send(ws, { type: 'error', message: 'This party has ended.' }, true)
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return this.send(ws, { type: 'error', message: 'Message too large.' })
    let msg: ClientMsg
    try {
      msg = JSON.parse(data) as ClientMsg
    } catch {
      return this.send(ws, { type: 'error', message: 'Bad message.' })
    }
    if (msg.type === 'ping') return this.send(ws, { type: 'pong', now: Date.now() })
    if (msg.type === 'hello') return this.hello(ws, msg)

    const me = (ws.deserializeAttachment() as { id: string } | null)?.id
    if (!me || !r.members.some((m) => m.id === me)) return this.send(ws, { type: 'error', message: 'Say hello first.' })
    const host = me === r.hostId
    const inGame = r.phase === 'playing' && !!r.start?.players.some((p) => p.id === me)
    const deny = (message: string) => this.send(ws, { type: 'error', message })

    switch (msg.type) {
      case 'settings':
        if (!host || r.phase !== 'lobby') return deny('Only the host can change the settings.')
        r.settings = msg.settings
        this.broadcast({ type: 'settings', settings: r.settings })
        break
      case 'start': {
        if (!host || r.phase !== 'lobby') return deny('Only the host can start.')
        const start = msg.start
        const ok = start && typeof start.kind === 'string' && Array.isArray(start.players) && start.players.length >= 1 && start.players.length <= PARTY_MAX && start.players.every((p) => r.members.some((m) => m.id === p?.id))
        if (!ok) return deny('That game can’t start.')
        const at = Date.now()
        Object.assign(r, { phase: 'playing', start, startedAt: at, log: [], sealed: {}, opened: [] })
        this.broadcast({ type: 'started', start, at })
        break
      }
      case 'act':
      case 'host-act':
        if (msg.type === 'host-act' ? !host || r.phase !== 'playing' : !inGame) return deny('Not your move.')
        if (!this.append({ t: 'act', by: me, host: msg.type === 'host-act', payload: msg.payload, at: Date.now() })) return deny('This game is too long.')
        break
      case 'seal': {
        const g = msg.group
        if (!inGame || typeof g !== 'string' || !GROUP_RE.test(g) || r.opened.includes(g)) return deny('Too late for that.')
        const list = (r.sealed[g] ??= [])
        if (list.some((x) => x.by === me)) return deny('Already in.')
        list.push({ by: me, payload: msg.payload })
        this.broadcast({ type: 'sealed', group: g, by: me })
        if (r.start!.players.every((p) => list.some((x) => x.by === p.id))) this.open(g)
        break
      }
      case 'unseal':
        if (!host || r.phase !== 'playing' || typeof msg.group !== 'string' || !GROUP_RE.test(msg.group) || r.opened.includes(msg.group)) return deny('Can’t open that.')
        this.open(msg.group)
        break
      case 'lobby':
        if (!host) return deny('Only the host can do that.')
        Object.assign(r, { phase: 'lobby', start: null, startedAt: null, log: [], sealed: {}, opened: [] })
        this.broadcast({ type: 'lobby' })
        break
      case 'kick': {
        if (!host || r.phase !== 'lobby' || msg.id === me) return deny('Can’t remove them.')
        r.members = r.members.filter((m) => m.id !== msg.id)
        r.kicked.push(msg.id)
        for (const s of this.socketsOf(msg.id)) this.send(s, { type: 'kicked' }, true)
        this.broadcastMembers()
        break
      }
      case 'leave':
        if (r.phase === 'lobby') {
          r.members = r.members.filter((m) => m.id !== me)
          if (host) this.handOver()
        }
        for (const s of this.socketsOf(me)) s.close(1000, 'left')
        this.broadcastMembers({ closing: ws, skip: ws })
        break
      default:
        return deny('Unknown message.')
    }
    await this.touch()
  }

  async webSocketClose(ws: WebSocket) {
    await this.gone(ws)
  }

  async webSocketError(ws: WebSocket) {
    await this.gone(ws)
  }

  async alarm() {
    const r = this.room
    if (!r) return
    const now = Date.now()
    if (now - r.active >= IDLE_MS) {
      for (const s of this.ctx.getWebSockets()) s.close(1000, 'party ended')
      await this.ctx.storage.deleteAll()
      this.room = null
      return
    }
    if (r.hostAway != null && now - r.hostAway >= HOST_GRACE_MS && !this.online(r.hostId)) {
      this.handOver()
      this.broadcastMembers()
    }
    await this.save()
  }

  // --- helpers

  private async hello(ws: WebSocket, msg: Extract<ClientMsg, { type: 'hello' }>) {
    const r = this.room!
    if (typeof msg.device !== 'string' || !DEVICE_RE.test(msg.device)) return this.send(ws, { type: 'error', message: 'Bad device.' }, true)
    if (r.kicked.includes(msg.device)) return this.send(ws, { type: 'kicked' }, true)
    let m = r.members.find((x) => x.id === msg.device)
    if (!m) {
      if (r.members.length >= PARTY_MAX) return this.send(ws, { type: 'error', message: 'This party is full.' }, true)
      const used = new Set(r.members.map((x) => x.color))
      m = { id: msg.device, name: cleanName(msg.name), color: PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0], joined: Date.now() }
      r.members.push(m)
    } else if (r.phase === 'lobby') m.name = cleanName(msg.name)
    ws.serializeAttachment({ id: m.id })
    if (m.id === r.hostId) r.hostAway = null
    // a host who never arrived (or left): the first one here takes over
    if (!r.members.some((x) => x.id === r.hostId)) r.hostId = m.id
    this.send(ws, { type: 'welcome', you: m.id, room: this.snapshot(), now: Date.now() })
    this.broadcastMembers({ skip: ws })
    await this.touch()
  }

  /** Logs a group's sealed moves in the order of the game's players, and closes the group. */
  private open(group: string) {
    const r = this.room!
    const list = r.sealed[group] ?? []
    const order = r.start?.players.map((p) => p.id) ?? []
    const items = [...list].sort((a, b) => order.indexOf(a.by) - order.indexOf(b.by))
    delete r.sealed[group]
    r.opened.push(group)
    this.append({ t: 'unseal', group, items, at: Date.now() })
  }

  private append(entry: LogEntry): boolean {
    const r = this.room!
    if (r.log.length >= MAX_LOG) return false
    r.log.push(entry)
    this.broadcast({ type: 'log', entry })
    return true
  }

  /** The host's seat goes to the longest-standing player online, or failing that the longest-standing one. */
  private handOver() {
    const r = this.room!
    const next = r.members.filter((m) => m.id !== r.hostId && this.online(m.id))[0] ?? r.members.find((m) => m.id !== r.hostId)
    if (next) r.hostId = next.id
    r.hostAway = null
  }

  private async gone(ws: WebSocket) {
    const r = this.room
    const me = (ws.deserializeAttachment() as { id: string } | null)?.id
    if (!r || !me) return
    if (me === r.hostId && !this.online(me, ws)) r.hostAway = Date.now()
    this.broadcastMembers({ closing: ws, skip: ws })
    await this.save()
  }

  private socketsOf(id: string, except?: WebSocket) {
    return this.ctx.getWebSockets().filter((s) => s !== except && (s.deserializeAttachment() as { id: string } | null)?.id === id)
  }

  private online(id: string, except?: WebSocket) {
    return this.socketsOf(id, except).length > 0
  }

  private members(except?: WebSocket): Member[] {
    return this.room!.members.map(({ id, name, color }) => ({ id, name, color, online: this.online(id, except) }))
  }

  private snapshot(): RoomSnapshot {
    const r = this.room!
    return {
      code: r.code,
      hostId: r.hostId,
      members: this.members(),
      phase: r.phase,
      settings: r.settings,
      start: r.start,
      startedAt: r.startedAt ?? null,
      log: r.log,
      sealed: Object.fromEntries(Object.entries(r.sealed).map(([g, l]) => [g, l.map((x) => x.by)])),
    }
  }

  private send(ws: WebSocket, msg: ServerMsg, close = false) {
    try {
      ws.send(JSON.stringify(msg))
      if (close) ws.close(1008, msg.type)
    } catch {
      // the socket is already gone
    }
  }

  /** To everyone who has said hello, except `skip`. */
  private broadcast(msg: ServerMsg, skip?: WebSocket) {
    const text = JSON.stringify(msg)
    for (const s of this.ctx.getWebSockets()) {
      if (s === skip || !s.deserializeAttachment()) continue
      try {
        s.send(text)
      } catch {
        // gone
      }
    }
  }

  /** The member list to everyone; `closing` is a socket on its way out, not counted as online. */
  private broadcastMembers({ closing, skip }: { closing?: WebSocket; skip?: WebSocket } = {}) {
    this.broadcast({ type: 'members', members: this.members(closing), hostId: this.room!.hostId }, skip)
  }

  private async touch() {
    this.room!.active = Date.now()
    await this.save()
  }

  private async save() {
    const r = this.room
    if (!r) return
    await this.ctx.storage.put('room', r)
    const next = Math.min(r.active + IDLE_MS, r.hostAway != null ? r.hostAway + HOST_GRACE_MS : Infinity)
    await this.ctx.storage.setAlarm(next)
  }
}
