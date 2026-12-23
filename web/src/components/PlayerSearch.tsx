import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { normalize, search, type SearchIndex } from '../data/search'
import type { League, PlayerInfo } from '../data/types'
import { PlayerLine } from './PlayerBits'

/**
 * Keyboard-first combobox: type, ↑/↓ to move, Enter to pick, Esc to clear.
 * Accent- and punctuation-insensitive; players who share a name show teams and years to tell them apart.
 */
export function PlayerSearch({
  league,
  index,
  dupNames,
  onPick,
  disabled,
  placeholder = 'Name a player…',
  isTaken,
  boost,
  autoFocus = true,
  accent,
}: {
  league: League
  index: SearchIndex
  dupNames: Set<string>
  onPick: (p: PlayerInfo) => void
  disabled?: boolean
  placeholder?: string
  /** names already used: shown struck through and not pickable */
  isTaken?: (id: string) => boolean
  boost?: (p: PlayerInfo) => number
  autoFocus?: boolean
  accent?: string
}) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const results = useMemo(() => (q.trim() ? search(index, q, { limit: 8, boost }) : []), [index, q, boost])

  useEffect(() => setActive(0), [q])
  useEffect(() => {
    if (autoFocus && !disabled) input.current?.focus()
  }, [autoFocus, disabled])

  const pick = (p: PlayerInfo | undefined) => {
    if (!p || isTaken?.(p.id)) return
    onPick(p)
    setQ('')
    setOpen(false)
    requestAnimationFrame(() => input.current?.focus())
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(results.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      pick(results[active])
    } else if (e.key === 'Escape') {
      setQ('')
      setOpen(false)
    }
  }

  const showList = open && results.length > 0
  return (
    <div className="relative">
      <div className="flex items-center gap-2.5 rounded-[14px] bg-fill px-3.5 ring-ink/80 transition focus-within:ring-2" style={accent ? { ['--tw-ring-color' as string]: accent } : undefined}>
        <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 text-dim" fill="none" stroke="currentColor" strokeWidth={2.5}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          ref={input}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={q}
          placeholder={placeholder}
          onChange={(e) => {
            setQ(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKey}
          className="min-h-[52px] w-full bg-transparent text-[17px] font-medium outline-none focus-visible:outline-none placeholder:font-normal placeholder:text-dim"
        />
        {q && (
          <button aria-label="Clear" className="text-dim hover:text-ink" onClick={() => setQ('')}>
            ✕
          </button>
        )}
      </div>
      <AnimatePresence>
        {showList && (
          <motion.ul
            id={listId}
            role="listbox"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.12 }}
            className="card absolute inset-x-0 top-full z-30 mt-2 max-h-[60vh] overflow-auto p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.12)]"
          >
            {results.map((p, i) => {
              const taken = isTaken?.(p.id)
              return (
                <li
                  key={p.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={taken}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 ${
                    i === active ? 'bg-fill' : ''
                  } ${taken ? 'cursor-not-allowed opacity-40 line-through' : ''}`}
                >
                  <PlayerLine league={league} p={p} dup={dupNames.has(normalize(p.n))} />
                  {taken ? <span className="text-xs text-dim no-underline">used</span> : i === active && <kbd className="hidden rounded border border-line px-1.5 text-xs text-dim sm:inline">↵</kbd>}
                </li>
              )
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}
