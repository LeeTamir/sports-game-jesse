export type League = 'nba' | 'nfl'

export interface SeasonMeta {
  season: number
  label: string
  /** Team games in the season (games so far for an in-progress season). */
  games: number
  complete: boolean
  /** Stat keys recorded in this season. */
  stats: string[]
}

export interface LeagueMeta {
  league: League
  name: string
  seasons: SeasonMeta[]
  current: number
  inProgress: boolean
  asOf: string
  currentSource: string
  sources: { name: string; url: string }[]
}

export interface Meta {
  builtAt: string
  leagues: Record<League, LeagueMeta>
}

export interface PlayerInfo {
  id: string
  /** display name */
  n: string
  /** first / last season */
  f: number
  t: number
  /** primary position */
  p: string | null
  /** most-played teams */
  tm: string[]
  /** career games */
  gp: number
  /** photo url: a Wikimedia Commons thumbnail (credited on /credits), or a hotlink when INCLUDE_HEADSHOTS is on */
  hs?: string
  /** other names the player appeared under */
  a?: string[]
  hof?: boolean
}

export interface SeasonFile extends SeasonMeta {
  cols: string[]
  rows: (string | number | null)[][]
}

/** One player's season, decoded. */
export interface SeasonRow {
  id: string
  team: string
  g: number
  stats: Record<string, number | null>
}

export interface Season extends SeasonMeta {
  rows: SeasonRow[]
  byId: Map<string, SeasonRow>
}

/** One Wikimedia Commons photo credit (data/credits/{league}.json). */
export interface PhotoCredit {
  /** player id */
  id: string
  /** player name */
  name: string
  /** photographer / author, as plain text */
  author: string
  /** license short name, e.g. "CC BY-SA 4.0" or "Public domain" */
  license: string
  /** license deed URL (absent for some public-domain files) */
  licenseUrl?: string
  /** Commons file description page */
  file: string
}

export interface BidCard {
  id: string
  name: string
  slot: string
  rating: number
  years: [number, number]
  clues: string[]
  best: string
}

export interface BidPoolFile {
  slots: string[]
  pools: { alltime: BidCard[]; current: BidCard[] }
}
