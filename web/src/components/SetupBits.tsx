import { useState, type ReactNode } from 'react'
import type { RangeMode } from '../data/rankings'
import { STATS, statDef, type Basis } from '../data/stats'
import type { League, LeagueMeta } from '../data/types'
import { Button, ListRow, OptionList, Segmented, Sheet } from './ui'

export function LeagueSwitch({ value, onChange }: { value: League; onChange: (l: League) => void }) {
  return (
    <Segmented
      label="League"
      value={value}
      onChange={onChange}
      options={[
        { value: 'nba', label: 'NBA' },
        { value: 'nfl', label: 'NFL' },
      ]}
    />
  )
}

/** Live one-line description of what's about to be played, plus the key rules. */
export function SummaryCard({ text, notes }: { text: ReactNode; notes: string[] }) {
  return (
    <div className="rounded-2xl bg-fill p-4" aria-live="polite">
      <p className="text-[19px] leading-snug font-medium tracking-[-0.01em]">{text}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {notes.map((n) => (
          <span key={n} className="text-sm text-dim">
            {n}
          </span>
        ))}
      </div>
    </div>
  )
}

interface Preset {
  key: string
  label: string
  from: number
  to: number
}

function presets(meta: LeagueMeta): Preset[] {
  const ss = meta.seasons
  const first = ss[0].season
  const last = ss[ss.length - 1].season
  const lab = (n: number) => ss.find((s) => s.season === n)?.label ?? String(n)
  const out: Preset[] = [
    { key: 'cur', label: meta.inProgress ? `${lab(last)} (in progress)` : lab(last), from: last, to: last },
    { key: 'prev', label: lab(last - 1), from: last - 1, to: last - 1 },
    { key: 'l5', label: 'Last 5 seasons', from: last - 4, to: last },
    { key: 'l10', label: 'Last 10 seasons', from: last - 9, to: last },
  ]
  // decades, in the league's own season numbering (NBA 1990s = 1989-90 … 1998-99)
  const decades = meta.league === 'nba' ? [2010, 2000, 1990, 1980, 1970] : [2010, 2000]
  for (const d of decades) {
    const from = meta.league === 'nba' ? d + 1 : d
    if (from >= first) out.push({ key: `d${d}`, label: `${d}s`, from, to: from + 9 })
  }
  out.push({ key: 'all', label: meta.league === 'nfl' ? 'All-time (1999 on)' : 'All-time', from: first, to: last })
  return out
}

export function seasonsLabel(meta: LeagueMeta, from: number, to: number): string {
  const p = presets(meta).find((x) => x.from === from && x.to === to)
  if (p) return p.label
  const lab = (n: number) => meta.seasons.find((s) => s.season === n)?.label ?? String(n)
  return from === to ? lab(from) : `${lab(from)} to ${lab(to)}`
}

/** Phrase for the summary sentence: "for 2025-26", "over the last 5 seasons", "in the 1990s". */
export function seasonsPhrase(meta: LeagueMeta, from: number, to: number): string {
  const [lead, value] = seasonsPhraseParts(meta, from, to)
  return lead ? `${lead} ${value}` : value
}

/** The season phrase split into its connecting words and the part the Seasons setting controls. */
export function seasonsPhraseParts(meta: LeagueMeta, from: number, to: number): [string, string] {
  const l = seasonsLabel(meta, from, to).replace(' (in progress)', ' so far')
  if (from === to) return ['for', l]
  if (/^Last/.test(l)) return ['over the', l.toLowerCase()]
  if (/^\d{4}s$/.test(l)) return ['in the', l]
  if (/^All-time/.test(l)) return ['', 'all-time']
  return ['from', l]
}

/** Underlines the words in a summary that one of the settings below controls. */
export function U({ children }: { children: ReactNode }) {
  return <span className="underline decoration-dim/70 decoration-[1.5px] underline-offset-[5px]">{children}</span>
}

