import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Globe2, Shuffle, Skull, Trash2, X } from 'lucide-react'
import type { ExtraCard, TablePlayer, TableState } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { CardImg } from './CardImg'
import { useTable } from './tableUtils'

/*
 * Decks à parte da mesa, no mesmo espírito do mini-grimório de Atrações:
 * - Planechase: um deck de planos da mesa toda. O plano atual fica à vista de todos; o dado planar
 *   (cada rolagem a mais no mesmo turno custa 1 de mana genérica a mais) pode trocar de plano.
 * - Archenemy: o deck de esquemas do arqui-inimigo. "Pôr um esquema em ação" revela o do topo; os
 *   contínuos ficam à vista até serem abandonados.
 * As cartas vêm do Scryfall, como as Atrações.
 */

export type ExtraMode = 'planes' | 'schemes'
type Planechase = NonNullable<TableState['planechase']>

type Print = { id: string; name: string; image: string; small: string; flag: boolean }

type ScryCard = { id: string; name: string; type_line: string; image_uris?: { normal: string; small: string } }

const QUERY: Record<ExtraMode, string> = {
  planes: '(t:plane or t:phenomenon) game:paper -is:playtest',
  schemes: 't:scheme -is:playtest',
}

async function loadCards(mode: ExtraMode): Promise<Print[]> {
  const out: Print[] = []
  let url: string | null =
    `https://api.scryfall.com/cards/search?q=${encodeURIComponent(QUERY[mode])}&unique=cards&order=name`
  for (let page = 0; url && page < 5; page++) {
    const r: Response = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!r.ok) break
    const d: { data?: ScryCard[]; has_more?: boolean; next_page?: string } = await r.json()
    for (const c of d.data ?? []) {
      if (!c.image_uris) continue
      const flag = mode === 'planes' ? c.type_line.includes('Phenomenon') : c.type_line.includes('Ongoing')
      out.push({ id: c.id, name: c.name, image: c.image_uris.normal, small: c.image_uris.small, flag })
    }
    url = d.has_more && d.next_page ? d.next_page : null
  }
  if (!out.length) throw new Error('scryfall')
  return out
}

/** Sorteio: planos (10 e até 2 fenômenos) ou esquemas (20), como pedem as regras desses formatos */
function randomPick(mode: ExtraMode, prints: Print[]): Set<string> {
  const mix = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5)
  if (mode === 'schemes') return new Set(mix(prints).slice(0, 20).map((p) => p.id))
  const planes = mix(prints.filter((p) => !p.flag)).slice(0, 10)
  const phenomena = mix(prints.filter((p) => p.flag)).slice(0, 2)
  return new Set([...planes, ...phenomena].map((p) => p.id))
}

/** Carta de plano: a imagem do Scryfall vem em pé (a carta deitada); aqui ela aparece deitada */
export function PlaneImage({ card, className = '' }: { card: ExtraCard | { name: string; image: string }; className?: string }) {
  return (
    <span className={`relative block aspect-[88/63] overflow-hidden rounded-[4%] ${className}`}>
      <CardImg
        sideways
        src={card.image}
        alt={card.name}
        className="absolute top-1/2 left-1/2 h-[139.7%] max-w-none -translate-x-1/2 -translate-y-1/2 rotate-90"
        style={{ width: '71.6%' }}
      />
    </span>
  )
}

