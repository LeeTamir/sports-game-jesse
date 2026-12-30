import { useCallback, useEffect, useRef, useState } from 'react'
import { partySocketUrl } from './api'
import type { ClientMsg, RoomSnapshot, ServerMsg } from './protocol'

export type Conn = 'connecting' | 'open' | 'reconnecting'

export interface PartyState {
  conn: Conn
  room: RoomSnapshot | null
  you: string | null
  /** why we can't be in the room (full, removed, ended); set once and final */
  fatal: string | null
  /** the host removed us (we may join again) */
  kicked: boolean
  /** the last refused move, shown briefly */
  notice: string | null
  /** the room's clock minus this phone's (ms), for turn timers */
  offset: number
}

function reduce(room: RoomSnapshot, msg: ServerMsg): RoomSnapshot {
  switch (msg.type) {
    case 'members':
      return { ...room, members: msg.members, hostId: msg.hostId }
    case 'settings':
      return { ...room, settings: msg.settings }
    case 'started':
      return { ...room, phase: 'playing', start: msg.start, startedAt: msg.at, log: [], sealed: {} }
    case 'log': {
      const sealed = { ...room.sealed }
      if (msg.entry.t === 'unseal') delete sealed[msg.entry.group]
      return { ...room, log: [...room.log, msg.entry], sealed }
    }
    case 'sealed': {
      const list = room.sealed[msg.group] ?? []
      return list.includes(msg.by) ? room : { ...room, sealed: { ...room.sealed, [msg.group]: [...list, msg.by] } }
    }
    case 'lobby':
      return { ...room, phase: 'lobby', start: null, startedAt: null, log: [], sealed: {} }
    default:
      return room
  }
}

const FATAL = new Set(['This party is full.', 'This party has ended.', 'Bad device.'])

/**
 * A live connection to a party room. Says hello on every (re)connect and gets the whole room back,
 * so a phone that slept or lost signal catches up. Reconnects with backoff, and straight away when
 * the page becomes visible again.
 */
export function useParty(code: string, device: string, name: string, enabled: boolean): PartyState & { send: (m: ClientMsg) => void; leave: () => void } {
  const [state, setState] = useState<PartyState>({ conn: 'connecting', room: null, you: null, fatal: null, kicked: false, notice: null, offset: 0 })
  const ws = useRef<WebSocket | null>(null)
  const stopped = useRef(false)
  const tries = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nameRef = useRef(name)
  const reconnect = useRef<() => void>(() => {})
  useEffect(() => {
    nameRef.current = name
  }, [name])

  const connect = useCallback(() => {
    if (stopped.current) return
    if (ws.current && ws.current.readyState <= WebSocket.OPEN) return
    const sock = new WebSocket(partySocketUrl(code))
    ws.current = sock
    sock.onopen = () => {
      tries.current = 0
      sock.send(JSON.stringify({ type: 'hello', device, name: nameRef.current } satisfies ClientMsg))
    }
    sock.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMsg
      if (msg.type === 'welcome') return setState((s) => ({ ...s, conn: 'open', room: msg.room, you: msg.you, offset: msg.now - Date.now() }))
      if (msg.type === 'kicked') {
        stopped.current = true
        return setState((s) => ({ ...s, fatal: 'The host removed you from this party.', kicked: true }))
      }
      if (msg.type === 'error') {
        if (FATAL.has(msg.message)) stopped.current = true
        return setState((s) => (FATAL.has(msg.message) ? { ...s, fatal: msg.message } : { ...s, notice: msg.message }))
      }
      if (msg.type === 'pong') return setState((s) => ({ ...s, offset: msg.now - Date.now() }))
      setState((s) => (s.room ? { ...s, room: reduce(s.room, msg) } : s))
    }
    sock.onclose = () => {
      if (ws.current === sock) ws.current = null
      if (stopped.current) return
      setState((s) => ({ ...s, conn: 'reconnecting' }))
      const wait = Math.min(8000, 500 * 2 ** tries.current++)
      timer.current = setTimeout(() => reconnect.current(), wait)
    }
  }, [code, device])

  useEffect(() => {
    reconnect.current = connect
  }, [connect])

  useEffect(() => {
    if (!enabled) return
    stopped.current = false
    connect()
    const wake = () => {
      if (document.visibilityState !== 'visible' || stopped.current) return
      if (timer.current) clearTimeout(timer.current)
      tries.current = 0
      connect()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    // keeps proxies from closing a quiet connection
    const ping = setInterval(() => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify({ type: 'ping' })), 25_000)
    return () => {
      stopped.current = true
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      clearInterval(ping)
      if (timer.current) clearTimeout(timer.current)
      ws.current?.close()
    }
  }, [enabled, connect])

  useEffect(() => {
    if (!state.notice) return
    const t = setTimeout(() => setState((s) => ({ ...s, notice: null })), 3500)
    return () => clearTimeout(t)
  }, [state.notice])

  const send = useCallback((m: ClientMsg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m))
    else setState((s) => ({ ...s, notice: 'Reconnecting… try again in a moment.' }))
  }, [])

  const leave = useCallback(() => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'leave' } satisfies ClientMsg))
    stopped.current = true
  }, [])

  return { ...state, send, leave }
}
