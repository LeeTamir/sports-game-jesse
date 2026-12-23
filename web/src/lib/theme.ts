import { useEffect, useState } from 'react'
import { store } from './storage'

export type Theme = 'system' | 'dark' | 'light'

const listeners = new Set<(t: Theme) => void>()
let current: Theme = store.get<Theme>('theme', 'system')

function apply() {
  const dark = current === 'dark' || (current === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b0c' : '#fbfbfa')
}

export function setTheme(t: Theme) {
  current = t
  store.set('theme', t)
  apply()
  listeners.forEach((l) => l(t))
}

/** Theme shared across the app (system / dark / light), applied to <html>. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, set] = useState(current)
  useEffect(() => {
    listeners.add(set)
    const mq = matchMedia('(prefers-color-scheme: dark)')
    apply()
    mq.addEventListener('change', apply)
    return () => {
      listeners.delete(set)
      mq.removeEventListener('change', apply)
    }
  }, [])
  return [theme, setTheme]
}
