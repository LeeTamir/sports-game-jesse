import { AnimatePresence, motion } from 'motion/react'
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg' }) {
  const v = {
    primary: 'bg-ink text-inverse hover:opacity-90',
    secondary: 'bg-control text-ink hover:brightness-95 dark:hover:brightness-125',
    ghost: 'text-dim hover:text-ink',
    danger: 'bg-control text-bad',
  }[variant]
  const s = { sm: 'min-h-10 px-3.5 text-[15px] rounded-xl', md: 'min-h-12 px-5 text-base rounded-xl', lg: 'min-h-14 px-6 text-[17px] rounded-[14px]' }[size]
  return (
    <button
      className={`inline-flex items-center ${className.includes('justify-') ? '' : 'justify-center'} gap-2 font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 ${v} ${s} ${className}`}
      {...rest}
    />
  )
}

/** iOS-style segmented control. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className = '',
}: {
  value: T
  options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[]
  onChange: (v: T) => void
  label: string
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-xl bg-control p-[3px] ${className}`}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`relative min-h-10 flex-1 basis-0 whitespace-nowrap rounded-[9px] px-2 text-[15px] transition disabled:opacity-35 ${on ? 'font-semibold text-ink' : 'font-medium text-dim'}`}
          >
            {on && (
              <motion.span
                layoutId={`seg-${label}`}
                className="absolute inset-0 rounded-[9px] bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.12)] dark:bg-[#2c2c31]"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  format = String,
  label,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  format?: (v: number) => string
  label: string
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v))
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button aria-label={`Decrease ${label}`} onClick={() => onChange(clamp(value - step))} disabled={value <= min} className="grid size-12 place-items-center rounded-xl bg-control text-xl disabled:opacity-35">
        −
      </button>
      <output className="tabnum flex-1 text-center text-[26px] font-semibold tracking-tight">{format(value)}</output>
      <button aria-label={`Increase ${label}`} onClick={() => onChange(clamp(value + step))} disabled={value >= max} className="grid size-12 place-items-center rounded-xl bg-control text-xl disabled:opacity-35">
        +
      </button>
    </div>
  )
}

export function Chevron({ dir = 'right', className = '' }: { dir?: 'right' | 'down' | 'left'; className?: string }) {
  const d = { right: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6', left: 'm15 6-6 6 6 6' }[dir]
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`size-4 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={2.2}>
      <path d={d} />
    </svg>
  )
}

/** Back link on the left, small meta text on the right. */
export function TopBar({ back = '/', backLabel = 'Back', right }: { back?: string | (() => void); backLabel?: string; right?: ReactNode }) {
  const cls = '-ml-3 grid size-11 place-items-center text-ink'
  return (
    <div className="flex h-11 items-center justify-between">
      {typeof back === 'string' ? (
        <Link to={back} aria-label={backLabel} className={cls}>
          <Chevron dir="left" className="size-[22px]" />
        </Link>
      ) : (
        <button onClick={back} aria-label={backLabel} className={cls}>
          <Chevron dir="left" className="size-[22px]" />
        </button>
      )}
      {right && <div className="text-[13px] text-dim">{right}</div>}
    </div>
  )
}

export function ListGroup({ label, children, footer }: { label?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="space-y-2">
      {label && <h2 className="label ml-1">{label}</h2>}
      <div className="card divide-y divide-line-soft overflow-hidden">{children}</div>
      {footer && <p className="ml-1 text-[13px] text-dim">{footer}</p>}
    </section>
  )
}

export function ListRow({ label, value, onClick, disabled }: { label: ReactNode; value?: ReactNode; onClick?: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex min-h-[54px] w-full items-center gap-3 px-4 text-left text-base transition hover:bg-fill/60 disabled:opacity-40">
      <span className="flex-1">{label}</span>
      {value != null && <span className="max-w-[60%] truncate text-right text-dim">{value}</span>}
      {onClick && <Chevron className="text-faint" />}
    </button>
  )
}

/** Bottom sheet. Closes on backdrop tap and Escape. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={title}>
          <motion.button aria-label="Close" className="absolute inset-0 bg-black/35" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className="relative mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-[20px] bg-surface px-5 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-sheet)]"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <div aria-hidden className="mx-auto mb-3.5 h-[5px] w-9 rounded-full bg-line" />
            <h3 className="title mb-1.5 text-xl">{title}</h3>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

export function OptionList<T extends string | number>({
  options,
  value,
  onPick,
}: {
  options: { value: T; label: ReactNode; note?: ReactNode; disabled?: boolean }[]
  value: T
  onPick: (v: T) => void
}) {
  return (
    <div className="divide-y divide-line-soft">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            disabled={o.disabled}
            onClick={() => onPick(o.value)}
            className={`flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left text-[17px] disabled:opacity-35 ${on ? 'font-semibold' : ''}`}
          >
            <span>
              {o.label}
              {o.note && <span className="block text-[13px] font-normal text-dim">{o.note}</span>}
            </span>
            {on && (
              <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth={2.6}>
                <path d="m5 12 5 5 9-10" />
              </svg>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="label ml-1">{label}</h3>
        {hint && <span className="text-xs text-dim">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-5">
      {kicker && <p className="text-[13px] text-dim">{kicker}</p>}
      <h1 className="title text-[30px] leading-tight">{title}</h1>
      {children && <div className="mt-1.5 max-w-prose text-dim">{children}</div>}
    </header>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-dim" role="status">
      <div className="size-7 animate-spin rounded-full border-[3px] border-line border-t-ink" />
      <span className="text-sm">{label}…</span>
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div className="card p-4 text-bad" role="alert">
      Couldn’t load game data: {String((error as Error)?.message ?? error)}
    </div>
  )
}

/** Sticky bottom action area for a screen's primary button. */
export function BottomBar({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-b from-transparent to-bg to-30% px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
}

export function Dot({ color, className = '' }: { color: string; className?: string }) {
  return <span aria-hidden className={`inline-block size-2 shrink-0 rounded-full ${className}`} style={{ background: color }} />
}
