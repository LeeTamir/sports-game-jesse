/**
 * Writes the shared daily puzzles: public/data/daily/YYYY-MM-DD.json from yesterday through a week
 * ahead (UTC), so every timezone's "today" exists. A day that already has a file is left alone: its
 * answer key is frozen once written. (A file from before each sport had its own pair, v1, gets the
 * two missing games added; its two games stay exactly as they were.)
 * Runs in the daily data refresh; by hand: npm run daily.
 *   --from YYYY-MM-DD  first date (default: yesterday, UTC)
 *   --days N           how many days (default 9)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeSeason } from '../src/data/decode'
import type { League, Meta, Season, SeasonFile } from '../src/data/types'
import { generatePuzzle } from '../src/daily/generate'
import { addDays, DAILY_EPOCH, legacyLeague, utcDate, type DailyPuzzle, type DailyPuzzleV1 } from '../src/daily/types'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}

const meta = JSON.parse(readFileSync(join(DATA, 'meta.json'), 'utf8')) as Meta
const cache = new Map<string, Season>()
const season = async (league: League, s: number) => {
  const k = `${league}/${s}`
  let v = cache.get(k)
  if (!v) {
    v = decodeSeason(JSON.parse(readFileSync(join(DATA, league, 'seasons', `${s}.json`), 'utf8')) as SeasonFile)
    cache.set(k, v)
  }
  return v
}

let from = arg('from') ?? addDays(utcDate(), -1)
if (from < DAILY_EPOCH) from = DAILY_EPOCH
const days = Number(arg('days') ?? 9)
mkdirSync(join(DATA, 'daily'), { recursive: true })
let wrote = 0
for (let i = 0; i < days; i++) {
  const date = addDays(from, i)
  const file = join(DATA, 'daily', `${date}.json`)
  let p: DailyPuzzle
  if (existsSync(file)) {
    const old = JSON.parse(readFileSync(file, 'utf8')) as DailyPuzzle | DailyPuzzleV1
    if (old.v === 2) continue
    p = await generatePuzzle(date, { meta, season })
    p[legacyLeague('deepcut', date)].deepcut = old.deepcut
    p[legacyLeague('roulette', date)].roulette = old.roulette
  } else p = await generatePuzzle(date, { meta, season })
  writeFileSync(file, JSON.stringify(p))
  wrote++
  const line = (l: League) => `${l} Deep Cut ${p[l].deepcut.stat} ${p[l].deepcut.basis} ${p[l].deepcut.from}-${p[l].deepcut.to} · Roulette ${p[l].roulette.rounds.map((r) => `${r.season} ${r.stat}`).join(', ')}`
  console.log(`#${p.number} ${date}\n  ${line('nba')}\n  ${line('nfl')}`)
}
console.log(wrote ? `Wrote ${wrote} daily puzzle(s).` : 'Daily puzzles already up to date.')
