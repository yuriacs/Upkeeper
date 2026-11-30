import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FerrisWheel, Shuffle, Trash2 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { useTable } from './tableUtils'

/*
 * Mini-grimório de Atrações (Unfinity): um deck separado, só de Atrações, para comandantes como
 * Myra the Magnificent. "Abrir uma Atração" põe a do topo no campo; "Rolar para visitar" rola um d6
 * e visita as que têm aquele número aceso. As cartas vêm do Scryfall (cada impressão de uma Atração
 * acende números diferentes).
 */

type Print = { id: string; name: string; image: string; small: string; lights: number[] }

type ScryAttraction = {
  id: string
  name: string
  attraction_lights?: number[]
  image_uris?: { normal: string; small: string }
}

async function loadAttractions(): Promise<Print[]> {
  const out: Print[] = []
  let url: string | null =
    `https://api.scryfall.com/cards/search?q=${encodeURIComponent('t:attraction game:paper')}&unique=prints&order=name`
  for (let page = 0; url && page < 5; page++) {
    const r: Response = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!r.ok) break
    const d: { data?: ScryAttraction[]; has_more?: boolean; next_page?: string } = await r.json()
    for (const c of d.data ?? []) {
      if (c.image_uris && c.attraction_lights?.length)
        out.push({ id: c.id, name: c.name, image: c.image_uris.normal, small: c.image_uris.small, lights: c.attraction_lights })
    }
    url = d.has_more && d.next_page ? d.next_page : null
  }
  return out
}

/** Os números de 1 a 6 da Atração, com os acesos em destaque */
export function Lights({ lights, size = 'md' }: { lights: number[]; size?: 'sm' | 'md' }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <span
          key={n}
          className={`grid place-items-center rounded-full font-bold ${
            size === 'sm' ? 'h-3 w-3 text-[0.45rem]' : 'h-4 w-4 text-[0.6rem]'
          } ${lights.includes(n) ? 'bg-gold text-ink' : 'bg-ink/80 text-parchment/30 ring-1 ring-line'}`}
        >
          {n}
        </span>
      ))}
    </span>
  )
}

const DECK_MIN = 10

export function AttractionDeckDialog({ loaded, onClose }: { loaded: number; onClose: () => void }) {
  const t = useT()
  const { send } = useTable()
  const query = useQuery({ queryKey: ['scryfall-attractions'], queryFn: loadAttractions, staleTime: Infinity })
  const prints = useMemo(() => query.data ?? [], [query.data])
  // Uma impressão por nome (o deck de Atrações não repete nome)
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('')
  const [hover, setHover] = useState<Print | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const names = useMemo(() => [...new Set(prints.map((p) => p.name))], [prints])
  const q = filter.trim().toLowerCase()
  const shownNames = q ? names.filter((n) => n.toLowerCase().includes(q)) : names
  const count = Object.keys(picked).length
  const toggle = (p: Print) =>
    setPicked((cur) => {
      const next = { ...cur }
      if (next[p.name] === p.id) delete next[p.name]
      else next[p.name] = p.id
      return next
    })
  const random = () => {
    const pool = [...names].sort(() => Math.random() - 0.5).slice(0, DECK_MIN)
    const next: Record<string, string> = {}
    for (const name of pool) {
      const options = prints.filter((p) => p.name === name)
      next[name] = options[Math.floor(Math.random() * options.length)].id
    }
    setPicked(next)
  }
  const use = () => {
    const byId = new Map(prints.map((p) => [p.id, p]))
    const cards = Object.values(picked)
      .map((id) => byId.get(id)!)
      .map((p) => ({ name: p.name, image: p.image, lights: p.lights }))
    send({ type: 'attractions', cards })
    onClose()
  }
  const btn = 'rounded-md border border-line px-3 py-1.5 text-sm transition hover:border-parchment/40 hover:bg-parchment/10'
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t('Attraction deck')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-5xl flex-col rounded-xl border border-line bg-ink"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <FerrisWheel className="h-5 w-5 text-gold" aria-hidden />
          <h2 className="font-display text-2xl">{t('Attraction deck')}</h2>
          <button onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            ✕
          </button>
        </div>
        <div className="space-y-2 px-4 pt-3 text-xs text-parchment/60">
          <p>
            {t(
              'A separate mini-library of Attractions (Unfinity), for commanders like Myra the Magnificent. “Open an Attraction” puts the top one onto your battlefield; “Roll to visit” rolls a d6 and visits the Attractions you control with that number lit. Pick at least 10, each with a different name.',
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button className={`${btn} inline-flex items-center gap-1.5`} onClick={random} disabled={!names.length}>
              <Shuffle className="h-4 w-4" aria-hidden />
              {t('Random {n}', { n: DECK_MIN })}
            </button>
            {count > 0 && (
              <button className={btn} onClick={() => setPicked({})}>
                {t('Clear selection')}
              </button>
            )}
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t('Filter by name')}
              className="ml-auto rounded-md border border-line bg-surface px-2 py-1 text-sm text-parchment focus:border-gold focus:outline-none"
            />
          </div>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
            {query.isLoading && <p className="text-sm text-parchment/50">{t('Loading Attractions from Scryfall…')}</p>}
            {query.isError || (query.isSuccess && !prints.length) ? (
              <p className="text-sm text-red-300">{t('Couldn’t load the Attractions from Scryfall. Try again later.')}</p>
            ) : null}
            {shownNames.map((name) => (
              <section key={name}>
                <h3 className={`mb-1.5 text-xs font-semibold tracking-wide uppercase ${picked[name] ? 'text-gold' : 'text-parchment/60'}`}>
                  {name}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {prints
                    .filter((p) => p.name === name)
                    .map((p) => {
                      const on = picked[name] === p.id
                      return (
                        <button
                          key={p.id}
                          onClick={() => toggle(p)}
                          onMouseEnter={() => setHover(p)}
                          onMouseLeave={() => setHover(null)}
                          aria-pressed={on}
                          title={name}
                          className={`flex w-[96px] flex-col items-center gap-1 rounded-md p-1 transition ${
                            on ? 'bg-gold/15 ring-2 ring-gold' : 'hover:bg-parchment/5'
                          }`}
                        >
                          <img src={p.small} alt={name} loading="lazy" className="w-full rounded-[5%]" />
                          <Lights lights={p.lights} size="sm" />
                        </button>
                      )
                    })}
                </div>
              </section>
            ))}
          </div>
          {/* Coluna da carta ampliada sempre reservada (sem ela a grade mudava de largura e piscava) */}
          <div className="hidden w-64 shrink-0 p-4 lg:block" aria-hidden>
            {hover && <img src={hover.image} alt="" className="w-full rounded-[4.5%] shadow-2xl shadow-black" />}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">
          {loaded > 0 && (
            <button
              className={`${btn} mr-auto inline-flex items-center gap-1.5 hover:text-red-300`}
              onClick={() => {
                send({ type: 'attractions', cards: [] })
                onClose()
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              {t('Remove Attraction deck')}
            </button>
          )}
          {count > 0 && count < DECK_MIN && (
            <span className="text-xs text-parchment/50">{t('Attraction decks usually have at least {n}.', { n: DECK_MIN })}</span>
          )}
          <button className={btn} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            disabled={!count}
            onClick={use}
            className="rounded-md btn-ember px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-40"
          >
            {loaded > 0 ? t('Replace with these {n}', { n: count }) : t('Use these {n}', { n: count })}
          </button>
        </div>
      </div>
    </div>
  )
}
