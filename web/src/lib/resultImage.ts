import type { ResultModel, Tone } from './results'

/** Light-theme palette for the image, matching the site's light tokens. */
const C = {
  bg: '#fbfbfa',
  card: '#ffffff',
  line: '#e6e6e3',
  ink: '#111111',
  dim: '#6b6b68',
  control: '#efefec',
  accent: '#e85d1f',
  good: '#12a150',
  bad: '#d93a3a',
}

export const TONE_STYLE: Record<Tone, { fill: string; text: string; ring?: string }> = {
  hi: { fill: C.accent, text: '#ffffff' },
  mid: { fill: '#f2a07a', text: C.ink },
  lo: { fill: '#fbdccc', text: C.ink },
  none: { fill: C.control, text: C.ink },
  good: { fill: C.good, text: '#ffffff' },
  miss: { fill: '#ffffff', text: C.bad, ring: C.bad },
}

const FONT = "'Geist Variable', ui-sans-serif, system-ui, sans-serif"

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Draws the result card to a PNG (1080px wide, height to fit). */
export async function renderResultImage(m: ResultModel, url: string): Promise<Blob> {
  await document.fonts?.ready
  const W = 1080
  const P = 72
  const inner = W - P * 2
  const cellH = 64
  const gap = 12
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!

  // measure: lay out cells to know the height
  const cellW = (label: string | undefined, value: string) => {
    ctx.font = `600 30px ${FONT}`
    const vw = ctx.measureText(value).width
    ctx.font = `500 20px ${FONT}`
    const lw = label ? ctx.measureText(label).width : 0
    return Math.max(64, Math.ceil(Math.max(vw, lw)) + 36)
  }
  const layouts = m.rows.map((r) => {
    const pos: { x: number; y: number; w: number }[] = []
    let x = 0
    let y = 0
    for (const c of r.cells) {
      const w = cellW(c.label, c.value)
      if (x > 0 && x + w > inner) {
        x = 0
        y += cellH + (c.label ? 24 : 0) + gap
      }
      pos.push({ x, y, w })
      x += w + gap
    }
    const labelPad = r.cells.some((c) => c.label) ? 24 : 0
    const height = r.cells.length ? y + cellH + labelPad : 0
    return { pos, height, labelPad }
  })
  const headerH = 40 + 70 + 36
  const rowsH = layouts.reduce((s, l) => s + 52 + 16 + l.height + 40, 0)
  const H = P + headerH + rowsH + 70 + P

  const dpr = 1
  canvas.width = W * dpr
  canvas.height = H * dpr
  ctx.scale(dpr, dpr)
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)

  let y = P
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = C.dim
  ctx.font = `500 28px ${FONT}`
  ctx.fillText(`${m.game} · ${m.context}`, P, y + 28)
  y += 40
  ctx.fillStyle = C.ink
  ctx.font = `600 60px ${FONT}`
  ctx.fillText(m.headline, P, y + 58)
  y += 70 + 36

  m.rows.forEach((r, i) => {
    const l = layouts[i]
    // name + score
    ctx.fillStyle = r.color
    ctx.beginPath()
    ctx.arc(P + 9, y + 26, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = C.ink
    ctx.font = `500 34px ${FONT}`
    ctx.fillText(r.name, P + 30, y + 38)
    ctx.font = `600 38px ${FONT}`
    const sw = ctx.measureText(r.score).width
    ctx.fillText(r.score, W - P - sw, y + 38)
    y += 52 + 16
    // cells
    r.cells.forEach((c, k) => {
      const p = l.pos[k]
      const t = TONE_STYLE[c.tone]
      const cy = y + p.y + l.labelPad
      if (c.label) {
        ctx.fillStyle = C.dim
        ctx.font = `500 20px ${FONT}`
        const lw = ctx.measureText(c.label).width
        ctx.fillText(c.label, P + p.x + (p.w - lw) / 2, cy - 8)
      }
      roundRect(ctx, P + p.x, cy, p.w, cellH, 16)
      ctx.fillStyle = t.fill
      ctx.fill()
      if (t.ring) {
        ctx.lineWidth = 3
        ctx.strokeStyle = t.ring
        roundRect(ctx, P + p.x + 1.5, cy + 1.5, p.w - 3, cellH - 3, 15)
        ctx.stroke()
      }
      ctx.fillStyle = t.text
      ctx.font = `600 30px ${FONT}`
      const vw = ctx.measureText(c.value).width
      ctx.fillText(c.value, P + p.x + (p.w - vw) / 2, cy + cellH / 2 + 11)
    })
    y += l.height + 40
  })

  // footer
  ctx.strokeStyle = C.line
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(P, y)
  ctx.lineTo(W - P, y)
  ctx.stroke()
  ctx.fillStyle = C.accent
  ctx.beginPath()
  ctx.arc(P + 9, y + 44, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = C.ink
  ctx.font = `600 30px ${FONT}`
  ctx.fillText('Box Score', P + 30, y + 55)
  if (url) {
    ctx.fillStyle = C.dim
    ctx.font = `400 26px ${FONT}`
    const host = url.replace(/^https?:\/\//, '')
    const uw = ctx.measureText(host).width
    ctx.fillText(host, W - P - uw, y + 55)
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw image'))), 'image/png'))
}
