// As cores do site (frontend/src/index.css)
export const colors = {
  ink: '#09090b',
  surface: '#141417',
  raised: '#1c1c21',
  line: '#2a2a30',
  parchment: '#f2f2f0',
  muted: 'rgba(242,242,240,0.6)',
  faint: 'rgba(242,242,240,0.35)',
  gold: '#ecb93f',
  ember: '#e4572e',
  green: '#4ade80',
  red: '#f87171',
}

/** Preço em dólar como no site ("US$ 2,55" em português) */
export function usd(value: number | null | undefined, lang: string): string {
  if (value == null) return '—'
  return lang === 'pt' ? `US$ ${value.toFixed(2).replace('.', ',')}` : `$${value.toFixed(2)}`
}
