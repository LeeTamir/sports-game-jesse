import { useState } from 'react'
import { teamColor } from '../data/teams'
import type { League, PlayerInfo } from '../data/types'

export function initials(name: string) {
  const parts = name.replace(/\b(Jr|Sr|II|III|IV)\.?$/i, '').trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** "Ronald Holland II" -> "Holland", "Jaren Jackson Jr." -> "Jackson". */
export function lastName(name: string) {
  const parts = name.trim().split(/\s+/)
  while (parts.length > 1 && /^(jr|sr|ii|iii|iv|v)\.?$/i.test(parts[parts.length - 1])) parts.pop()
  return parts[parts.length - 1] ?? name
}

/** Player photo (Wikimedia Commons, credited on /credits) or a quiet initials circle. */
export function Avatar({ player, size = 40 }: { league?: League; player: Pick<PlayerInfo, 'n' | 'hs' | 'tm'>; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.36) }
  if (player.hs && broken !== player.hs) {
    return (
      <img
        src={player.hs}
        alt=""
        decoding="async"
        loading="lazy"
        onError={() => setBroken(player.hs ?? null)}
        style={style}
        className="shrink-0 rounded-full bg-control object-cover object-[50%_20%]"
      />
    )
  }
  return (
    <span aria-hidden style={style} className="grid shrink-0 place-items-center rounded-full bg-control font-semibold text-dim">
      {initials(player.n)}
    </span>
  )
}

/** Team abbreviation as quiet text with a small team-color dot. */
export function TeamChip({ league, abbr, className = '' }: { league: League; abbr: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[13px] font-normal text-faint ${className}`}>
      <span aria-hidden className="size-1.5 rounded-full" style={{ background: teamColor(league, abbr) }} />
      {abbr}
    </span>
  )
}

export function years(p: Pick<PlayerInfo, 'f' | 't'>, league: League) {
  const lab = (s: number) => (league === 'nba' ? `${s - 1}–${String(s).slice(-2)}` : String(s))
  return p.f === p.t ? lab(p.f) : league === 'nba' ? `${p.f - 1}–${String(p.t).slice(-2)}` : `${p.f}–${p.t}`
}

export function PlayerLine({ league, p, dup }: { league: League; p: PlayerInfo; dup?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar league={league} player={p} size={36} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.n}</span>
        <span className="flex items-center gap-2 text-[13px] text-dim">
          {p.p && <span>{p.p}</span>}
          <span>{years(p, league)}</span>
          {(dup ? p.tm : p.tm.slice(0, 2)).map((t) => (
            <TeamChip key={t} league={league} abbr={t} />
          ))}
        </span>
      </span>
    </span>
  )
}

export function PlayerDot({ color, label }: { color: string; label?: string }) {
  return <span aria-label={label} className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />
}
