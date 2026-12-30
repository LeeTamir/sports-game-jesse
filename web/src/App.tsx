import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Spinner } from './components/ui'
import { useTheme } from './lib/theme'
import About from './pages/About'
import Home from './pages/Home'

const DeepCut = lazy(() => import('./pages/DeepCut'))
const Roulette = lazy(() => import('./pages/Roulette'))
const BidFive = lazy(() => import('./pages/BidFive'))
const Credits = lazy(() => import('./pages/Credits'))
const DailyPage = lazy(() => import('./pages/DailyPage'))
const Archive = lazy(() => import('./pages/Archive'))
const PoolHub = lazy(() => import('./pages/PoolHub'))
const PoolPage = lazy(() => import('./pages/PoolPage'))
const Party = lazy(() => import('./pages/Party'))

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

/** No global nav: each screen has its own back button, like the design. */
export default function App() {
  useTheme()
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ScrollTop />
      <main className="mx-auto min-h-dvh w-full max-w-lg px-5 pt-3 pb-10">
        <ErrorBoundary>
          <Suspense fallback={<Spinner />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/deep-cut" element={<DeepCut />} />
              <Route path="/roulette" element={<Roulette />} />
              <Route path="/bid-five" element={<BidFive />} />
              {/* the first build had one daily of each game, at these two paths */}
              <Route path="/daily/deep-cut" element={<Navigate to="/daily/nba/deep-cut" replace />} />
              <Route path="/daily/roulette" element={<Navigate to="/daily/nba/roulette" replace />} />
              <Route path="/daily/archive" element={<Archive />} />
              <Route path="/daily/:league/:game/:date?" element={<DailyPage />} />
              <Route path="/practice" element={<PoolHub key="practice" set="practice" />} />
              <Route path="/practice/:league/:game/:n" element={<PoolPage set="practice" />} />
              <Route path="/film-room" element={<PoolHub key="filmroom" set="filmroom" />} />
              <Route path="/film-room/:league/:game/:n" element={<PoolPage set="filmroom" />} />
              <Route path="/party" element={<Party />} />
              <Route path="/party/:code" element={<Party />} />
              <Route path="/about" element={<About />} />
              <Route path="/credits" element={<Credits />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
    </BrowserRouter>
  )
}
