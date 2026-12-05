/*
 * Adicionar cartas ao deck: busca no Scryfall (todas as cartas, as mais jogadas primeiro) ou só nas
 * cartas da sua coleção, que entram na edição que você tem.
 */
import { useInfiniteQuery } from '@tanstack/react-query'
import { Check, LoaderCircle, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ManaCost } from '../../components/Mana'
import { useDebounce } from '../../hooks/useDebounce'
import { api } from '../../lib/api'
import { buildQuery, canCommand, fetchLines, searchCards, type BuilderCard } from '../../lib/deckbuilder'
import { useT } from '../../lib/i18n'
import type { CollectionEntry } from '../../lib/types'
import { owns, useOwnedNames } from '../collection'
import Sheet from '../components/Sheet'
import { Usd } from '../components/bits'

type Source = 'all' | 'mine'
const SOURCE_KEY = 'upkeeper-app:add-source'

function readSource(): Source {
  try {
    return localStorage.getItem(SOURCE_KEY) === 'mine' ? 'mine' : 'all'
  } catch {
    return 'all'
  }
}

export default function AddCardSheet({
  commander,
  identity,
  hasCommander,
  inDeck,
  onAdd,
  onClose,
}: {
  /** Escolhendo o comandante: só cartas que podem comandar, e fecha ao escolher */
  commander: boolean
  identity: string[]
  hasCommander: boolean
  inDeck: Map<string, number>
  onAdd: (card: BuilderCard) => void
  onClose: () => void
}) {
  const t = useT()
  const owned = useOwnedNames()
  const [source, setSource] = useState<Source>(readSource)
  const [text, setText] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const [opening, setOpening] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const query = useDebounce(text.trim(), 350)
  const pick = (source: Source) => {
    setSource(source)
    try {
      localStorage.setItem(SOURCE_KEY, source)
    } catch {
      /* sem armazenamento */
    }
  }
  useEffect(() => {
    if (!added) return
    const id = setTimeout(() => setAdded(null), 1600)
    return () => clearTimeout(id)
  }, [added])

  const add = (card: BuilderCard) => {
    onAdd(card)
    if (commander) onClose()
    else setAdded(card.name)
  }

  // Todas as cartas: Scryfall, na ordem de popularidade em Commander (sem texto: as mais jogadas nas cores do deck)
  const scry = buildQuery(
    { text: query, field: 'name', type: '', cmc: '', inIdentity: true, commander, colors: [] },
    hasCommander ? identity : [],
  )
  const all = useInfiniteQuery({
    queryKey: ['app', 'card-search', scry],
    queryFn: ({ pageParam, signal }) => searchCards(scry, signal, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    enabled: source === 'all',
    staleTime: 5 * 60_000,
  })

  // Minha coleção: a busca da coleção, nas cores do comandante; comandante = criatura lendária
  const params: Record<string, string> = { sort: 'name' }
  if (query) params.q = query
  if (commander) params.category = 'creature'
  else if (hasCommander) params.colors = identity.join('') || 'C'
  const mine = useInfiniteQuery({
    queryKey: ['me', 'collection', 'app-add', params],
    queryFn: ({ pageParam }) => api.myCollection({ ...params, page: String(pageParam) }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    enabled: source === 'mine',
  })
  // Uma cópia por carta (a mesma carta em duas edições ou foil aparece uma vez só)
  const seen = new Set<string>()
  const mineList = (mine.data?.pages.flatMap((p) => p.results) ?? []).filter((c) => {
    if (commander && !/Legendary/.test(c.type_line)) return false
    if (seen.has(c.name)) return false
    seen.add(c.name)
    return true
  })

  // A carta da coleção no formato do deck (texto, custo, identidade): vem do Scryfall na mesma edição
  const addOwned = async (entry: CollectionEntry) => {
    setOpening(entry.id)
    setFailed(false)
    try {
      const { found } = await fetchLines([{ qty: 1, name: entry.name, set: entry.set, number: entry.number, category: '' }])
      const card = found[0]?.card
      if (!card) throw new Error('not found')
      if (commander && !canCommand(card)) throw new Error('not a commander')
      add(card)
    } catch {
      setFailed(true)
    } finally {
      setOpening(null)
    }
  }

  const list = source === 'all' ? all : mine
  const tab = (s: Source) =>
    `flex-1 rounded-full py-1.5 text-sm font-semibold transition ${source === s ? 'bg-gold text-ink' : 'text-parchment/65'}`

  return (
    <Sheet title={commander ? t('Choose a commander') : t('Add cards')} onClose={onClose} tall>
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface p-3">
        <div className="flex rounded-full border border-line bg-black/40 p-1">
          <button type="button" className={tab('all')} onClick={() => pick('all')}>
            {t('All cards')}
          </button>
          <button type="button" className={tab('mine')} onClick={() => pick('mine')}>
            {t('My collection')}
          </button>
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-parchment/40" aria-hidden />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            type="search"
            autoComplete="off"
            placeholder={commander ? t('Commander name') : t('Card name')}
            className="w-full rounded-full border border-line bg-ink py-2.5 pr-3 pl-9 text-sm text-parchment placeholder:text-parchment/35 focus:border-gold/70 focus:outline-none"
          />
        </label>
        {!commander && hasCommander && <p className="text-xs text-parchment/45">{t('Only cards in your commander’s colors.')}</p>}
        {failed && <p className="text-xs text-red-300">{t('Could not open this card. Try again.')}</p>}
      </div>

      {list.isPending ? (
        <p className="p-6 text-center text-sm text-parchment/50">{t('Loading…')}</p>
      ) : list.isError ? (
        <p className="p-6 text-center text-sm text-red-300">{t('Could not search. Check your connection.')}</p>
      ) : source === 'all' ? (
        <ul className="divide-y divide-line">
          {(all.data?.pages.flatMap((p) => p.cards) ?? []).map((c) => (
            <Row
              key={c.id}
              image={c.small}
              name={c.name}
              typeLine={c.typeLine}
              manaCost={c.manaCost}
              price={c.priceUsd}
              owned={owns(owned, c.name)}
              count={inDeck.get(c.name) ?? 0}
              justAdded={added === c.name}
              onClick={() => add(c)}
            />
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-line">
          {mineList.map((c) => (
            <Row
              key={c.id}
              image={c.image_small || c.image}
              name={c.name}
              typeLine={c.type_line}
              price={c.price_usd}
              owned
              count={inDeck.get(c.name) ?? 0}
              justAdded={added === c.name}
              busy={opening === c.id}
              onClick={() => void addOwned(c)}
            />
          ))}
        </ul>
      )}
      {!list.isPending && !list.isError && !(source === 'all' ? all.data?.pages[0]?.cards.length : mineList.length) && (
        <p className="p-6 text-center text-sm text-parchment/50">
          {source === 'mine' && !query ? t('No card of your collection fits here.') : t('Nothing found.')}
        </p>
      )}
      {list.hasNextPage && (
        <div className="flex justify-center p-4">
          <button
            type="button"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            className="rounded-full border border-line px-4 py-2 text-sm text-parchment/75 disabled:opacity-50"
          >
            {list.isFetchingNextPage ? t('Loading…') : t('Load more')}
          </button>
        </div>
      )}
    </Sheet>
  )
}

function Row({
  image,
  name,
  typeLine,
  manaCost,
  price,
  owned,
  count,
  justAdded,
  busy,
  onClick,
}: {
  image: string
  name: string
  typeLine: string
  manaCost?: string
  price: number | string | null
  owned: boolean
  count: number
  justAdded: boolean
  busy?: boolean
  onClick: () => void
}) {
  const t = useT()
  return (
    <li>
      <button type="button" onClick={onClick} disabled={busy} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-parchment/5">
        <img src={image} alt="" loading="lazy" className="h-[3.5rem] w-10 shrink-0 rounded-[6%] bg-ink object-cover" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{name}</span>
            {manaCost && <ManaCost cost={manaCost} className="shrink-0" />}
          </span>
          <span className="block truncate text-xs text-parchment/50">{typeLine}</span>
          <span className="flex items-center gap-2 text-xs">
            <Usd value={price} />
            {owned && (
              <span className="flex items-center gap-0.5 text-emerald-300/90">
                <Check className="h-3 w-3" aria-hidden />
                {t('in your collection')}
              </span>
            )}
          </span>
        </span>
        {busy ? (
          <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-gold" aria-hidden />
        ) : justAdded ? (
          <span className="shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">{t('Added')}</span>
        ) : count > 0 ? (
          <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold tabular-nums">×{count}</span>
        ) : null}
      </button>
    </li>
  )
}
