import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ExternalLink, Lightbulb, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fetchLines, hasRole, roleOf, type BuilderCard, type BuilderDeck, type Role } from '../../lib/deckbuilder'
import { bySynergy, fetchSuggestions, resolveCards, type EdhrecCard } from '../../lib/edhrec'
import { useFavorites } from '../../lib/favorites'
import { useI18n } from '../../lib/i18n'
import FavoriteButton from './FavoriteButton'
import { money } from '../../lib/money'
import { roleLabel, roleOptions, type T } from './labels'
import { cardRoles } from '../../lib/cardRoles'

const PAGE = 24

/** Nome das listas do EDHREC no site (as que não estão aqui aparecem como vêm) */
const listLabel = (t: T, tag: string, header: string) =>
  ({
    topcards: t('Most played'),
    highliftcards: t('Strong fit'),
    creatures: t('Creatures'),
    instants: t('Instants'),
    sorceries: t('Sorceries'),
    utilityartifacts: t('Artifacts'),
    manaartifacts: t('Mana rocks'),
    enchantments: t('Enchantments'),
    planeswalkers: t('Planeswalkers'),
    battles: t('Battles'),
    utilitylands: t('Utility lands'),
    lands: t('Lands'),
  })[tag] ?? header

const front = (name: string) => name.split(' // ')[0].toLowerCase()

/** Cartas já buscadas nesta visita: voltar para a aba não busca tudo de novo */
const fetched = new Map<string, BuilderCard>()

/** O que a aba mostra: a lista do EDHREC e a função ("" = todas) */
export type SuggestView = { tab: string; role: Role | '' }

/**
 * Sugestões de cartas para o comandante escolhido, pelos dados do EDHREC: as de maior sinergia,
 * as mais jogadas e as listas por tipo. Some o que já está no deck; cada carta mostra a sinergia,
 * em quantos decks aparece, o preço da edição mais barata e a função (ramp, compra...), que também
 * filtra a lista.
 */
