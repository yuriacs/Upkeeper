/*
 * Pré-release (/tournaments/:id/kit): o jogador abre os 6 pacotes e a promo do kit (a mesma animação
 * da página de abrir boosters; as cartas já vêm sorteadas do servidor) e monta o deck de 40 cartas
 * com elas e terrenos básicos. O deck entra sozinho na mesa das partidas do torneio.
 */
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronLeft, Minus, Plus, Sparkles, Wand2 } from 'lucide-react'
import LoadError from '../components/LoadError'
import { useTitle } from '../hooks/useTitle'
import { api, ApiError } from '../lib/api'
import { smallImage } from '../lib/cardImage'
import { useI18n, useT } from '../lib/i18n'
import { money } from '../lib/money'
import type { PackCard, PackSet } from '../lib/packs'
import { tournamentError } from '../lib/tournaments'
import type { SealedCard, SealedDeck, SealedKit } from '../lib/types'
import { Opener, SoundToggle, type Session } from './PackOpeningPage'

const DECK_MIN = 40
const COLORS = ['W', 'U', 'B', 'R', 'G'] as const
const BASIC_NAMES: Record<string, string> = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' }
const DOT: Record<string, string> = {
  W: 'bg-amber-100',
  U: 'bg-sky-500',
  B: 'bg-zinc-500',
  R: 'bg-red-500',
  G: 'bg-emerald-600',
  M: 'bg-gold',
  C: 'bg-parchment/40',
  L: 'bg-amber-800',
}
const primary =
  'inline-flex items-center gap-2 rounded-md btn-ember px-4 py-2 text-sm font-semibold text-ink hover:brightness-110 disabled:opacity-40'

export default function SealedKitPage() {
  const { id = '' } = useParams()
  const t = useT()
  const navigate = useNavigate()
  const client = useQueryClient()
  const kit = useQuery({ queryKey: ['sealed-kit', id], queryFn: () => api.sealedKit(id), staleTime: Infinity })
  useTitle(kit.data?.set ? `${t('Pre-release')} · ${kit.data.set.name}` : t('Pre-release'))
  const opened = useMutation({
    mutationFn: () => api.saveSealed(id, { opened: true }),
    onSuccess: (data) => client.setQueryData(['sealed-kit', id], data),
  })
  // Abriu os pacotes nesta visita: vai para a montagem mesmo antes do servidor confirmar
  const [skipped, setSkipped] = useState(false)

  if (kit.isPending) return <p className="text-center text-parchment/60">{t('Loading your kit…')}</p>
  if (kit.isError || !kit.data)
    return kit.error instanceof ApiError && kit.error.status === 404 ? (
      <div className="mx-auto max-w-md space-y-3 text-center">
        <p className="text-parchment/70">{t('You are not signed up for this tournament.')}</p>
        <Link to={`/tournaments/${id}`} className="text-gold hover:underline">
          {t('See the tournament')}
        </Link>
      </div>
    ) : (
      <LoadError error={kit.error} onRetry={() => kit.refetch()} retrying={kit.isFetching} />
    )

  const data = kit.data
  if (!data.opened && !skipped) {
    const finish = () => {
      setSkipped(true)
      opened.mutate()
      window.scrollTo(0, 0)
    }
    return (
      <Opener
        session={sessionOf(data, t('Promo'))}
        sound={<SoundToggle />}
        onDone={finish}
        onExit={() => navigate(`/tournaments/${id}`)}
        exitLabel={t('Back to the tournament')}
        stopLabel={t('Skip to deck building')}
        doneLabel={t('Build your deck')}
      />
    )
  }
  return <Builder id={id} kit={data} />
}

/** Os 6 pacotes e a promo (num "pacote" só dela) no formato da animação de abertura */
function sessionOf(kit: SealedKit, promoLabel: string): Session {
  const toPack = (c: SealedCard, i: number): PackCard => ({
    uid: `k${i}`,
    id: c.id,
    name: c.name,
    rarity: c.rarity,
    image: c.image,
    back: c.back,
    foil: c.foil,
    special: c.special,
    usd: c.usd,
    land: c.land,
  })
  const cards = kit.cards.map(toPack)
  const packs: PackCard[][] = []
  let at = 0
  for (const n of kit.packs) {
    packs.push(cards.slice(at, at + n))
    at += n
  }
  if (at < cards.length) packs.push(cards.slice(at))
  const set: PackSet = {
    code: kit.set?.set ?? '',
    name: kit.set?.name ?? '',
    icon: kit.set?.icon ?? '',
    released: kit.set?.released ?? '',
    type: 'expansion',
    cards: 0,
  }
  return {
    set,
    kind: kit.set?.pack ?? 'play',
    packs,
    labels: packs.map((_, i) => (i >= kit.packs.length ? promoLabel : null)),
  }
}

