/**
 * Writes the practice pools: public/data/pool/{set}/{league}/{game}/{n}.json for Practice and Film
 * Room, POOL_SIZE puzzles per sport and game. Like the dailies, a puzzle that already has a file is
 * left alone, so its answer key (and its leaderboard) stay valid; raise POOL_SIZE to add more.
 * By hand: npm run pool.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeSeason } from '../src/data/decode'
import type { League, Meta, Season, SeasonFile } from '../src/data/types'
import { GAMES, LEAGUES, POOL_SETS, POOL_SIZE } from '../src/daily/board'
import { generatePoolPuzzle } from '../src/daily/generate'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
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

let wrote = 0
for (const set of POOL_SETS)
  for (const league of LEAGUES)
    for (const game of GAMES) {
      const dir = join(DATA, 'pool', set, league, game)
      mkdirSync(dir, { recursive: true })
      for (let n = 1; n <= POOL_SIZE[set]; n++) {
        const file = join(dir, `${n}.json`)
        if (existsSync(file)) continue
        writeFileSync(file, JSON.stringify(await generatePoolPuzzle(set, league, game, n, { meta, season })))
        wrote++
      }
    }
console.log(wrote ? `Wrote ${wrote} practice puzzle(s).` : 'Practice pools already complete.')
