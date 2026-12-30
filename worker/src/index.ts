/**
 * Sprivia scores API.
 *
 *   POST /v1/score  { board, device, picks }  -> { score, counts }
 *   GET  /v1/dist?board=                      -> { counts }
 *
 * A board is one ranked puzzle's leaderboard: a day's puzzle for one sport, or a practice puzzle
 * (see web/src/daily/board.ts). The browser sends its picks, not a score: the score is recomputed
 * from the puzzle's frozen answer key (the same scoring code the site uses), so a made-up number
 * can't be posted. Each device gets one score per board; the first one stands. counts is the
 * board's spread of scores, [score, players] pairs, which the site turns into "Top x%" and the
 * histogram. It's read from a running tally (kept by a trigger, see schema.sql), so a read costs a
 * row per distinct score, not a row per player.
 *
 * The first site build sent { game, date } (one daily of each kind a day); those still work.
 *
 * Online parties (party.ts), one Durable Object per room code:
 *   POST /v1/party           { device }  -> { code }   a new room, with this device as host
 *   GET  /v1/party/:code                 -> PartyInfo  for the join screen
 *   GET  /v1/party/:code/ws              WebSocket into the room
 */
import { boardId, dailyOpen, parseBoard, partFor, puzzlePath, type BoardRef } from '../../web/src/daily/board'
import { scoreDeepCut, scoreRoulette, type ScoreCounts } from '../../web/src/daily/score'
import { CODE_CHARS, CODE_RE } from '../../web/src/party/protocol'
import type { PartyRoom } from './party'

export { PartyRoom } from './party'
import { legacyLeague, type DailyDeepCut, type DailyGame, type DailyPuzzle, type DailyPuzzleV1, type DailyRoulette, type PoolPuzzle } from '../../web/src/daily/types'

interface Env {
  DB: D1Database
  PARTY: DurableObjectNamespace<PartyRoom>
  /** the site's data/ folder */
  DATA_BASE?: string
  /** older name: the site's data/daily folder */
  PUZZLE_BASE?: string
  ALLOWED_ORIGINS: string
}

const GAMES: DailyGame[] = ['deepcut', 'roulette']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DEVICE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID_RE = /^[\w.'-]{0,24}$/
/** scores one network can post per board (a household, a dorm) before it's refused */
const PER_IP = 25

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  const ok = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(origin)
  return ok
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
    : { Vary: 'Origin' }
}

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

/** The board a request names: { board } now, or the first build's { game, date }. */
function readBoard(board: unknown, game: unknown, date: unknown): BoardRef {
  if (board != null) {
    const ref = parseBoard(board)
    if (!ref) throw new HttpError(400, 'bad board')
    return ref
  }
  if (!GAMES.includes(game as DailyGame)) throw new HttpError(400, 'bad game')
  if (typeof date !== 'string' || !DATE_RE.test(date)) throw new HttpError(400, 'bad date')
  return { kind: 'daily', date, league: legacyLeague(game as DailyGame, date), game: game as DailyGame }
}

const dataBase = (env: Env) => (env.DATA_BASE ?? (env.PUZZLE_BASE ?? '').replace(/\/daily\/?$/, '')).replace(/\/$/, '')

/** Puzzles never change once written, so each one is fetched once per isolate and cached at the edge. */
type PuzzleFile = DailyPuzzle | DailyPuzzleV1 | PoolPuzzle
const puzzles = new Map<string, Promise<PuzzleFile | null>>()
function getPuzzle(env: Env, path: string, fresh = false): Promise<PuzzleFile | null> {
  let p = fresh ? undefined : puzzles.get(path)
  if (!p) {
    // ?v=2: the day files gained a game per sport; skip any edge copy of the older file.
    // fresh: past every cache, for a file that came back without the game asked for
    const url = `${dataBase(env)}/${path}?v=2${fresh ? `&t=${Date.now()}` : ''}`
    p = fetch(url, { cf: { cacheTtl: fresh ? 0 : 3600, cacheEverything: true } }).then((r) => (r.ok ? (r.json() as Promise<PuzzleFile>).catch(() => null) : null))
    p.then((v) => v ?? puzzles.delete(path), () => puzzles.delete(path))
    puzzles.set(path, p)
  }
  return p
}

