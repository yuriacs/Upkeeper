/* Coleção no app: buscar, filtrar e ajustar as cartas que você tem (as mesmas do site) */
import { keepPreviousData, useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { ExternalLink, ScanLine, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useDebounce } from '../../hooks/useDebounce'
import { api, ApiError } from '../../lib/api'
import { useI18n, useT } from '../../lib/i18n'
import type { CollectionEntry } from '../../lib/types'
import { useRefreshCollection } from '../collection'
import Sheet from '../components/Sheet'
import { Btn, FoilBadge, PageHeader, QtyStepper, Usd } from '../components/bits'

const COLORS = ['W', 'U', 'B', 'R', 'G'] as const
const CATEGORIES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land', 'battle'] as const

export default function CollectionPage() {
  const { t, locale } = useI18n()
  const [q, setQ] = useState('')
  const [colors, setColors] = useState<string | null>(null)
  const [category, setCategory] = useState('')
  const [foil, setFoil] = useState(false)
  const [sort, setSort] = useState('name')
  const [filters, setFilters] = useState(false)
  const [open, setOpen] = useState<CollectionEntry | null>(null)
  const search = useDebounce(q, 300)

  const params: Record<string, string> = { sort }
  if (search.trim()) params.q = search.trim()
  if (colors !== null) params.colors = colors || 'C'
  if (category) params.category = category
  if (foil) params.foil = '1'
  const list = useInfiniteQuery({
    queryKey: ['me', 'collection', 'app', params],
    queryFn: ({ pageParam }) => api.myCollection({ ...params, page: String(pageParam) }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  const cards = list.data?.pages.flatMap((p) => p.results) ?? []
  const totals = list.data?.pages[0]?.totals
  const filtered = !!(params.q || params.colors || params.category || params.foil)
  const activeFilters = [params.colors, params.category, params.foil, sort !== 'name' ? sort : ''].filter(Boolean).length

  // Rolou até o fim: busca a próxima página
  const sentinel = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list
  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !isFetchingNextPage) void fetchNextPage()
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  // Cores marcadas: cartas que cabem nelas (incolores entram junto). Nenhuma: todas. Só o "C": só incolores
  const toggleColor = (c: string) => {
    const cur = colors ?? ''
    const next = COLORS.filter((x) => (x === c ? !cur.includes(x) : cur.includes(x))).join('')
    setColors(next || null)
  }
  const num = (n: number) => n.toLocaleString(locale)

  return (
    <>
      <PageHeader title={t('Collection')} />
      <div className="mx-auto max-w-3xl space-y-3 px-3 py-3">
        {totals && totals.entries > 0 && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label={t('different cards')} value={num(totals.unique)} />
            <Stat label={t('copies')} value={num(totals.copies)} />
            <Stat label={t('value')} value={<Usd value={totals.value_usd} />} />
          </div>
        )}

        {totals?.entries === 0 && !filtered ? (
          <div className="space-y-4 rounded-2xl border border-line bg-ink/40 p-6 text-center">
            <p className="text-parchment/85">{t('Your collection is empty.')}</p>
            <p className="text-sm text-parchment/55">{t('Scan your cards with the camera, or import a list from ManaBox, Moxfield and others on the site.')}</p>
            <div className="flex flex-col items-center gap-2">
              <Link to="/app/scan" className="inline-flex items-center gap-2 rounded-full btn-ember px-5 py-2.5 text-sm font-semibold text-ink">
                <ScanLine className="h-4 w-4" aria-hidden />
                {t('Scan cards')}
              </Link>
              <a href="/my-pool/collection" className="inline-flex items-center gap-1 text-sm text-gold/80 underline-offset-4 hover:underline">
                {t('Import collection')}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <label className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-parchment/40" aria-hidden />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  type="search"
                  placeholder={t('Search by name or type')}
                  className="w-full rounded-full border border-line bg-ink py-2.5 pr-3 pl-9 text-sm text-parchment placeholder:text-parchment/35 focus:border-gold/70 focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => setFilters((v) => !v)}
                aria-expanded={filters}
                aria-label={t('Filters')}
                className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full border ${filters || activeFilters ? 'border-gold text-gold' : 'border-line text-parchment/70'}`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                {activeFilters > 0 && (
                  <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-gold px-1 text-[0.6rem] font-bold text-ink">{activeFilters}</span>
                )}
              </button>
            </div>

            {filters && (
              <div className="space-y-3 rounded-2xl border border-line bg-ink/50 p-3">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('Colors')}>
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleColor(c)}
                      aria-pressed={!!colors?.includes(c)}
                      className={`grid h-9 w-9 place-items-center rounded-full border transition ${colors?.includes(c) ? 'border-gold bg-gold/15' : 'border-line opacity-60'}`}
                    >
                      <i className={`ms ms-${c.toLowerCase()} ms-cost`} aria-hidden />
                      <span className="sr-only">{c}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setColors(colors === '' ? null : '')}
                    aria-pressed={colors === ''}
                    aria-label={t('Colorless only')}
                    className={`grid h-9 w-9 place-items-center rounded-full border transition ${colors === '' ? 'border-gold bg-gold/15' : 'border-line opacity-60'}`}
                  >
                    <i className="ms ms-c ms-cost" aria-hidden />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    aria-label={t('Card type')}
                    className="rounded-lg border border-line bg-ink px-2 py-2 text-sm text-parchment"
                  >
                    <option value="">{t('All types')}</option>
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t(c.charAt(0).toUpperCase() + c.slice(1))}
                      </option>
                    ))}
                  </select>
                  <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('Sort')} className="rounded-lg border border-line bg-ink px-2 py-2 text-sm text-parchment">
                    <option value="name">{t('Name')}</option>
                    <option value="-price">{t('Most valuable')}</option>
                    <option value="-quantity">{t('Most copies')}</option>
                    <option value="set">{t('Set')}</option>
                    <option value="-updated">{t('Recently added')}</option>
                  </select>
                </div>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-sm text-parchment/80">
                    <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} className="h-4 w-4 accent-[#ecb93f]" />
                    {t('Foil only')}
                  </label>
                  {activeFilters > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setColors(null)
                        setCategory('')
                        setFoil(false)
                        setSort('name')
                      }}
                      className="flex items-center gap-1 text-xs text-parchment/60"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                      {t('Clear filters')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {list.isError && !cards.length ? (
              <div className="space-y-3 py-10 text-center text-sm text-parchment/60">
                <p>{t('Could not load your collection. Check your connection.')}</p>
                <Btn variant="outline" onClick={() => void list.refetch()}>
                  {t('Try again')}
                </Btn>
              </div>
            ) : list.isPending ? (
              <p className="py-10 text-center text-sm text-parchment/50">{t('Loading…')}</p>
            ) : !cards.length ? (
              <p className="py-10 text-center text-sm text-parchment/55">{t('No card matches these filters.')}</p>
            ) : (
              <ul className={`grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 ${list.isPlaceholderData ? 'opacity-60' : ''}`}>
                {cards.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setOpen(c)} className="relative block w-full overflow-hidden rounded-[4.5%] text-left">
                      <img
                        src={c.image_small || c.image}
                        alt={c.name}
                        loading="lazy"
                        decoding="async"
                        className="aspect-[63/88] w-full bg-ink object-cover"
                      />
                      <span className="absolute top-1 right-1 rounded bg-ink/90 px-1.5 text-xs font-bold text-parchment ring-1 ring-gold/50 tabular-nums">×{c.quantity}</span>
                      {c.foil && <FoilBadge className="absolute top-1 left-1" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div ref={sentinel} className="h-px" />
            {isFetchingNextPage && <p className="py-4 text-center text-sm text-parchment/50">{t('Loading…')}</p>}
          </>
        )}
      </div>
      {open && <CardSheet entry={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-ink/40 px-2 py-2">
      <p className="font-display text-xl leading-tight text-parchment tabular-nums">{value}</p>
      <p className="text-[0.7rem] text-parchment/50">{label}</p>
    </div>
  )
}

/** Uma carta da coleção: imagem grande, edição, preço e quantas cópias você tem */
function CardSheet({ entry, onClose }: { entry: CollectionEntry; onClose: () => void }) {
  const t = useT()
  const refresh = useRefreshCollection()
  const [qty, setQty] = useState(entry.quantity)
  const save = useMutation({
    mutationFn: async (n: number) => {
      if (n > 0) await api.editCollectionCard(entry.id, n)
      else await api.removeCollectionCard(entry.id)
    },
    onSuccess: () => {
      refresh()
      onClose()
    },
  })
  return (
    <Sheet title={entry.name} onClose={onClose}>
      <div className="space-y-4 p-4">
        <img src={entry.image} alt={entry.name} className="mx-auto w-64 max-w-full rounded-[4.5%] shadow-2xl shadow-black" />
        <div className="space-y-1 text-center text-sm">
          <p className="flex items-center justify-center gap-2 text-parchment/70">
            <span className="uppercase">{entry.set}</span>
            <span>· {entry.number}</span>
            {entry.foil && <FoilBadge />}
            <Usd value={entry.price_usd} />
          </p>
          <p className="text-xs text-parchment/50">{entry.type_line}</p>
        </div>
        <div className="flex items-center justify-center gap-3">
          <span className="text-sm text-parchment/70">{t('Copies')}</span>
          <QtyStepper value={qty} onChange={setQty} removeAtZero={false} />
        </div>
        {save.error && (
          <p className="text-center text-sm text-red-300">
            {save.error instanceof ApiError ? save.error.message : t('Could not save. Check your connection and try again.')}
          </p>
        )}
        <div className="flex gap-2">
          <Btn
            variant={qty === 0 ? 'danger' : 'primary'}
            className="flex-1"
            disabled={save.isPending || qty === entry.quantity}
            onClick={() => save.mutate(qty)}
          >
            {qty === 0 ? t('Remove from collection') : t('Save')}
          </Btn>
        </div>
      </div>
    </Sheet>
  )
}