export function ExtraDeckDialog({ mode, loaded, onClose }: { mode: ExtraMode; loaded: boolean; onClose: () => void }) {
  const t = useT()
  const { send } = useTable()
  const query = useQuery({ queryKey: ['scryfall-extra', mode], queryFn: () => loadCards(mode), staleTime: Infinity, retry: 1 })
  const prints = useMemo(() => query.data ?? [], [query.data])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [hover, setHover] = useState<Print | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const q = filter.trim().toLowerCase()
  const shown = q ? prints.filter((p) => p.name.toLowerCase().includes(q)) : prints
  const groups: [string, Print[]][] =
    mode === 'planes'
      ? [
          [t('Planes'), shown.filter((p) => !p.flag)],
          [t('Phenomena'), shown.filter((p) => p.flag)],
        ]
      : [
          [t('Schemes'), shown.filter((p) => !p.flag)],
          [t('Ongoing schemes'), shown.filter((p) => p.flag)],
        ]
  const toggle = (p: Print) =>
    setPicked((cur) => {
      const next = new Set(cur)
      if (next.has(p.id)) next.delete(p.id)
      else next.add(p.id)
      return next
    })
  const use = (cards: ExtraCard[]) => {
    send({ type: mode, cards })
    onClose()
  }
  const chosen = () =>
    prints
      .filter((p) => picked.has(p.id))
      .map((p) => (mode === 'planes' ? { name: p.name, image: p.image, phenomenon: p.flag } : { name: p.name, image: p.image, ongoing: p.flag }))
  const count = picked.size
  const min = mode === 'planes' ? 10 : 20
  const title = mode === 'planes' ? t('Planar deck (Planechase)') : t('Scheme deck (Archenemy)')
  const Icon = mode === 'planes' ? Globe2 : Skull
  const btn = 'rounded-md border border-line px-3 py-1.5 text-sm transition hover:border-parchment/40 hover:bg-parchment/10'
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-5xl flex-col rounded-xl border border-line bg-ink"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Icon className="h-5 w-5 text-gold" aria-hidden />
          <h2 className="font-display text-2xl">{title}</h2>
          <button onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            ✕
          </button>
        </div>
        <div className="space-y-2 px-4 pt-3 text-xs text-parchment/60">
          <p>
            {mode === 'planes'
              ? t(
                  'One planar deck for the whole table. The current plane stays in view for everyone; anyone can roll the planar die (each extra roll in the same turn costs 1 more generic mana) or planeswalk. Usually at least 10 planes and up to 2 phenomena.',
                )
              : t(
                  'Your scheme deck, as the archenemy. “Set a scheme in motion” reveals the top one to everyone; ongoing schemes stay in view until you abandon them, the others go to the bottom. Usually 20 schemes.',
                )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={`${btn} inline-flex items-center gap-1.5`}
              onClick={() => setPicked(randomPick(mode, prints))}
              disabled={!prints.length}
            >
              <Shuffle className="h-4 w-4" aria-hidden />
              {t('Random deck')}
            </button>
            {count > 0 && (
              <button className={btn} onClick={() => setPicked(new Set())}>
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
            {query.isLoading && <p className="text-sm text-parchment/50">{t('Loading cards from Scryfall…')}</p>}
            {query.isError && <p className="text-sm text-red-300">{t('Couldn’t load the cards from Scryfall. Try again later.')}</p>}
            {groups.map(([label, list]) =>
              list.length ? (
                <section key={label}>
                  <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-parchment/60 uppercase">{label}</h3>
                  <div className="flex flex-wrap gap-2">
                    {list.map((p) => {
                      const on = picked.has(p.id)
                      return (
                        <button
                          key={p.id}
                          onClick={() => toggle(p)}
                          onMouseEnter={() => setHover(p)}
                          onMouseLeave={() => setHover(null)}
                          aria-pressed={on}
                          title={p.name}
                          className={`flex flex-col items-center gap-1 rounded-md p-1 transition ${
                            mode === 'planes' ? 'w-[132px]' : 'w-[96px]'
                          } ${on ? 'bg-gold/15 ring-2 ring-gold' : 'hover:bg-parchment/5'}`}
                        >
                          {mode === 'planes' ? (
                            <PlaneImage card={{ name: p.name, image: p.small }} className="w-full" />
                          ) : (
                            <img src={p.small} alt={p.name} loading="lazy" className="w-full rounded-[5%]" />
                          )}
                          <span className="line-clamp-1 text-[0.65rem] text-parchment/70">{p.name}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>
              ) : null,
            )}
          </div>
          <div className="hidden w-72 shrink-0 p-4 lg:block" aria-hidden>
            {hover &&
              (mode === 'planes' ? (
                <PlaneImage card={hover} className="w-full shadow-2xl shadow-black" />
              ) : (
                <img src={hover.image} alt="" className="w-full rounded-[4.5%] shadow-2xl shadow-black" />
              ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">
          {loaded && (
            <button className={`${btn} mr-auto inline-flex items-center gap-1.5 hover:text-red-300`} onClick={() => use([])}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {mode === 'planes' ? t('Remove planar deck') : t('Remove scheme deck')}
            </button>
          )}
          {count > 0 && count < min && <span className="text-xs text-parchment/50">{t('Usually at least {n} cards.', { n: min })}</span>}
          <button className={btn} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            disabled={!count}
            onClick={() => use(chosen())}
            className="rounded-md btn-ember px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-40"
          >
            {loaded ? t('Replace with these {n}', { n: count }) : t('Use these {n}', { n: count })}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Na lateral da mesa: o plano atual (com o planeswalk e o dado planar) e os esquemas contínuos em
 * andamento de cada arqui-inimigo. Clicar numa carta amplia.
 */
export function ExtraDecksPanel({ players, me, planechase: pc }: { players: TablePlayer[]; me: TablePlayer | null; planechase: Planechase | null }) {
  const t = useT()
  const { send } = useTable()
  const [zoom, setZoom] = useState<{ card: ExtraCard; plane: boolean } | null>(null)
  const schemers = players.filter((p) => p.ongoing?.length)
  if (!pc && !schemers.length) return null
  const rolled = me && pc ? (pc.rolls[String(me.id)] ?? 0) : 0
  const pill = 'rounded-full border border-line px-2 py-0.5 text-[0.7rem] transition hover:border-gold hover:text-gold disabled:opacity-40'
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface px-3 py-2">
      {pc && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-[0.7rem] text-parchment/55">
            <Globe2 className="h-3.5 w-3.5 text-gold" aria-hidden />
            <span className="truncate">{pc.current.phenomenon ? t('Phenomenon') : t('Current plane')}</span>
            <span className="ml-auto shrink-0">{t('{n} in the planar deck', { n: pc.left })}</span>
          </div>
          <button className="block w-full" onClick={() => setZoom({ card: pc.current, plane: true })} title={pc.current.name}>
            <PlaneImage card={pc.current} className="w-full" />
          </button>
          {me && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button className={pill} onClick={() => send({ type: 'planar_roll' })}>
                {rolled ? t('Roll the planar die (costs {n})', { n: rolled }) : t('Roll the planar die')}
              </button>
              <button className={pill} onClick={() => send({ type: 'planeswalk' })}>
                {t('Planeswalk')}
              </button>
            </div>
          )}
        </div>
      )}
      {schemers.map((p) => (
        <div key={p.id}>
          <div className="mb-1 flex items-center gap-1.5 text-[0.7rem] text-parchment/55">
            <Skull className="h-3.5 w-3.5 text-gold" aria-hidden />
            <span className="truncate">{t('Ongoing schemes of {name}', { name: p.name })}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {p.ongoing!.map((c, i) => (
              <span key={i} className="relative w-16">
                <button onClick={() => setZoom({ card: c, plane: false })} title={c.name} className="block w-full">
                  <CardImg src={c.image} alt={c.name} className="w-full rounded-[5%]" />
                </button>
                {me?.id === p.id && (
                  <button
                    onClick={() => send({ type: 'abandon_scheme', index: i })}
                    title={t('Abandon this scheme')}
                    aria-label={t('Abandon this scheme')}
                    className="absolute -top-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full border border-line bg-ink text-parchment/70 hover:text-red-300"
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      ))}
      {zoom && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={() => setZoom(null)}>
          {zoom.plane ? (
            <PlaneImage card={zoom.card} className="w-[min(92vw,40rem)] shadow-2xl shadow-black" />
          ) : (
            <CardImg src={zoom.card.image} alt={zoom.card.name} className="w-[min(80vw,22rem)] rounded-[4.5%] shadow-2xl shadow-black" />
          )}
        </div>
      )}
    </div>
  )
}
