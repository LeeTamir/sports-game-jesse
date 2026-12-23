import { useEffect, useState } from 'react'
import { loadMeta, loadPlayers } from './loader'
import { buildIndex, duplicateNames, type SearchIndex } from './search'
import type { League, LeagueMeta, Meta, PlayerInfo } from './types'

export interface LeagueData {
  meta: LeagueMeta
  players: Map<string, PlayerInfo>
  index: SearchIndex
  dupNames: Set<string>
}

const built = new Map<League, Promise<LeagueData>>()

export function getLeagueData(league: League): Promise<LeagueData> {
  let p = built.get(league)
  if (!p) {
    p = Promise.all([loadMeta(), loadPlayers(league)]).then(([meta, players]) => ({
      meta: meta.leagues[league],
      players,
      index: buildIndex(players.values()),
      dupNames: duplicateNames(players.values()),
    }))
    p.catch(() => built.delete(league))
    built.set(league, p)
  }
  return p
}

type Async<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T }

export function useLeague(league: League): Async<LeagueData> {
  const [state, setState] = useState<Async<LeagueData>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    getLeagueData(league).then(
      (data) => live && setState({ status: 'ready', data }),
      (error) => live && setState({ status: 'error', error }),
    )
    return () => {
      live = false
    }
  }, [league])
  // right after a league switch, state still holds the previous league until the effect runs
  if (state.status === 'ready' && state.data.meta.league !== league) return { status: 'loading' }
  return state
}

export function useMeta(): Meta | null {
  const [meta, setMeta] = useState<Meta | null>(null)
  useEffect(() => {
    loadMeta().then(setMeta, () => setMeta(null))
  }, [])
  return meta
}
