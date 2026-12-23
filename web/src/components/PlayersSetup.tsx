import { useEffect } from 'react'
import { PLAYER_COLORS, type GamePlayer } from '../engine/types'
import { store } from '../lib/storage'
import { ListGroup } from './ui'

export function defaultRoster(n: number): GamePlayer[] {
  const saved = store.get<GamePlayer[]>('roster', [])
  return Array.from({ length: n }, (_, i) => saved[i] ?? { name: `Player ${i + 1}`, color: PLAYER_COLORS[i] })
}

/** 1–6 pass-and-play players as list rows: tap the circle to change color, tap the name to rename. */
export function PlayersSetup({
  players,
  onChange,
  min = 1,
  max = 6,
  noun = 'Player',
  label,
}: {
  players: GamePlayer[]
  onChange: (p: GamePlayer[]) => void
  min?: number
  max?: number
  noun?: string
  label?: string
}) {
  useEffect(() => {
    const saved = store.get<GamePlayer[]>('roster', [])
    store.set('roster', [...players, ...saved.slice(players.length)].slice(0, 8))
  }, [players])

  const update = (i: number, patch: Partial<GamePlayer>) => onChange(players.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const nextColor = (c: string) => {
    const used = new Set(players.map((p) => p.color))
    const start = PLAYER_COLORS.indexOf(c)
    for (let k = 1; k <= PLAYER_COLORS.length; k++) {
      const cand = PLAYER_COLORS[(start + k) % PLAYER_COLORS.length]
      if (!used.has(cand)) return cand
    }
    return c
  }
  const add = () => {
    const used = new Set(players.map((p) => p.color))
    const saved = store.get<GamePlayer[]>('roster', [])[players.length]
    onChange([
      ...players,
      saved && !used.has(saved.color) ? saved : { name: `${noun} ${players.length + 1}`, color: PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0] },
    ])
  }

  return (
    <ListGroup label={label ?? `${noun}s`} footer={players.length > 1 ? 'Tap a name to rename, or the circle to change color.' : undefined}>
      {players.map((p, i) => (
        <div key={i} className="flex min-h-[54px] items-center gap-3 pr-1.5 pl-3.5">
          <button
            aria-label={`Change ${p.name}'s color`}
            onClick={() => update(i, { color: nextColor(p.color) })}
            className="grid size-[30px] shrink-0 place-items-center rounded-full text-sm font-semibold text-white"
            style={{ background: p.color }}
          >
            {p.name.trim().charAt(0).toUpperCase() || '?'}
          </button>
          <input
            aria-label={`${noun} ${i + 1} name`}
            value={p.name}
            maxLength={16}
            onChange={(e) => update(i, { name: e.target.value })}
            onBlur={(e) => !e.target.value.trim() && update(i, { name: `${noun} ${i + 1}` })}
            className="min-h-11 flex-1 bg-transparent text-base outline-none"
          />
          {players.length > min && (
            <button aria-label={`Remove ${p.name}`} onClick={() => onChange(players.filter((_, j) => j !== i))} className="grid size-11 place-items-center text-faint hover:text-ink">
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.2}>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          )}
        </div>
      ))}
      {players.length < max && (
        <button onClick={add} className="flex min-h-[54px] w-full items-center gap-3 px-3.5 text-base font-medium text-accent">
          <span aria-hidden className="grid size-[30px] place-items-center rounded-full border-[1.5px] border-dashed border-accent text-lg">
            +
          </span>
          Add {noun.toLowerCase()}
        </button>
      )}
    </ListGroup>
  )
}
