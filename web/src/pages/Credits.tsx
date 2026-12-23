import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, PageTitle, Segmented, Spinner, TopBar } from '../components/ui'
import { loadCredits } from '../data/loader'
import { normalize } from '../data/search'
import type { League, PhotoCredit } from '../data/types'

const PAGE = 200

type State = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; credits: (PhotoCredit & { key: string })[] }

export default function Credits() {
  const [league, setLeague] = useState<League>('nba')
  const [state, setState] = useState<State>({ status: 'loading' })
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const q = normalize(useDeferredValue(query))

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    loadCredits(league).then(
      (list) => live && setState({ status: 'ready', credits: list.map((c) => ({ ...c, key: normalize(c.name) })) }),
      (e: unknown) => live && setState({ status: 'error', error: String(e) }),
    )
    return () => {
      live = false
    }
  }, [league])

  useEffect(() => setLimit(PAGE), [q, league])

  const matches = useMemo(() => {
    if (state.status !== 'ready') return []
    return q ? state.credits.filter((c) => c.key.includes(q)) : state.credits
  }, [state, q])

  return (
    <div className="space-y-5">
      <TopBar back="/" backLabel="Back home" />
      <PageTitle title="Photo credits">
        Player photos come from{' '}
        <a className="underline" href="https://commons.wikimedia.org" target="_blank" rel="noreferrer">
          Wikimedia Commons
        </a>{' '}
        under free licenses. Each one is listed here with its author and license. Photos are shown cropped and
        resized. Players without a freely licensed photo get a monogram. See also{' '}
        <Link to="/about" className="underline">
          sources & methods
        </Link>
        .
      </PageTitle>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Segmented
          label="League"
          value={league}
          onChange={setLeague}
          options={[
            { value: 'nba', label: 'NBA' },
            { value: 'nfl', label: 'NFL' },
          ]}
          className="sm:w-48"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by player name"
          aria-label="Filter by player name"
          autoComplete="off"
          spellCheck={false}
          className="min-h-11 flex-1 rounded-xl bg-fill px-4 text-base outline-none"
        />
      </div>

      {state.status === 'loading' && <Spinner label="Loading credits" />}
      {state.status === 'error' && <p className="panel p-5 text-sm text-dim">No photo credits are available for this league yet.</p>}
      {state.status === 'ready' && (
        <>
          <p className="text-sm text-dim" aria-live="polite">
            {q ? `${matches.length.toLocaleString()} of ${state.credits.length.toLocaleString()} photos` : `${state.credits.length.toLocaleString()} photos`}
          </p>
          <ul className="card divide-y divide-line-soft text-sm">
            {matches.slice(0, limit).map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5">
                <span className="font-medium">{c.name}</span>
                <span className="min-w-0 flex-1 text-dim">
                  Photo: {c.author} ·{' '}
                  {c.licenseUrl ? (
                    <a className="underline" href={c.licenseUrl} target="_blank" rel="noreferrer license">
                      {c.license}
                    </a>
                  ) : (
                    c.license
                  )}{' '}
                  ·{' '}
                  <a className="underline" href={c.file} target="_blank" rel="noreferrer">
                    Commons file
                  </a>
                </span>
              </li>
            ))}
            {matches.length === 0 && <li className="px-4 py-6 text-center text-dim">No photos match “{query}”.</li>}
          </ul>
          {matches.length > limit && (
            <div className="text-center">
              <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                Show more ({(matches.length - limit).toLocaleString()} left)
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
