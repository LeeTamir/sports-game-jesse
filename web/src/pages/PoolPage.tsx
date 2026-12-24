import { useParams } from 'react-router-dom'
import { boardId, POOL_SIZE, type BoardRef, type PoolSet } from '../daily/board'
import { loadPool } from '../data/loader'
import { isLeague, LoadGate, Missing, SET_NAME, SET_PATH, slugToGame, useAsync } from '../components/DailyBits'
import { RankedDeepCut } from './RankedDeepCut'
import { RankedRoulette } from './RankedRoulette'

/** /practice/:league/:game/:n and /film-room/:league/:game/:n: one puzzle from a practice set. */
export default function PoolPage({ set }: { set: PoolSet }) {
  const params = useParams()
  const league = params.league
  const game = slugToGame(params.game)
  const n = Number(params.n)
  const ok = isLeague(league) && game != null && Number.isInteger(n) && n >= 1 && n <= POOL_SIZE[set]
  const board = ok ? ({ kind: 'pool', set, league, game, n } as const satisfies BoardRef) : null
  const file = useAsync(() => (board ? loadPool(board) : Promise.reject(new Error('not found'))), [board && boardId(board)])
  const missing = { title: 'No such puzzle', text: `${SET_NAME[set]} has ${POOL_SIZE[set]} puzzles per sport and game.` }
  if (!board) return <Missing {...missing} />
  const back = `${SET_PATH[set]}?league=${board.league}&game=${board.game}`
  return (
    <LoadGate state={file} missing={missing}>
      {(p) =>
        p.game === 'roulette' ? (
          <RankedRoulette key={boardId(board)} board={board} rl={p.roulette} live back={back} />
        ) : (
          <RankedDeepCut key={boardId(board)} board={board} dc={p.deepcut} live back={back} />
        )
      }
    </LoadGate>
  )
}
