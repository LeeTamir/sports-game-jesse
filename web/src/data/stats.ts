import type { League } from './types'

export interface StatDef {
  key: string
  label: string
  short: string
  /** NBA stats support a per-game basis. */
  perGame: boolean
}

export const STATS: Record<League, StatDef[]> = {
  nba: [
    { key: 'pts', label: 'Points', short: 'PTS', perGame: true },
    { key: 'trb', label: 'Rebounds', short: 'REB', perGame: true },
    { key: 'ast', label: 'Assists', short: 'AST', perGame: true },
    { key: 'stl', label: 'Steals', short: 'STL', perGame: true },
    { key: 'blk', label: 'Blocks', short: 'BLK', perGame: true },
    { key: 'fg3', label: '3-Pointers Made', short: '3PM', perGame: true },
    { key: 'ft', label: 'Free Throws Made', short: 'FTM', perGame: true },
    { key: 'tov', label: 'Turnovers', short: 'TOV', perGame: true },
    { key: 'mp', label: 'Minutes', short: 'MIN', perGame: true },
  ],
  nfl: [
    { key: 'pass_yds', label: 'Passing Yards', short: 'PASS YDS', perGame: false },
    { key: 'pass_td', label: 'Passing TDs', short: 'PASS TD', perGame: false },
    { key: 'int_thrown', label: 'Interceptions Thrown', short: 'INT THR', perGame: false },
    { key: 'rush_yds', label: 'Rushing Yards', short: 'RUSH YDS', perGame: false },
    { key: 'rush_td', label: 'Rushing TDs', short: 'RUSH TD', perGame: false },
    { key: 'rec', label: 'Receptions', short: 'REC', perGame: false },
    { key: 'rec_yds', label: 'Receiving Yards', short: 'REC YDS', perGame: false },
    { key: 'rec_td', label: 'Receiving TDs', short: 'REC TD', perGame: false },
    { key: 'sacks', label: 'Sacks', short: 'SACKS', perGame: false },
    { key: 'def_int', label: 'Interceptions', short: 'INT', perGame: false },
    { key: 'solo', label: 'Solo Tackles', short: 'SOLO TKL', perGame: false },
    { key: 'fgm', label: 'Field Goals Made', short: 'FGM', perGame: false },
  ],
}

/** Definition for a stat key; unknown keys get a plain fallback rather than crashing the page. */
export function statDef(league: League, key: string): StatDef {
  return STATS[league].find((s) => s.key === key) ?? { key, label: key, short: key.toUpperCase(), perGame: false }
}

export type Basis = 'pergame' | 'total'

export function statTitle(league: League, key: string, basis: Basis): string {
  const d = statDef(league, key)
  return league === 'nba' && basis === 'pergame' ? `${d.label} per game` : d.label
}

export function formatValue(v: number, league: League, basis: Basis): string {
  if (league === 'nba' && basis === 'pergame') return v.toFixed(1)
  return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1)
}

export const isStat = (league: League, key: string) => STATS[league].some((s) => s.key === key)
