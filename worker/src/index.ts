/**
 * Box Score daily scores API.
 *
 *   POST /v1/score  { game, date, device, picks }  -> { score, counts }
 *   GET  /v1/dist?game=&date=                       -> { counts }
 *
 * The browser sends its picks, not a score: the score is recomputed from the day's frozen answer
 * key (the same scoring code the site uses), so a made-up number can't be posted. Each device gets
 * one score per puzzle; the first one stands. counts is the day's spread of scores, [score, players]
 * pairs, which the site turns into "Top x%" and the histogram.
 */
import { scoreDeepCut, scoreRoulette, type ScoreCounts } from '../../web/src/daily/score'
import { daysBetween, utcDate, type DailyGame, type DailyPuzzle } from '../../web/src/daily/types'

interface Env {
  DB: D1Database
  PUZZLE_BASE: string
  ALLOWED_ORIGINS: string
}

const GAMES: DailyGame[] = ['deepcut', 'roulette']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DEVICE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID_RE = /^[\w.'-]{0,24}$/
/** scores one network can post per puzzle (a household, a dorm) before it's refused */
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

/** A puzzle is playable from the day before its date (UTC) until two days after: that covers every timezone and late finishers. */
function checkDate(date: unknown): string {
  if (typeof date !== 'string' || !DATE_RE.test(date)) throw new HttpError(400, 'bad date')
  const off = daysBetween(utcDate(), date)
  if (off > 1 || off < -2) throw new HttpError(400, 'that puzzle is closed')
  return date
}

function checkGame(game: unknown): DailyGame {
  if (!GAMES.includes(game as DailyGame)) throw new HttpError(400, 'bad game')
  return game as DailyGame
}

/** Puzzles never change once written, so each one is fetched once per isolate and cached at the edge. */
const puzzles = new Map<string, Promise<DailyPuzzle | null>>()
function getPuzzle(env: Env, date: string): Promise<DailyPuzzle | null> {
  let p = puzzles.get(date)
  if (!p) {
    p = fetch(`${env.PUZZLE_BASE}/${date}.json`, { cf: { cacheTtl: 3600, cacheEverything: true } }).then((r) => (r.ok ? (r.json() as Promise<DailyPuzzle>) : null))
    p.then((v) => v ?? puzzles.delete(date), () => puzzles.delete(date))
    puzzles.set(date, p)
  }
  return p
}

async function ipHash(req: Request, salt: string): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ip}`))
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function counts(env: Env, game: DailyGame, date: string): Promise<ScoreCounts> {
  const { results } = await env.DB.prepare('SELECT score, COUNT(*) AS c FROM scores WHERE game = ?1 AND date = ?2 GROUP BY score ORDER BY score')
    .bind(game, date)
    .all<{ score: number; c: number }>()
  return results.map((r) => [r.score, r.c])
}

async function postScore(req: Request, env: Env): Promise<{ score: number; counts: ScoreCounts }> {
  if (Number(req.headers.get('Content-Length') ?? 0) > 16_000) throw new HttpError(413, 'too large')
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) throw new HttpError(400, 'bad body')
  const game = checkGame(body.game)
  const date = checkDate(body.date)
  const device = body.device
  if (typeof device !== 'string' || !DEVICE_RE.test(device)) throw new HttpError(400, 'bad device')
  const picks = body.picks
  if (!Array.isArray(picks) || picks.length > 300 || !picks.every((p) => p === null || (typeof p === 'string' && ID_RE.test(p)))) throw new HttpError(400, 'bad picks')

  const puzzle = await getPuzzle(env, date)
  if (!puzzle) throw new HttpError(404, 'no puzzle for that date')
  const score = game === 'deepcut' ? scoreDeepCut(puzzle.deepcut, picks.map((p) => p ?? '')) : scoreRoulette(puzzle.roulette, picks)
  if (score == null) throw new HttpError(400, 'game not finished')

  const existing = await env.DB.prepare('SELECT score FROM scores WHERE game = ?1 AND date = ?2 AND device = ?3').bind(game, date, device).first<{ score: number }>()
  if (existing) return { score: existing.score, counts: await counts(env, game, date) }

  const ip = await ipHash(req, `${game}|${date}`)
  const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM scores WHERE game = ?1 AND date = ?2 AND ip = ?3').bind(game, date, ip).first<{ c: number }>()
  if ((used?.c ?? 0) >= PER_IP) throw new HttpError(429, 'too many scores from this network today')

  await env.DB.prepare('INSERT OR IGNORE INTO scores (game, date, device, score, ip, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(game, date, device, score, ip, Date.now())
    .run()
  return { score, counts: await counts(env, game, date) }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = cors(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const url = new URL(req.url)
    try {
      if (url.pathname === '/v1/score' && req.method === 'POST') return json(await postScore(req, env), 200, headers)
      if (url.pathname === '/v1/dist' && req.method === 'GET') {
        const game = checkGame(url.searchParams.get('game'))
        const date = url.searchParams.get('date')
        if (!date || !DATE_RE.test(date)) throw new HttpError(400, 'bad date')
        return json({ counts: await counts(env, game, date) }, 200, { ...headers, 'Cache-Control': 'public, max-age=20' })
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
