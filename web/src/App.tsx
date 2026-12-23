import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Spinner } from './components/ui'
import { useTheme } from './lib/theme'
import About from './pages/About'
import Home from './pages/Home'

const DeepCut = lazy(() => import('./pages/DeepCut'))
const Roulette = lazy(() => import('./pages/Roulette'))
const BidFive = lazy(() => import('./pages/BidFive'))
const Credits = lazy(() => import('./pages/Credits'))
const DailyDeepCut = lazy(() => import('./pages/DailyDeepCut'))
const DailyRoulette = lazy(() => import('./pages/DailyRoulette'))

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
              <Route path="/daily/deep-cut" element={<DailyDeepCut />} />
              <Route path="/daily/roulette" element={<DailyRoulette />} />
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
