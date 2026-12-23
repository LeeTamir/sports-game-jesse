/**
 * Writes the shared daily puzzles: public/data/daily/YYYY-MM-DD.json from yesterday through a week
 * ahead (UTC), so every timezone's "today" exists. A day that already has a file is left alone: its
 * answer key is frozen once written. Runs in the daily data refresh; by hand: npm run daily.
 *   --from YYYY-MM-DD  first date (default: yesterday, UTC)
 *   --days N           how many days (default 9)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeSeason } from '../src/data/decode'
import type { League, Meta, Season, SeasonFile } from '../src/data/types'
import { generatePuzzle } from '../src/daily/generate'
import { addDays, DAILY_EPOCH, utcDate } from '../src/daily/types'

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
  if (existsSync(file)) continue
  const p = await generatePuzzle(date, { meta, season })
  writeFileSync(file, JSON.stringify(p))
  wrote++
  const dc = p.deepcut
  console.log(`#${p.number} ${date}: Deep Cut ${dc.league} ${dc.stat} ${dc.basis} ${dc.from}-${dc.to} · Roulette ${p.roulette.league} ${p.roulette.rounds.map((r) => `${r.season} ${r.stat} #${r.target}`).join(', ')}`)
}
console.log(wrote ? `Wrote ${wrote} daily puzzle(s).` : 'Daily puzzles already up to date.')
