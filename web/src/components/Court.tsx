import type { BidCard, League } from '../data/types'
import type { GamePlayer } from '../engine/types'
import { lastName } from './PlayerBits'

const SPOTS: Record<League, Record<string, [number, number]>> = {
  nba: { PG: [50, 16], SG: [15, 42], SF: [85, 42], PF: [31, 76], C: [69, 76] },
  nfl: { DEF: [50, 15], WR: [14, 52], TE: [86, 52], QB: [50, 58], RB: [50, 84] },
}

function Lines({ league }: { league: League }) {
  if (league === 'nba') {
    return (
      <svg aria-hidden viewBox="0 0 350 330" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 size-full">
        <g fill="none" stroke="var(--line)" strokeWidth={1.5}>
          <path d="M22 330 V250 A153 153 0 0 1 328 250 V330" />
          <rect x="122" y="200" width="106" height="130" />
          <path d="M122 200 A53 53 0 0 1 228 200" />
          <circle cx="175" cy="306" r="8" />
        </g>
      </svg>
    )
  }
  return (
    <svg aria-hidden viewBox="0 0 350 330" preserveAspectRatio="none" className="absolute inset-0 size-full">
      <g stroke="var(--line)" strokeWidth={1.5}>
        {[40, 100, 160, 220, 280].map((y) => (
          <line key={y} x1="0" x2="350" y1={y} y2={y} />
        ))}
      </g>
      <line x1="0" x2="350" y1="128" y2="128" stroke="var(--accent)" strokeOpacity={0.5} strokeWidth={2} strokeDasharray="6 5" />
    </svg>
  )
}

/** Half court (NBA) or field (NFL) showing the player a manager holds at each position. */
export function Court({
  league,
  manager,
  roster,
  cards,
  highlight,
  compact,
}: {
  league: League
  manager: GamePlayer
  roster: Record<string, { cardId: string; price: number } | null>
  cards: Record<string, BidCard>
  highlight?: string
  compact?: boolean
}) {
  const node = compact ? 'size-9 text-[13px]' : 'size-12 text-[17px]'
  return (
    <div className={`relative w-full overflow-hidden ${compact ? 'aspect-[350/260]' : 'aspect-[350/300]'}`} role="img" aria-label={`${manager.name}'s lineup`}>
      <Lines league={league} />
      {Object.entries(SPOTS[league]).map(([slot, [x, y]]) => {
        const held = roster[slot]
        const card = held ? cards[held.cardId] : undefined
        const live = !held && highlight === slot
        const last = card ? lastName(card.name) : live ? 'On the block' : 'Open'
        return (
          <div key={slot} className="absolute flex w-24 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1" style={{ left: `${x}%`, top: `${y}%` }}>
            {card ? (
              <span className={`tabnum grid place-items-center rounded-full font-semibold text-white ${node}`} style={{ background: manager.color }}>
                {card.rating}
              </span>
            ) : (
              <span
                className={`grid place-items-center rounded-full bg-surface font-medium ${node} ${live ? 'animate-pulse border-2 border-accent text-accent' : 'border-[1.5px] border-dashed border-faint text-dim'}`}
              >
                {slot}
              </span>
            )}
            {!compact && (
              <span className={`max-w-full truncate text-xs ${card ? 'font-medium text-ink' : live ? 'font-medium text-accent' : 'text-dim'}`}>{last}</span>
            )}
            {!compact && card && <span className="-mt-1 text-[11px] text-dim">{slot}</span>}
          </div>
        )
      })}
    </div>
  )
}
