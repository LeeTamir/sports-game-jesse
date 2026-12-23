import type { League } from './types'

/**
 * Accent colors keyed by team abbreviation, used for chips and highlights (never logos).
 * Team color schemes can count as trade dress: see docs/LICENSING.md before a commercial launch.
 * Set TEAM_COLORS = false to fall back to neutral generated colors.
 */
export const TEAM_COLORS = true

const NBA: Record<string, string> = {
  ATL: '#E03A3E', BOS: '#007A33', BRK: '#2a2a2a', NJN: '#002A60', NYN: '#002A60', CHO: '#1D1160', CHA: '#F26532',
  CHH: '#00788C', CHI: '#CE1141', CLE: '#860038', DAL: '#00538C', DEN: '#0E2240', DNN: '#0E2240', DET: '#C8102E',
  FTW: '#ED174C', GSW: '#1D428A', SFW: '#FDB927', PHW: '#0046AD', HOU: '#CE1141', SDR: '#5A2D81', IND: '#002D62',
  LAC: '#C8102E', SDC: '#ED174C', BUF: '#0047AB', LAL: '#552583', MNL: '#1D428A', MEM: '#5D76A9', VAN: '#00B2A9',
  MIA: '#98002E', MIL: '#00471B', MIN: '#236192', NOP: '#0C2340', NOH: '#00778B', NOK: '#00778B', NYK: '#F58426',
  OKC: '#007AC1', SEA: '#00653A', ORL: '#0077C0', PHI: '#006BB6', SYR: '#3d5a98', PHO: '#E56020', POR: '#E03A3E',
  SAC: '#5A2D81', KCK: '#5A9BD5', KCO: '#5A9BD5', CIN: '#2b4c7e', ROC: '#3d5a98', SAS: '#8A8D8F', TOR: '#CE1141',
  UTA: '#002B5C', NOJ: '#4B2A7B', WAS: '#002B5C', WSB: '#002B5C', CAP: '#002B5C', BAL: '#E03A3E', CHZ: '#2b4c7e',
  CHP: '#2b4c7e', STL: '#E03A3E', MLH: '#E03A3E', TRI: '#E03A3E',
}

const NFL: Record<string, string> = {
  ARI: '#97233F', ATL: '#A71930', BAL: '#241773', BUF: '#00338D', CAR: '#0085CA', CHI: '#C83803', CIN: '#FB4F14',
  CLE: '#FF3C00', DAL: '#003594', DEN: '#FB4F14', DET: '#0076B6', GB: '#203731', HOU: '#A71930', IND: '#002C5F',
  JAX: '#006778', KC: '#E31837', LA: '#003594', LAC: '#0080C6', LV: '#A5ACAF', OAK: '#A5ACAF', MIA: '#008E97',
  MIN: '#4F2683', NE: '#002244', NO: '#D3BC8D', NYG: '#0B2265', NYJ: '#125740', PHI: '#004C54', PIT: '#FFB612',
  SD: '#0080C6', SEA: '#69BE28', SF: '#AA0000', STL: '#002244', TB: '#D50A0A', TEN: '#4B92DB', WAS: '#5A1414',
}

function hashColor(s: string) {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 45% 40%)`
}

export function teamColor(league: League, abbr: string | null | undefined): string {
  if (!abbr) return 'var(--surface-3)'
  if (!TEAM_COLORS) return hashColor(abbr)
  return (league === 'nba' ? NBA : NFL)[abbr] ?? hashColor(abbr)
}

/** Readable text color for a background. */
export function inkOn(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color)
  if (!m) return '#fff'
  const n = parseInt(m[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0b1020' : '#ffffff'
}