export function SeasonsRow({ meta, from, to, onChange, label = 'Seasons' }: { meta: LeagueMeta; from: number; to: number; onChange: (from: number, to: number) => void; label?: string }) {
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [range, setRange] = useState({ from, to })
  const list = presets(meta)
  const current = list.find((p) => p.from === from && p.to === to)?.key ?? 'custom'
  const select = 'min-h-12 w-full rounded-xl bg-control px-3 text-base outline-none'
  return (
    <>
      <ListRow label={label} value={seasonsLabel(meta, from, to)} onClick={() => (setRange({ from, to }), setCustom(current === 'custom'), setOpen(true))} />
      <Sheet open={open} title="Seasons" onClose={() => setOpen(false)}>
        {!custom ? (
          <>
            <OptionList
              value={current}
              onPick={(k) => {
                const p = list.find((x) => x.key === k)
                if (p) onChange(p.from, p.to)
                setOpen(false)
              }}
              options={list.map((p) => ({ value: p.key, label: p.label }))}
            />
            <button onClick={() => setCustom(true)} className="mt-1 flex min-h-[52px] w-full items-center justify-between text-left text-[17px] font-medium text-accent">
              Pick seasons…
            </button>
          </>
        ) : (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-dim">Choose the same season twice for a single season.</p>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <select aria-label="First season" className={select} value={range.from} onChange={(e) => setRange((r) => ({ from: +e.target.value, to: Math.max(r.to, +e.target.value) }))}>
                {meta.seasons.map((s) => (
                  <option key={s.season} value={s.season}>
                    {s.label}
                  </option>
                ))}
              </select>
              <span className="text-dim">to</span>
              <select aria-label="Last season" className={select} value={range.to} onChange={(e) => setRange((r) => ({ from: Math.min(r.from, +e.target.value), to: +e.target.value }))}>
                {meta.seasons.map((s) => (
                  <option key={s.season} value={s.season}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setCustom(false)}>
                Back
              </Button>
              <Button className="flex-1" onClick={() => (onChange(range.from, range.to), setOpen(false))}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </>
  )
}

/** Stats recorded in at least one season of the range. */
export function availableStats(meta: LeagueMeta, from: number, to: number): string[] {
  const set = new Set<string>()
  for (const s of meta.seasons) if (s.season >= from && s.season <= to) s.stats.forEach((k) => set.add(k))
  return STATS[meta.league].filter((d) => set.has(d.key)).map((d) => d.key)
}

export function statName(league: League, key: string, basis: Basis, any = 'Surprise me') {
  if (key === 'random') return any
  const d = statDef(league, key)
  return league === 'nba' && basis === 'pergame' ? `${d.label} per game` : d.label
}

export function StatRow({
  meta,
  from,
  to,
  value,
  basis,
  onChange,
  label = 'Stat',
  anyLabel = 'Surprise me',
}: {
  meta: LeagueMeta
  from: number
  to: number
  value: string
  basis: Basis
  onChange: (k: string) => void
  label?: string
  anyLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const avail = new Set(availableStats(meta, from, to))
  const since = (k: string) => meta.seasons.find((s) => s.stats.includes(k))?.label
  return (
    <>
      <ListRow label={label} value={statName(meta.league, value, basis, anyLabel)} onClick={() => setOpen(true)} />
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <OptionList
          value={value}
          onPick={(k) => (onChange(k), setOpen(false))}
          options={[
            { value: 'random', label: anyLabel, note: 'A different stat each time' },
            ...STATS[meta.league].map((d) => ({
              value: d.key,
              label: statName(meta.league, d.key, basis),
              disabled: !avail.has(d.key),
              note: avail.has(d.key) ? undefined : `Tracked since ${since(d.key)}`,
            })),
          ]}
        />
      </Sheet>
    </>
  )
}

/** A list row that opens a sheet of simple choices. */
export function ChoiceRow<T extends string | number>({
  label,
  title,
  value,
  options,
  onChange,
  format,
}: {
  label: string
  title?: string
  value: T
  options: { value: T; label: string; note?: string }[]
  onChange: (v: T) => void
  format?: (v: T) => string
}) {
  const [open, setOpen] = useState(false)
  const shown = format ? format(value) : (options.find((o) => o.value === value)?.label ?? String(value))
  return (
    <>
      <ListRow label={label} value={shown} onClick={() => setOpen(true)} />
      <Sheet open={open} title={title ?? label} onClose={() => setOpen(false)}>
        <OptionList value={value} onPick={(v) => (onChange(v), setOpen(false))} options={options} />
      </Sheet>
    </>
  )
}

export const BASIS_OPTIONS: { value: Basis; label: string; note: string }[] = [
  { value: 'pergame', label: 'Per game', note: 'Players must appear in 70% of games' },
  { value: 'total', label: 'Season totals', note: 'Every game counts' },
]

export const MODE_OPTIONS = (league: League, basis: Basis): { value: RangeMode; label: string; note: string }[] => [
  {
    value: 'sum',
    label: league === 'nba' && basis === 'pergame' ? 'Average over the span' : 'Add up the span',
    note: league === 'nba' && basis === 'pergame' ? 'About 41 games a season required, at most 300' : 'Totals summed across the seasons',
  },
  { value: 'best', label: 'Best single season', note: 'Each player’s best year in the span' },
  { value: 'random', label: 'One random season', note: 'A season picked at random from the span' },
]

export function AsOf({ meta }: { meta: LeagueMeta }) {
  const d = new Date(meta.asOf + 'T12:00:00')
  const when = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-dim" title={`Current season from ${meta.currentSource}`}>
      <span className={`size-1.5 rounded-full ${meta.inProgress ? 'bg-good' : 'bg-faint'}`} />
      {meta.name} stats updated {when}
    </span>
  )
}
