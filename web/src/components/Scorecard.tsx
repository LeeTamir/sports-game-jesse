import type { GamePlayer } from '../engine/types'
import { Dot } from './ui'

/**
 * Golf-style scorecard for Rank Roulette: a row per player, a column per round, running total and
 * strokes behind the leader. Lowest total leads. `pending` shows the round being revealed.
 */
export function Scorecard({
  players,
  totalRounds,
  played,
  pending,
}: {
  players: GamePlayer[]
  totalRounds: number
  /** played[round][player] = points that round */
  played: number[][]
  /** costs for the round in progress (shown highlighted), if any */
  pending?: (number | null)[]
}) {
  const rounds = Array.from({ length: totalRounds }, (_, r) => r)
  const cell = (r: number, p: number): number | null => (r < played.length ? played[r][p] : r === played.length && pending ? pending[p] : null)
  const totals = players.map((_, p) => rounds.reduce((sum, r) => sum + (cell(r, p) ?? 0), 0))
  const best = Math.min(...totals)
  const anyScore = played.length > 0 || pending?.some((c) => c != null)
  const live = pending ? played.length : -1
  return (
    <div className="card overflow-x-auto">
      <table className="tabnum w-full border-collapse text-[15px]">
        <thead>
          <tr className="text-[12px] text-dim">
            <th scope="col" className="sticky left-0 bg-surface py-2 pr-2 pl-3.5 text-left font-medium">
              Player
            </th>
            {rounds.map((r) => (
              <th key={r} scope="col" className={`min-w-7 px-1 py-2 text-center font-medium ${r === live ? 'text-accent' : ''}`}>
                {r + 1}
              </th>
            ))}
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Total
            </th>
            {players.length > 1 && (
              <th scope="col" className="py-2 pr-3.5 pl-1 text-right font-medium">
                Back
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {players.map((pl, p) => {
            const leads = anyScore && totals[p] === best
            return (
              <tr key={p} className="border-t border-line-soft">
                <th scope="row" className="sticky left-0 bg-surface py-2.5 pr-2 pl-3.5 text-left font-medium">
                  <span className="flex max-w-28 items-center gap-1.5 truncate">
                    <Dot color={pl.color} />
                    {pl.name}
                  </span>
                </th>
                {rounds.map((r) => {
                  const v = cell(r, p)
                  return (
                    <td key={r} className={`px-1 py-2.5 text-center ${r === live ? 'bg-fill font-semibold' : ''} ${v === 0 ? 'text-good' : v == null ? 'text-faint' : ''}`}>
                      {v == null ? '·' : v}
                    </td>
                  )
                })}
                <td className="px-2 py-2.5 text-right text-base font-semibold">{totals[p]}</td>
                {players.length > 1 && (
                  <td className={`py-2.5 pr-3.5 pl-1 text-right text-sm ${leads ? 'font-medium text-accent' : 'text-dim'}`}>{!anyScore ? '–' : leads ? 'Lead' : `+${totals[p] - best}`}</td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