async function ipHash(req: Request, salt: string): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ip}`))
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function counts(env: Env, board: string): Promise<ScoreCounts> {
  const { results } = await env.DB.prepare('SELECT score, n FROM tallies WHERE board = ?1 ORDER BY score').bind(board).all<{ score: number; n: number }>()
  return results.map((r) => [r.score, r.n])
}

async function postScore(req: Request, env: Env): Promise<{ score: number; counts: ScoreCounts }> {
  if (Number(req.headers.get('Content-Length') ?? 0) > 16_000) throw new HttpError(413, 'too large')
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) throw new HttpError(400, 'bad body')
  const ref = readBoard(body.board, body.game, body.date)
  if (ref.kind === 'daily' && !dailyOpen(ref.date)) throw new HttpError(400, 'that puzzle is closed')
  const device = body.device
  if (typeof device !== 'string' || !DEVICE_RE.test(device)) throw new HttpError(400, 'bad device')
  const picks = body.picks
  if (!Array.isArray(picks) || picks.length > 300 || !picks.every((p) => p === null || (typeof p === 'string' && ID_RE.test(p)))) throw new HttpError(400, 'bad picks')

  const path = puzzlePath(ref)
  let file = await getPuzzle(env, path)
  let part = file && partFor(ref, file)
  // a copy from before the file had this game (the site and this API deploy separately): look again
  if (file && !part) {
    file = await getPuzzle(env, path, true)
    part = file && partFor(ref, file)
  }
  if (!part) throw new HttpError(404, 'no such puzzle')
  const score = ref.game === 'deepcut' ? scoreDeepCut(part as DailyDeepCut, picks.map((p) => p ?? '')) : scoreRoulette(part as DailyRoulette, picks)
  if (score == null) throw new HttpError(400, 'game not finished')

  const board = boardId(ref)
  const existing = await env.DB.prepare('SELECT score FROM entries WHERE board = ?1 AND device = ?2').bind(board, device).first<{ score: number }>()
  if (existing) return { score: existing.score, counts: await counts(env, board) }

  const ip = await ipHash(req, board)
  const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM entries WHERE board = ?1 AND ip = ?2').bind(board, ip).first<{ c: number }>()
  if ((used?.c ?? 0) >= PER_IP) throw new HttpError(429, 'too many scores from this network for this puzzle')

  // the entries_tally trigger adds it to the running tally, only if the row went in
  await env.DB.prepare('INSERT OR IGNORE INTO entries (board, device, score, ip, created) VALUES (?1, ?2, ?3, ?4, ?5)').bind(board, device, score, ip, Date.now()).run()
  return { score, counts: await counts(env, board) }
}

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5))
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
}

const allowedOrigin = (req: Request, env: Env) => env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(req.headers.get('Origin') ?? '')

async function party(req: Request, env: Env, url: URL, headers: Record<string, string>): Promise<Response> {
  if (url.pathname === '/v1/party') {
    if (req.method !== 'POST') throw new HttpError(405, 'use POST')
    const body = (await req.json().catch(() => null)) as { device?: unknown } | null
    if (typeof body?.device !== 'string' || !DEVICE_RE.test(body.device)) throw new HttpError(400, 'bad device')
    for (let i = 0; i < 6; i++) {
      const code = newCode()
      const r = await env.PARTY.get(env.PARTY.idFromName(code)).fetch('https://party/init', { method: 'POST', body: JSON.stringify({ code, device: body.device }) })
      if (r.status === 201) return json({ code }, 201, headers)
    }
    throw new HttpError(503, 'no free room code, try again')
  }
  const m = /^\/v1\/party\/([^/]+)(\/ws)?$/.exec(url.pathname)
  const code = m?.[1]?.toUpperCase()
  if (!m || !code || !CODE_RE.test(code)) throw new HttpError(404, 'no such party')
  const stub = env.PARTY.get(env.PARTY.idFromName(code))
  if (m[2]) {
    if (req.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, 'expected a WebSocket')
    if (!allowedOrigin(req, env)) throw new HttpError(403, 'origin not allowed')
    return stub.fetch(req)
  }
  const r = await stub.fetch('https://party/info')
  if (r.status === 404) throw new HttpError(404, 'no such party')
  return json(await r.json(), 200, { ...headers, 'Cache-Control': 'no-store' })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = cors(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const url = new URL(req.url)
    try {
      if (url.pathname === '/v1/score' && req.method === 'POST') return json(await postScore(req, env), 200, headers)
      if (url.pathname.startsWith('/v1/party')) return await party(req, env, url, headers)
      if (url.pathname === '/v1/dist' && req.method === 'GET') {
        const q = url.searchParams
        const ref = readBoard(q.get('board'), q.get('game'), q.get('date'))
        return json({ counts: await counts(env, boardId(ref)) }, 200, { ...headers, 'Cache-Control': 'public, max-age=20' })
      }
      if (url.pathname === '/') return json({ ok: true, service: 'box-score-daily' }, 200, headers)
      throw new HttpError(404, 'not found')
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status, headers)
      console.error(e)
      return json({ error: 'server error' }, 500, headers)
    }
  },
} satisfies ExportedHandler<Env>