export function Suggestions({
  deck,
  view,
  onView,
  onAdd,
  onMaybe,
  onHover,
}: {
  deck: BuilderDeck
  view: SuggestView
  onView: (v: SuggestView) => void
  onAdd: (c: BuilderCard) => void
  onMaybe: (c: BuilderCard) => void
  onHover: (c: BuilderCard | null) => void
}) {
  const { t, locale } = useI18n()
  const favorites = useFavorites()
  const commanders = deck.commanders.map((c) => c.name)
  const page = useQuery({
    queryKey: ['edhrec', commanders],
    queryFn: () => fetchSuggestions(commanders),
    enabled: commanders.length > 0,
    staleTime: 3_600_000,
    retry: 1,
  })
  const { tab, role } = view
  // "Carregar mais" vale só para a lista e a função em que foi clicado
  const viewKey = `${tab}|${role}`
  const [more, setMore] = useState({ key: viewKey, n: PAGE })
  const shown = more.key === viewKey ? more.n : PAGE

  // O que já está no deck (ou é comandante) não aparece
  const taken = useMemo(
    () => new Set([...deck.cards.map((e) => front(e.card.name)), ...deck.commanders.map((c) => front(c.name))]),
    [deck.cards, deck.commanders],
  )
  const inMaybe = useMemo(() => new Set(deck.maybe.map((e) => front(e.card.name))), [deck.maybe])
  const lists = page.data?.lists ?? []
  const pool: EdhrecCard[] =
    tab === 'synergy' ? bySynergy(lists) : (lists.find((l) => l.tag === tab)?.cards ?? [])
  // Função de todas as cartas sugeridas, não só das que já apareceram: buscada na primeira vez que
  // alguém filtra (o EDHREC não diz a função; o nome vira oracle id no Scryfall, 75 por consulta)
  const slug = page.data?.slug
  const index = useQuery({
    queryKey: ['edhrec-roles', slug],
    queryFn: async ({ signal }) => {
      const names = [...new Set(bySynergy(lists).map((c) => front(c.name)))]
      const { found } = await fetchLines(names.map((name) => ({ qty: 1, name, set: '', number: '', category: '' })), signal)
      const tags = await cardRoles(found.map(({ card }) => ({ oracle_id: card.oracleId, name: card.name })))
      return { cards: new Map(found.map(({ line, card }) => [line.name, card])), tags }
    },
    enabled: !!role && !!slug,
    staleTime: Infinity,
    retry: 1,
  })
  const fits = (name: string) => {
    if (!role) return true
    const c = index.data?.cards.get(front(name))
    return !!c && hasRole(c, role, index.data!.tags)
  }
  const inList = pool.filter((c) => !taken.has(front(c.name)))
  const free = inList.filter((c) => fits(c.name))
  const visible = free.slice(0, shown)
  const names = visible.map((c) => c.name)

  // Cartas já buscadas no Scryfall (null = não achou): só as que faltam são buscadas
  const [known, setKnown] = useState(() => new Map<string, BuilderCard | null>(fetched))
  const missing = names.filter((n) => !known.has(n))
  const cards = useQuery({
    queryKey: ['edhrec-cards', missing],
    queryFn: async ({ signal }) => {
      const found = await resolveCards(missing, signal)
      if (signal.aborted) return 0 // a lista mudou no meio: busca de novo depois
      for (const [n, c] of found) fetched.set(n, c)
      setKnown((prev) => {
        const next = new Map(prev)
        for (const n of missing) next.set(n, found.get(n) ?? null)
        return next
      })
      return found.size
    },
    enabled: missing.length > 0,
    staleTime: Infinity,
    // Saiu da aba: esquece o pedido, para o que não foi achado ser buscado de novo na volta
    gcTime: 0,
  })
  const resolved = new Map([...known].filter((e): e is [string, BuilderCard] => !!e[1]))
  const oracleCards = names
    .map((n) => resolved.get(n))
    .filter((c): c is BuilderCard => !!c?.oracleId)
    .map((c) => ({ oracle_id: c.oracleId, name: c.name }))
  const roles = useQuery({
    queryKey: ['card-roles', oracleCards.map((c) => c.oracle_id).join(',')],
    queryFn: () => cardRoles(oracleCards),
    enabled: oracleCards.length > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  })

  if (!commanders.length)
    return <p className="py-10 text-center text-sm text-parchment/50">{t('Choose a commander to see suggestions.')}</p>
  if (page.isPending) return <p className="py-10 text-center text-sm text-parchment/50">{t('Loading…')}</p>
  if (!page.data)
    return (
      <p className="py-10 text-center text-sm text-parchment/50">
        {page.isError ? t('Suggestions are unavailable right now. Try again later.') : t('No suggestions for this commander yet.')}
      </p>
    )

  const tabs: [string, string][] = [
    ['synergy', t('High synergy')],
    ...lists.map((l) => [l.tag, listLabel(t, l.tag, l.header)] as [string, string]),
  ]
  const pct = (n: number) => `${Math.round(n * 100)}%`

  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            onClick={() => onView({ tab: key, role })}
            aria-pressed={tab === key}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              tab === key ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/60 hover:text-parchment'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={role}
          onChange={(e) => onView({ tab, role: e.target.value as Role | '' })}
          aria-label={t('Function')}
          className={`rounded-lg border bg-ink px-2 py-1 text-sm ${role ? 'border-gold text-gold' : 'border-line'}`}
        >
          <option value="">{t('All functions')}</option>
          {roleOptions(t).map(([r, label]) => (
            <option key={r} value={r}>
              {label}
            </option>
          ))}
        </select>
        {role && index.data && <span className="text-xs text-parchment/40">{t('{n} cards', { n: free.length })}</span>}
      </div>
      <p className="text-xs text-parchment/45">
        {t('Synergy: how much more the card shows up with this commander than in other decks of the same colors. Cards already in your deck are hidden.')}
      </p>

      {role && index.isPending && <p className="text-sm text-parchment/50">{t('Loading…')}</p>}
      {role && index.isError && <p className="text-sm text-red-300">{t('Could not reach Scryfall. Try again in a moment.')}</p>}
      {inList.length === 0 ? (
        <p className="text-sm text-parchment/50">{t('You already have every card in this list.')}</p>
      ) : (
        free.length === 0 &&
        index.data && <p className="text-sm text-parchment/50">{t('No card in this list has this function. Try another list.')}</p>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
        {visible.map((s) => {
          const c = resolved.get(s.name)
          // Filtrando, o selo mostra a função escolhida (a carta pode ter outras)
          const badge = role || (c ? roleOf({ card: c, qty: 1 }, roles.data ?? {}) : null)
          return (
            <li
              key={s.name}
              className="group relative"
              onMouseEnter={() => c && onHover(c)}
              onMouseLeave={() => onHover(null)}
            >
              <button
                onClick={() => c && onAdd(c)}
                disabled={!c}
                title={c ? t('Add {name}', { name: c.name }) : s.name}
                className="block w-full overflow-hidden rounded-[4.5%] transition enabled:hover:ring-2 enabled:hover:ring-gold"
              >
                {c ? (
                  <img src={c.small} alt={c.name} loading="lazy" className="aspect-[488/680] w-full bg-surface" />
                ) : (
                  <span className="grid aspect-[488/680] w-full place-items-center bg-surface p-2 text-center text-xs text-parchment/60">
                    {cards.isFetching ? t('Loading…') : s.name}
                  </span>
                )}
              </button>
              {/* Sinergia e em quantos decks aparece */}
              <span
                title={t('In {n} of {total} decks with this commander', { n: s.decks, total: s.of })}
                className="pointer-events-none absolute top-1 left-1 flex flex-col items-start gap-0.5"
              >
                <span
                  className={`rounded-full px-1.5 text-[0.7rem] font-bold tabular-nums ring-1 ring-line ${
                    s.synergy > 0 ? 'bg-emerald-950/90 text-emerald-300' : 'bg-ink/90 text-parchment/60'
                  }`}
                >
                  {s.synergy > 0 ? '+' : ''}
                  {pct(s.synergy)}
                </span>
                {s.of > 0 && (
                  <span className="rounded-full bg-ink/90 px-1.5 text-[0.65rem] text-parchment/70 tabular-nums ring-1 ring-line">
                    {t('{p} of decks', { p: pct(s.decks / s.of) })}
                  </span>
                )}
              </span>
              {badge && badge !== 'other' && badge !== 'land' && (
                <span className="pointer-events-none absolute bottom-1 left-1 rounded-full bg-ink/90 px-1.5 text-[0.65rem] text-sky-200 ring-1 ring-line">
                  {roleLabel(t, badge)}
                </span>
              )}
              {c && (
                <span className="pointer-events-none absolute right-1 bottom-1 rounded-full bg-ink/90 px-1.5 text-[0.7rem] font-semibold text-emerald-300 tabular-nums ring-1 ring-line">
                  {c.priceUsd != null ? money(c.priceUsd, 'USD', locale) : '—'}
                </span>
              )}
              {c && (
                <div className="absolute top-1 right-1 flex flex-col gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    onClick={() => onAdd(c)}
                    title={t('Add {name}', { name: c.name })}
                    aria-label={t('Add {name}', { name: c.name })}
                    className="grid h-7 w-7 place-items-center rounded-full bg-ink/85 text-gold ring-1 ring-line"
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    onClick={() => onMaybe(c)}
                    disabled={inMaybe.has(front(c.name))}
                    title={t('Add {name} to the maybeboard', { name: c.name })}
                    aria-label={t('Add {name} to the maybeboard', { name: c.name })}
                    className="grid h-7 w-7 place-items-center rounded-full bg-ink/85 text-sky-300 ring-1 ring-line disabled:opacity-40"
                  >
                    <Lightbulb className="h-4 w-4" aria-hidden />
                  </button>
                  <FavoriteButton card={c} on={favorites.has(c.oracleId)} onToggle={() => favorites.toggle(c.oracleId)} className="!opacity-100" />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {free.length > shown && (
        <button
          onClick={() => setMore({ key: viewKey, n: shown + PAGE })}
          className="w-full rounded-lg border border-line py-2 text-sm text-parchment/70 hover:border-parchment/40"
        >
          {t('Load more')}
        </button>
      )}
      <a
        href={`https://edhrec.com/commanders/${page.data.slug}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-xs text-parchment/45 underline-offset-4 hover:text-gold hover:underline"
      >
        {t('Data from EDHREC ({n} decks)', { n: page.data.total.toLocaleString(locale) })}
        <ExternalLink className="h-3 w-3" aria-hidden />
      </a>
    </section>
  )
}
