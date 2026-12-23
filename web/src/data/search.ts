import type { PlayerInfo } from './types'

/** Lowercase, strip accents; drop apostrophes/periods; other punctuation becomes a space. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’`‘]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

interface IndexEntry {
  p: PlayerInfo
  names: { full: string; tokens: string[]; compact: string }[]
  fame: number
}

export type SearchIndex = IndexEntry[]

export function buildIndex(players: Iterable<PlayerInfo>): SearchIndex {
  const out: SearchIndex = []
  for (const p of players) {
    const all = [p.n, ...(p.a ?? [])]
    const seen = new Set<string>()
    const names = []
    for (const n of all) {
      const full = normalize(n)
      if (!full || seen.has(full)) continue
      seen.add(full)
      names.push({ full, tokens: full.split(' '), compact: full.replace(/ /g, '') })
    }
    out.push({ p, names, fame: Math.log10((p.gp ?? 0) + 1) })
  }
  return out
}

export interface SearchOptions {
  limit?: number
  /** extra score, e.g. favour players active in the game's seasons */
  boost?: (p: PlayerInfo) => number
}

export function search(index: SearchIndex, query: string, opts: SearchOptions = {}): PlayerInfo[] {
  const q = normalize(query)
  if (!q) return []
  const qTokens = q.split(' ')
  const qCompact = q.replace(/ /g, '')
  const scored: { p: PlayerInfo; s: number }[] = []
  for (const e of index) {
    let best = 0
    for (const n of e.names) {
      let s = 0
      if (n.full === q) s = 120
      else if (n.full.startsWith(q)) s = 100
      else if (qTokens.every((t) => n.tokens.some((nt) => nt.startsWith(t)))) {
        s = 80
        // e.g. "lebron" or "james" both hit, but a last-name start is a stronger signal
        if (n.tokens[n.tokens.length - 1].startsWith(qTokens[qTokens.length - 1])) s += 4
      } else if (qCompact.length >= 3 && n.compact.startsWith(qCompact)) s = 70
      else if (qCompact.length >= 4 && n.compact.includes(qCompact)) s = 40
      best = Math.max(best, s)
    }
    if (best > 0) scored.push({ p: e.p, s: best + e.fame * 3 + (opts.boost?.(e.p) ?? 0) })
  }
  scored.sort((a, b) => b.s - a.s || a.p.n.localeCompare(b.p.n))
  return scored.slice(0, opts.limit ?? 8).map((x) => x.p)
}

/** Names that appear on more than one player id — shown with extra context in results. */
export function duplicateNames(players: Iterable<PlayerInfo>): Set<string> {
  const counts = new Map<string, number>()
  for (const p of players) {
    const k = normalize(p.n)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return new Set([...counts].filter(([, c]) => c > 1).map(([k]) => k))
}
