/**
 * Shareable result summaries: one model drives the on-screen card, the PNG image and the plain text.
 * Tones: 'hi' / 'mid' / 'lo' are steps of the accent color (stronger = better), 'none' is neutral,
 * 'good' is an exact hit, 'miss' is a strike or a maxed-out round.
 */
export type Tone = 'hi' | 'mid' | 'lo' | 'none' | 'good' | 'miss'

export interface ResultCell {
  /** small caption above the value, e.g. a position */
  label?: string
  value: string
  tone: Tone
}

export interface ResultRow {
  name: string
  color: string
  score: string
  cells: ResultCell[]
}

export interface ResultModel {
  game: string
  context: string
  headline: string
  rows: ResultRow[]
  legend: { tone: Tone; text: string }[]
}

export function resultText(m: ResultModel, url: string): string {
  const lines = [`${m.game} · ${m.context}`, m.headline]
  for (const r of m.rows) {
    const cells = r.cells.map((c) => (c.label ? `${c.label} ${c.value}` : c.value)).join(' · ')
    lines.push(`${r.name}: ${r.score}${cells ? ` (${cells})` : ''}`)
  }
  if (url) lines.push(url)
  return lines.join('\n')
}

/** Deep Cut: a cell per guess, the rank for a hit (deeper = stronger), × for a strike. */
export function deepCutTone(rank: number, depth: number): Tone {
  if (rank > (depth * 2) / 3) return 'hi'
  if (rank > depth / 3) return 'mid'
  return 'lo'
}

/** Rank Roulette: a cell per round with how far off it was. */
export function rouletteTone(cost: number, max: number): Tone {
  if (cost === 0) return 'good'
  if (cost >= max) return 'miss'
  return 'none'
}

/** Blind Bid Five: a cell per position with the rating. */
export function ratingTone(r: number): Tone {
  if (r >= 95) return 'hi'
  if (r >= 88) return 'mid'
  if (r >= 80) return 'lo'
  return 'none'
}
