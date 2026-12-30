import { API, leaderboardEnabled } from '../daily/api'
import type { PartyInfo } from './protocol'

/** Parties run on the same API as the leaderboards; without it there's no online play. */
export const partyEnabled = leaderboardEnabled

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(8000) })
  if (!r.ok) {
    const msg = await r.json().then((b: { error?: string }) => b.error, () => null)
    throw Object.assign(new Error(msg ?? `HTTP ${r.status}`), { status: r.status })
  }
  return r.json() as Promise<T>
}

export const createParty = (device: string) => call<{ code: string }>('/v1/party', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device }) })

export const partyInfo = (code: string) => call<PartyInfo>(`/v1/party/${code}`)

export const partySocketUrl = (code: string) => `${API.replace(/^http/, 'ws')}/v1/party/${code}/ws`
