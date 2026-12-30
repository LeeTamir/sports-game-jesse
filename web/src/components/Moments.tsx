import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import type { GamePlayer } from '../engine/types'
import { Button } from './ui'

/** Full-screen curtain between pass-and-play turns, hiding the previous player's input. */
export function Handoff({ player, onReady, note }: { player: GamePlayer; onReady: () => void; note?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-bg p-8 text-center"
    >
      <span className="grid size-16 place-items-center rounded-full text-2xl font-semibold text-white" style={{ background: player.color }}>
        {player.name.trim().charAt(0).toUpperCase()}
      </span>
      <div>
        <p className="text-dim">Pass the phone to</p>
        <h2 className="title mt-1 text-5xl break-words">{player.name}</h2>
      </div>
      {note && <div className="max-w-xs text-dim">{note}</div>}
      <Button size="lg" onClick={onReady} autoFocus className="mt-2 min-w-56">
        I’m {player.name}
      </Button>
    </motion.div>
  )
}

/** Counts up to a rank. */
export function RankReveal({ rank, className = '' }: { rank: number; className?: string }) {
  const mv = useMotionValue(1)
  const text = useTransform(mv, (v) => `#${Math.round(v)}`)
  useEffect(() => {
    mv.set(1)
    const c = animate(mv, rank, { duration: Math.min(0.9, 0.25 + rank * 0.01), ease: [0.2, 0.8, 0.2, 1] })
    return () => c.stop()
  }, [rank, mv])
  return <motion.span className={`tabnum ${className}`}>{text}</motion.span>
}

const REEL_H = 128
const mask = 'linear-gradient(transparent, black 22%, black 78%, transparent)'

function Reel({ strip, render, duration, spinKey }: { strip: (string | number)[]; render: (v: string | number) => ReactNode; duration: number; spinKey: string }) {
  return (
    <div style={{ height: REEL_H, maskImage: mask, WebkitMaskImage: mask }} className="overflow-hidden">
      <motion.div key={spinKey} initial={{ y: 0 }} animate={{ y: -(strip.length - 1) * REEL_H }} transition={{ duration, delay: 0.1, ease: [0.12, 0.8, 0.22, 1] }}>
        {strip.map((v, i) => (
          <div key={i} style={{ height: REEL_H, lineHeight: `${REEL_H}px` }} className="whitespace-nowrap">
            {render(v)}
          </div>
        ))}
      </motion.div>
    </div>
  )
}

/**
 * Rank Roulette's draw: season and rank reels side by side.
 * The season only spins when the game's range has more than one season.
 */
export function SpinReels({ seasons, season, rank, max, onDone }: { seasons: string[]; season: string; rank: number; max: number; onDone?: () => void }) {
  const spinSeason = seasons.length > 1
  const key = `${season}-${rank}`
  useEffect(() => {
    const t = setTimeout(() => onDone?.(), 2300)
    return () => clearTimeout(t)
  }, [key, onDone])
  const idx = Math.max(0, seasons.indexOf(season))
  const lead = Math.min(seasons.length * 2, 28)
  const seasonStrip = spinSeason ? Array.from({ length: lead }, (_, i) => seasons[(idx + 1 + i) % seasons.length]).concat(season) : [season]
  const rankStrip = Array.from({ length: max }, (_, i) => i + 1).concat(Array.from({ length: rank }, (_, i) => i + 1))
  return (
    <div className="grid grid-cols-2 gap-2.5" aria-live="polite" aria-label={`Season ${season}, rank ${rank}`}>
      <div className="card px-3.5 pt-3 pb-2">
        <p className="label">Season</p>
        {spinSeason ? (
          <Reel spinKey={key} strip={seasonStrip} duration={1.6} render={(v) => <span className="tabnum text-[31px] font-semibold tracking-[-0.03em]">{v}</span>} />
        ) : (
          <div style={{ height: REEL_H, lineHeight: `${REEL_H}px` }} className="tabnum text-[31px] font-semibold tracking-[-0.03em]">
            {season}
          </div>
        )}
      </div>
      <div className="rounded-2xl bg-ink px-3.5 pt-3 pb-2 text-inverse">
        <p className="text-[13px] font-medium opacity-60">Rank</p>
        <Reel
          spinKey={key}
          strip={rankStrip}
          duration={2.2}
          render={(v) => (
            <span className="tabnum text-[76px] font-semibold tracking-[-0.05em]">
              <span className="text-accent">#</span>
              {v}
            </span>
          )}
        />
      </div>
    </div>
  )
}

/**
 * A card that flips from the mystery face (front) to the revealed player (back).
 *
 * Two guards keep the next answer from showing:
 * - only the side facing you is drawn: each face's visibility follows the card's own rotation, so
 *   nothing relies on CSS backface hiding (Safari ignores it when a face has animated content, and
 *   the far side shows through);
 * - the back only ever holds what was on it while face up: when the next card comes in and this
 *   flips over, the old back stays until it has turned away, then it's emptied. The next answer
 *   isn't on the page until it's revealed.
 */
export function FlipCard({ flipped, front, back, accent = 'var(--line)' }: { flipped: boolean; front: ReactNode; back: ReactNode; accent?: string }) {
  const [held, setHeld] = useState<{ back: ReactNode; accent: string } | null>(flipped ? { back, accent } : null)
  // keep the face-up back current; once flipped away, hold on to it
  if (flipped && (held?.back !== back || held?.accent !== accent)) setHeld({ back, accent })
  const face = flipped ? { back, accent } : held

  const rotate = useMotionValue(flipped ? 180 : 0)
  const frontShown = useTransform(rotate, (r) => (r < 90 ? 'visible' : 'hidden'))
  const backShown = useTransform(rotate, (r) => (r >= 90 ? 'visible' : 'hidden'))
  useEffect(() => {
    const controls = animate(rotate, flipped ? 180 : 0, { type: 'spring', stiffness: 140, damping: 18 })
    // face down again: let go of the old answer
    if (!flipped) controls.then(() => setHeld(null))
    return () => controls.stop()
  }, [flipped, rotate])

  return (
    <div className="relative h-44 w-full [perspective:1200px]">
      <motion.div className="relative size-full [transform-style:preserve-3d]" style={{ rotateY: rotate }}>
        <motion.div className="card absolute inset-0 flex flex-col p-4 [backface-visibility:hidden] [-webkit-backface-visibility:hidden]" style={{ visibility: frontShown }}>
          {front}
        </motion.div>
        <motion.div
          className="absolute inset-0 flex flex-col rounded-2xl border-[1.5px] bg-surface p-4 [backface-visibility:hidden] [-webkit-backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{ borderColor: face?.accent ?? 'var(--line)', visibility: backShown }}
        >
          {face?.back}
        </motion.div>
      </motion.div>
    </div>
  )
}

/** Inline result line (hit / strike). */
export function Flash({ show, children, tone }: { show: boolean; children: ReactNode; tone: 'good' | 'bad' | 'info' }) {
  const color = { good: 'var(--good)', bad: 'var(--bad)', info: 'var(--dim)' }[tone]
  return (
    <AnimatePresence mode="popLayout">
      {show && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-start gap-2.5 text-[15px]" role="status">
          <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-white" style={{ background: color }}>
            {tone === 'good' ? (
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={3}>
                <path d="m6 12 4 4 8-8" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={3}>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            )}
          </span>
          <div className="min-w-0 flex-1">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
