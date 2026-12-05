/* Peças pequenas do app: quantidade, selo de foil, idioma, preço e botões */
import { Minus, Plus, Trash } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useI18n, useT } from '../../lib/i18n'
import { money } from '../../lib/money'

export function QtyStepper({ value, onChange, min = 0, removeAtZero = true }: { value: number; onChange: (n: number) => void; min?: number; removeAtZero?: boolean }) {
  const t = useT()
  const minusIsRemove = removeAtZero && value <= 1 && min === 0
  return (
    <div className="flex items-center rounded-full border border-line bg-ink/60">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min && !minusIsRemove}
        aria-label={minusIsRemove ? t('Remove') : t('One less')}
        className="grid h-8 w-8 place-items-center rounded-full text-parchment/70 hover:text-parchment disabled:opacity-30"
      >
        {minusIsRemove ? <Trash className="h-3.5 w-3.5 text-red-300/80" aria-hidden /> : <Minus className="h-3.5 w-3.5" aria-hidden />}
      </button>
      <span className="min-w-6 text-center text-sm font-semibold tabular-nums">{value}</span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        aria-label={t('One more')}
        className="grid h-8 w-8 place-items-center rounded-full text-parchment/70 hover:text-parchment"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}

export function FoilBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`rounded bg-gradient-to-r from-fuchsia-400/80 via-amber-200/90 to-sky-400/80 px-1 text-[0.6rem] font-bold tracking-wide text-ink ${className}`}>
      FOIL
    </span>
  )
}

export function LangBadge({ lang }: { lang: string }) {
  if (!lang || lang === 'en') return null
  return <span className="rounded border border-parchment/30 px-1 text-[0.6rem] font-semibold uppercase text-parchment/70">{lang}</span>
}

export function Usd({ value, className = '' }: { value: number | string | null | undefined; className?: string }) {
  const { locale } = useI18n()
  const text = money(value, 'USD', locale)
  if (value === null || value === undefined || !text) return <span className={`text-parchment/30 ${className}`}>—</span>
  return <span className={`tabular-nums text-emerald-300/90 ${className}`}>{text}</span>
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode; variant?: 'primary' | 'ghost' | 'outline' | 'danger' }

export function Btn({ variant = 'primary', className = '', children, ...rest }: BtnProps) {
  const look = {
    primary: 'btn-ember text-ink font-semibold',
    outline: 'border border-gold/60 text-gold hover:border-gold hover:bg-gold/10 font-semibold',
    ghost: 'text-parchment/75 hover:bg-parchment/10 hover:text-parchment',
    danger: 'border border-red-400/40 text-red-300 hover:bg-red-500/10',
  }[variant]
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm transition disabled:pointer-events-none disabled:opacity-40 ${look} ${className}`}
    >
      {children}
    </button>
  )
}

/** Cabeçalho das páginas (menos o scanner, que é a câmera em tela cheia) */
export function PageHeader({ title, left, right }: { title: ReactNode; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ink/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-3">
        {left}
        <h1 className="min-w-0 flex-1 truncate font-display text-2xl text-parchment">{title}</h1>
        {right}
      </div>
    </header>
  )
}
