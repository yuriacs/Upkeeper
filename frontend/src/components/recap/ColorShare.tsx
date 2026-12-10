/*
 * Divisão das cores (identidade dos decks jogados) numa barra segmentada: um bloco por cor, na
 * ordem WUBRG, com a fatia escrita dentro quando cabe. A legenda dá o símbolo de mana, o nome e a
 * contagem, então a barra nunca depende só da cor (branco, preto e incolor quase não têm cor).
 */
import type { CSSProperties } from 'react'
import { COLOR_NAMES } from '../../lib/colors'
import { useI18n } from '../../lib/i18n'
import { COLOR_ORDER, MANA_HEX, inkOn, percent } from '../../lib/recap'

const INSIDE = 10 // fatia mínima (%) para escrever dentro do bloco

export default function ColorShare({
  colors,
  unit,
  className = '',
}: {
  colors: Record<string, number>
  /** A contagem de cada cor, já no texto ("4 partidas") */
  unit: (n: number) => string
  className?: string
}) {
  const { t } = useI18n()
  const parts = COLOR_ORDER.filter((c) => colors[c]).map((c) => ({ key: c, value: colors[c] }))
  const total = parts.reduce((n, p) => n + p.value, 0)
  if (!total) return null
  const name = (c: string) => t(COLOR_NAMES[c] ?? c)
  return (
    <div className={`@container ${className}`}>
      <div
        role="img"
        aria-label={parts.map((p) => `${name(p.key)}: ${unit(p.value)}, ${percent(p.value, total)}%`).join('; ')}
        className="flex h-7 gap-0.5"
      >
        {parts.map((p, i) => {
          const share = percent(p.value, total)
          return (
            <div
              key={p.key}
              title={`${name(p.key)}: ${unit(p.value)} · ${share}%`}
              style={{ flexGrow: p.value, background: MANA_HEX[p.key], color: inkOn(MANA_HEX[p.key]), '--i': i } as CSSProperties}
              className="recap-grow flex min-w-0 basis-0 items-center overflow-hidden rounded-[4px] px-1.5 text-xs font-semibold"
            >
              {share >= INSIDE && `${share}%`}
            </div>
          )
        })}
      </div>
      <ul className="mt-3 grid grid-cols-1 gap-x-5 gap-y-1.5 text-sm @lg:grid-cols-2">
        {parts.map((p) => {
          const share = percent(p.value, total)
          return (
            <li key={p.key} className="flex min-w-0 items-center gap-2">
              <i className={`ms ms-${p.key.toLowerCase()} ms-cost ms-shadow shrink-0`} aria-hidden />
              <span className="truncate text-parchment/85">{name(p.key)}</span>
              <span className="ml-auto shrink-0 text-parchment/55">
                {unit(p.value)}
                {share < INSIDE && ` · ${share}%`}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
