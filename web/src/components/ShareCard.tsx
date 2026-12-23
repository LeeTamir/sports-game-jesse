import { useState } from 'react'
import { renderResultImage } from '../lib/resultImage'
import { resultText, type ResultModel, type Tone } from '../lib/results'
import { siteUrl } from '../lib/share'
import { Button, Dot } from './ui'

const TONE_CLASS: Record<Tone, string> = {
  hi: 'bg-accent text-white',
  mid: 'bg-[color-mix(in_srgb,var(--accent)_55%,var(--surface))] text-ink',
  lo: 'bg-[color-mix(in_srgb,var(--accent)_22%,var(--surface))] text-ink',
  none: 'bg-control text-ink',
  good: 'bg-good text-white',
  miss: 'bg-surface text-bad ring-2 ring-inset ring-bad',
}

export function ResultCells({ cells, size = 'md' }: { cells: ResultModel['rows'][number]['cells']; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-7 min-w-7 px-1.5 text-[13px] rounded-lg' : 'h-9 min-w-9 px-2 text-sm rounded-[10px]'
  return (
    <div className="flex flex-wrap gap-1.5">
      {cells.map((c, i) => (
        <span key={i} className="flex flex-col items-center gap-0.5">
          {c.label && <span className="text-[11px] text-dim">{c.label}</span>}
          <span className={`tabnum grid place-items-center font-semibold ${box} ${TONE_CLASS[c.tone]}`}>{c.value}</span>
        </span>
      ))}
    </div>
  )
}

/** Results summary with share-as-image and copy-as-text. */
export function ShareCard({ model }: { model: ResultModel }) {
  const [status, setStatus] = useState<string | null>(null)
  const flash = (s: string) => {
    setStatus(s)
    setTimeout(() => setStatus(null), 2500)
  }
  const url = siteUrl()

  const shareImage = async () => {
    try {
      const blob = await renderResultImage(model, url)
      const file = new File([blob], 'box-score-result.png', { type: 'image/png' })
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
      if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ files: [file], text: `${model.game}: ${model.headline}` })
        flash('Shared')
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      flash('Image saved')
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') flash('Couldn’t make the image')
    }
  }
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(resultText(model, url))
      flash('Copied')
    } catch {
      flash('Couldn’t copy')
    }
  }

  return (
    <section className="card p-4" aria-label="Shareable result">
      <p className="text-[13px] text-dim">
        {model.game} · {model.context}
      </p>
      <h2 className="title mt-0.5 text-xl">{model.headline}</h2>
      <div className="mt-3 space-y-3.5">
        {model.rows.map((r, i) => (
          <div key={i} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-[15px]">
              <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                <Dot color={r.color} />
                {r.name}
              </span>
              <span className="tabnum font-semibold">{r.score}</span>
            </div>
            <ResultCells cells={r.cells} />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-dim">
        {model.legend.map((l) => (
          <span key={l.text} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-[3px] ${TONE_CLASS[l.tone]}`} />
            {l.text}
          </span>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Button size="sm" onClick={shareImage}>
          Share image
        </Button>
        <Button size="sm" variant="secondary" onClick={copyText}>
          Copy text
        </Button>
        <span className="ml-1 text-sm text-dim" role="status">
          {status}
        </span>
      </div>
    </section>
  )
}
