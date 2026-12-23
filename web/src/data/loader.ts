import type { BidPoolFile, League, Meta, PhotoCredit, PlayerInfo, Season, SeasonFile, SeasonRow } from './types'

const BASE = `${import.meta.env.BASE_URL}data`
const cache = new Map<string, Promise<unknown>>()

function getJSON<T>(path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined
  if (!p) {
    p = fetch(`${BASE}/${path}`).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
      return r.json() as Promise<T>
    })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return p
}

export const loadMeta = () => getJSON<Meta>('meta.json')

const playerMaps = new Map<League, Promise<Map<string, PlayerInfo>>>()
export function loadPlayers(league: League): Promise<Map<string, PlayerInfo>> {
  let p = playerMaps.get(league)
  if (!p) {
    p = getJSON<PlayerInfo[]>(`${league}/players.json`).then((list) => new Map(list.map((x) => [x.id, x])))
    playerMaps.set(league, p)
  }
  return p
}

export function decodeSeason(f: SeasonFile): Season {
  const rows: SeasonRow[] = f.rows.map((r) => {
    const stats: Record<string, number | null> = {}
    f.cols.forEach((c, i) => {
      if (c !== 'g') stats[c] = r[i + 2] as number | null
    })
    const gi = f.cols.indexOf('g')
    return { id: r[0] as string, team: (r[1] as string) ?? '', g: (r[gi + 2] as number) ?? 0, stats }
  })
  const { cols: _c, rows: _r, ...meta } = f
  return { ...meta, rows, byId: new Map(rows.map((r) => [r.id, r])) }
}

const seasonCache = new Map<string, Promise<Season>>()
export function loadSeason(league: League, season: number): Promise<Season> {
  const key = `${league}/${season}`
  let p = seasonCache.get(key)
  if (!p) {
    p = getJSON<SeasonFile>(`${league}/seasons/${season}.json`).then(decodeSeason)
    p.catch(() => seasonCache.delete(key))
    seasonCache.set(key, p)
  }
  return p
}

export const loadSeasons = (league: League, seasons: number[]) =>
  Promise.all(seasons.map((s) => loadSeason(league, s)))

export const loadBidPool = (league: League) => getJSON<BidPoolFile>(`bid/${league}.json`)

export const loadCredits = (league: League) => getJSON<PhotoCredit[]>(`credits/${league}.json`)
