/**
 * Online parties: the messages between a phone and its party room (worker/src/party.ts).
 *
 * The room doesn't know any game's rules. The host's start message carries everything a game needs
 * (its players and, for Roulette, every round with its frozen answer list); after that the room keeps
 * an ordered log of moves and every phone replays it with the same pure engine code, so all of them
 * show the same game. Two extras the games need:
 * - host-only moves (Roulette's "next round"), marked host: true in the log;
 * - sealed moves (simultaneous Roulette guesses): the room holds them until every player in the game
 *   has sent one for the group, or the host opens the group early, then logs them all at once. Until
 *   then the others only hear that a move came in, not what it was.
 *
 * Bundled into the worker too, so no DOM.
 */

export const PARTY_MAX = 8
/** Room codes: five characters with no 0/O or 1/I to confuse. */
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/
export const NAME_MAX = 16
export const GROUP_RE = /^[\w-]{1,24}$/

export interface Member {
  /** the device id (a random id the browser made up) */
  id: string
  name: string
  color: string
  online: boolean
}

export interface StartPlayer {
  id: string
  name: string
  color: string
}

/** What a game starts from. Each game adds its own fields; the room only reads players. */
export interface GameStart {
  kind: string
  players: StartPlayer[]
}

/** at: the room's clock (ms) when the move was logged, so every phone agrees on turn timers. */
export type LogEntry = { t: 'act'; by: string; host: boolean; payload: unknown; at: number } | { t: 'unseal'; group: string; items: { by: string; payload: unknown }[]; at: number }

export interface RoomSnapshot {
  code: string
  hostId: string
  members: Member[]
  phase: 'lobby' | 'playing'
  settings: unknown
  start: GameStart | null
  /** the room's clock when the game started */
  startedAt: number | null
  log: LogEntry[]
  /** who has a sealed move waiting, per group */
  sealed: Record<string, string[]>
}

export type ClientMsg =
  | { type: 'hello'; device: string; name: string }
  | { type: 'settings'; settings: unknown }
  | { type: 'start'; start: GameStart }
  | { type: 'act'; payload: unknown }
  | { type: 'host-act'; payload: unknown }
  | { type: 'seal'; group: string; payload: unknown }
  | { type: 'unseal'; group: string }
  | { type: 'lobby' }
  | { type: 'kick'; id: string }
  | { type: 'leave' }
  | { type: 'ping' }

export type ServerMsg =
  | { type: 'welcome'; you: string; room: RoomSnapshot; now: number }
  | { type: 'members'; members: Member[]; hostId: string }
  | { type: 'settings'; settings: unknown }
  | { type: 'started'; start: GameStart; at: number }
  | { type: 'log'; entry: LogEntry }
  | { type: 'sealed'; group: string; by: string }
  | { type: 'lobby' }
  | { type: 'kicked' }
  | { type: 'error'; message: string }
  | { type: 'pong'; now: number }

/** What the join screen shows before connecting. */
export interface PartyInfo {
  code: string
  host: string
  players: number
  phase: 'lobby' | 'playing'
  full: boolean
}