// ---- montagem do deck --------------------------------------------------------------------------

type Indexed = SealedCard & { idx: number }

function groupOf(c: SealedCard): string {
  if (c.type.includes('Land')) return 'L'
  if (c.colors.length > 1) return 'M'
  if (c.colors.length === 1) return c.colors[0]
  return 'C'
}

/** Coluna da curva: 1 ou menos, 2, 3, 4, 5, 6+; terrenos à parte */
function curveOf(c: SealedCard) {
  if (c.type.includes('Land')) return 'L'
  return String(Math.min(6, Math.max(1, Math.floor(c.cmc))))
}

/** Símbolos de mana colorida no custo (para sugerir os básicos) */
function pips(cards: SealedCard[]) {
  const out: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 }
  for (const c of cards) for (const m of c.mana.matchAll(/\{([^}]+)\}/g)) for (const ch of m[1]) if (ch in out) out[ch] += 1
  return out
}

function Builder({ id, kit }: { id: string; kit: SealedKit }) {
  const t = useT()
  const { locale } = useI18n()
  const client = useQueryClient()
  const cards: Indexed[] = useMemo(() => kit.cards.map((c, idx) => ({ ...c, idx })), [kit.cards])
  const [main, setMain] = useState<Set<number>>(() => new Set(kit.deck?.main ?? []))
  const [basics, setBasics] = useState<Record<string, number>>(kit.deck?.basics ?? {})
  const [filter, setFilter] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [hover, setHover] = useState<Indexed | null>(null)
  const save = useMutation({
    mutationFn: (deck: SealedDeck) => api.saveSealed(id, { deck }),
    onSuccess: (data) => {
      client.setQueryData(['sealed-kit', id], data)
      client.invalidateQueries({ queryKey: ['tournament', id] })
      setDirty(false)
    },
  })

  const deck = cards.filter((c) => main.has(c.idx))
  const pool = cards.filter((c) => !main.has(c.idx))
  const lands = Object.values(basics).reduce((a, b) => a + b, 0)
  const total = deck.length + lands
  const creatures = deck.filter((c) => c.type.includes('Creature')).length
  const deckColors = COLORS.filter((c) => deck.some((d) => d.colors.includes(c)))
  const shownPool = (filter ? pool.filter((c) => groupOf(c) === filter) : pool).sort(
    (a, b) => 'WUBRGMCL'.indexOf(groupOf(a)) - 'WUBRGMCL'.indexOf(groupOf(b)) || a.cmc - b.cmc || a.name.localeCompare(b.name),
  )
  const columns = ['1', '2', '3', '4', '5', '6', 'L'].map((k) => ({
    key: k,
    cards: deck.filter((c) => curveOf(c) === k).sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name)),
  }))
  const tallest = Math.max(1, ...columns.map((c) => c.cards.length))

  const toggle = (idx: number) => {
    setMain((m) => {
      const next = new Set(m)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
    setDirty(true)
  }
  const step = (color: string, d: number) => {
    setBasics((b) => ({ ...b, [color]: Math.max(0, Math.min(40, (b[color] ?? 0) + d)) }))
    setDirty(true)
  }
  // Completa até 40 com básicos na proporção dos símbolos de mana do deck
  const suggest = () => {
    const need = Math.max(0, DECK_MIN - deck.length)
    const p = pips(deck)
    const sum = Object.values(p).reduce((a, b) => a + b, 0)
    const next: Record<string, number> = {}
    if (sum === 0) {
      if (need) next.W = need
    } else {
      let given = 0
      const shares = COLORS.map((c) => ({ c, exact: (p[c] / sum) * need }))
      for (const s of shares) {
        next[s.c] = Math.floor(s.exact)
        given += next[s.c]
      }
      shares.sort((a, b) => (b.exact % 1) - (a.exact % 1))
      for (let i = 0; given < need; i++, given++) next[shares[i % shares.length].c] += 1
    }
    setBasics(Object.fromEntries(Object.entries(next).filter(([, n]) => n > 0)))
    setDirty(true)
  }
  const error = save.error instanceof ApiError ? tournamentError(t, save.error.message) : save.error ? t('Something went wrong. Try again.') : ''
  const value = deck.reduce((s, c) => s + (c.usd ?? 0), 0)
  const promo = cards.find((c) => c.promo)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to={`/tournaments/${id}`} className="inline-flex items-center gap-1 text-sm text-parchment/60 hover:text-gold">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          {t('Back to the tournament')}
        </Link>
        <div className="flex items-center gap-2">
          {kit.set && <img src={kit.set.icon} alt="" className="h-6 w-6 invert opacity-80" />}
          <h1 className="font-epic font-semibold text-2xl sm:text-3xl">{t('Build your pre-release deck')}</h1>
        </div>
        <span className="text-xs text-parchment/50">{kit.set?.name}</span>
      </div>

      {/* Barra do deck: contagem, básicos, salvar */}
      <div className="sticky top-16 z-20 space-y-3 rounded-xl border border-gold/30 bg-ink/95 p-4 shadow-xl shadow-black/40 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className={`font-display text-3xl tabular-nums ${total >= DECK_MIN ? 'text-emerald-300' : 'text-parchment'}`}>
            {total}
            <span className="text-lg text-parchment/45">/{DECK_MIN}</span>
          </span>
          <span className="text-sm text-parchment/65">
            {t('{spells} cards from the kit + {lands} basic lands', { spells: deck.length, lands })} · {t('{n} creatures', { n: creatures })}
          </span>
          {deckColors.length > 0 && (
            <span className="flex items-center gap-1" title={t('Colors of the deck')}>
              {deckColors.map((c) => (
                <span key={c} className={`h-3.5 w-3.5 rounded-full ${DOT[c]}`} />
              ))}
            </span>
          )}
          {value > 0 && <span className="text-xs text-emerald-300/80">{money(value, 'USD', locale)}</span>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {kit.editable && (
              <button
                onClick={() => save.mutate({ main: [...main], basics })}
                disabled={save.isPending || total < DECK_MIN || (!dirty && !!kit.deck)}
                className={primary}
              >
                <Check className="h-4 w-4" aria-hidden />
                {save.isPending ? t('Saving…') : !dirty && kit.deck ? t('Deck saved') : t('Save the deck')}
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {COLORS.map((color) => (
            <div key={color} className="flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 text-sm">
              {kit.basics[color] ? (
                <img src={smallImage(kit.basics[color])} alt="" className="h-8 w-6 rounded-[3px] object-cover object-top" />
              ) : (
                <span className={`h-3 w-3 rounded-full ${DOT[color]}`} aria-hidden />
              )}
              <span className="hidden w-16 text-xs sm:inline">{BASIC_NAMES[color]}</span>
              <button onClick={() => step(color, -1)} className="text-parchment/60 hover:text-gold" aria-label={t('Remove one {land}', { land: BASIC_NAMES[color] })}>
                <Minus className="h-4 w-4" aria-hidden />
              </button>
              <span className="w-5 text-center tabular-nums">{basics[color] ?? 0}</span>
              <button onClick={() => step(color, 1)} className="text-parchment/60 hover:text-gold" aria-label={t('Add one {land}', { land: BASIC_NAMES[color] })}>
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ))}
          <button
            onClick={suggest}
            disabled={deck.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs text-parchment/75 transition hover:border-gold/60 hover:text-gold disabled:opacity-40"
            title={t('Fill up to 40 with basic lands, split by the mana symbols of your cards')}
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden />
            {t('Suggest lands')}
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {save.isSuccess && !dirty && (
          <p className="text-sm text-emerald-300">{t('Deck saved. It loads by itself when you sit at your match table.')}</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="space-y-6">
          {/* Deck em colunas pela curva de mana */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
              {t('Deck ({n}) — click a card to take it out', { n: deck.length })}
            </h2>
            {deck.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/50">
                {t('Click the cards of your pool below to put them in the deck. A usual sealed deck has about 23 cards and 17 lands.')}
              </p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <div className="grid min-w-[640px] grid-cols-7 gap-2">
                  {columns.map((col) => (
                    <div key={col.key} className="space-y-1">
                      <div className="text-center text-xs text-parchment/50">
                        {col.key === 'L' ? t('Lands') : col.key === '6' ? '6+' : col.key === '1' ? '0–1' : col.key}
                        <span className="ml-1 text-parchment/35">({col.cards.length})</span>
                      </div>
                      <div className="relative" style={{ height: `calc(${tallest - 1} * 2.1rem + var(--card-h))`, ['--card-h' as string]: '8.2rem' }}>
                        {col.cards.map((c, i) => (
                          <button
                            key={c.idx}
                            onClick={() => toggle(c.idx)}
                            onMouseEnter={() => setHover(c)}
                            onMouseLeave={() => setHover(null)}
                            className="absolute inset-x-0 block overflow-hidden rounded-[5px] shadow-md shadow-black/50 transition hover:z-10 hover:-translate-y-1"
                            style={{ top: `${i * 2.1}rem` }}
                            title={c.name}
                          >
                            <img src={smallImage(c.image)} alt={c.name} className="block aspect-[488/680] w-full" loading="lazy" />
                            {c.foil && <span className="pk-holo" aria-hidden />}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* O resto do kit */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-2 text-xs font-semibold tracking-wide text-parchment/60 uppercase">
                {t('Your pool ({n}) — click to add', { n: pool.length })}
              </h2>
              {[null, 'W', 'U', 'B', 'R', 'G', 'M', 'C', 'L'].map((g) => {
                const n = g ? pool.filter((c) => groupOf(c) === g).length : pool.length
                if (g && n === 0) return null
                return (
                  <button
                    key={g ?? 'all'}
                    onClick={() => setFilter(g)}
                    aria-pressed={filter === g}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition ${
                      filter === g ? 'border-gold bg-gold/10 text-gold' : 'border-line text-parchment/65 hover:border-parchment/40'
                    }`}
                  >
                    {g && <span className={`h-2.5 w-2.5 rounded-full ${DOT[g]}`} aria-hidden />}
                    {g === null ? t('All') : g === 'M' ? t('Multicolor') : g === 'C' ? t('Colorless') : g === 'L' ? t('Lands') : ''}
                    <span className="tabular-nums text-parchment/45">{n}</span>
                  </button>
                )
              })}
            </div>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
              {shownPool.map((c) => (
                <li key={c.idx}>
                  <button
                    onClick={() => toggle(c.idx)}
                    onMouseEnter={() => setHover(c)}
                    onMouseLeave={() => setHover(null)}
                    className={`relative block w-full overflow-hidden rounded-md transition hover:-translate-y-1 hover:shadow-lg hover:shadow-gold/10 ${
                      c.promo ? 'ring-2 ring-gold/70' : c.rarity === 'mythic' ? 'ring-1 ring-orange-400/60' : c.rarity === 'rare' ? 'ring-1 ring-gold/50' : ''
                    }`}
                    title={c.name}
                  >
                    <img src={smallImage(c.image)} alt={c.name} className="block aspect-[488/680] w-full" loading="lazy" />
                    {c.foil && <span className="pk-holo" aria-hidden />}
                    {c.promo && (
                      <span className="absolute top-1 left-1 inline-flex items-center gap-0.5 rounded-full bg-ink/85 px-1.5 py-0.5 text-[10px] font-semibold text-gold">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden />
                        {t('Promo')}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {shownPool.length === 0 && <p className="text-sm text-parchment/40">—</p>}
          </section>
        </div>

        {/* Carta ampliada ao passar o mouse (computador) */}
        <aside className="hidden lg:block">
          <div className="sticky top-64 space-y-2">
            {(hover ?? promo) && (
              <>
                <div className="relative overflow-hidden rounded-xl shadow-xl shadow-black/60">
                  <img src={(hover ?? promo)!.image} alt={(hover ?? promo)!.name} className="block w-full" />
                  {(hover ?? promo)!.foil && <span className="pk-holo" aria-hidden />}
                </div>
                {!hover && promo && <p className="text-center text-xs text-gold/80">{t('Your promo card')}</p>}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
