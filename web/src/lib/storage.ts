/**
 * Persistence behind one small interface. Today it is localStorage; swapping in an account-backed
 * implementation (API + local cache) only needs a new `KV` — game code never touches localStorage.
 */
export interface KV {
  get<T>(key: string, fallback: T): T
  set<T>(key: string, value: T): void
}

const PREFIX = 'bsg:'

export const localKV: KV = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      return raw == null ? fallback : JSON.parse(raw)
    } catch {
      return fallback
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
      /* storage full or blocked: play on without saving */
    }
  },
}

export const store: KV = localKV

export interface HistoryItem {
  game: 'deepcut' | 'roulette' | 'bidfive'
  at: string
  summary: string
  winner?: string
}

export function recordGame(item: Omit<HistoryItem, 'at'>) {
  const list = store.get<HistoryItem[]>('history', [])
  store.set('history', [{ ...item, at: new Date().toISOString() }, ...list].slice(0, 100))
}
