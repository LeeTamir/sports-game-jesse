import type { Season, SeasonFile, SeasonRow } from './types'

/** Season files are column-packed; this turns one into rows with a by-id lookup. */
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
