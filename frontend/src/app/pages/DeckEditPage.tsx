/*
 * Editor de deck do app: comandante, cartas por tipo, regras de Commander e o que você já tem na
 * coleção. O rascunho é o mesmo do deckbuilder do site (fica no navegador até salvar), então dá
 * para começar no celular e terminar no computador... desde que no mesmo navegador; salvo, vale em qualquer um.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, ChevronLeft, Crown, ExternalLink, Plus, ScanLine, Trash, TriangleAlert, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { problemText, typeGroupLabel } from '../../components/builder/labels'
import { ColorIdentity, ManaCost } from '../../components/Mana'
import { api, ApiError } from '../../lib/api'
import {
  canCommand,
  clearDraft,
  deckCount,
  deckIdentity,
  deckPrice,
  DECK_SIZE,
  fetchMaybe,
  fromSavedDeck,
  GROUPS,
  groupOf,
  loadDraft,
  problems,
  readDecklistText,
  saveDraft,
  toDecklist,
  withCommanders,
  type BuilderCard,
  type BuilderDeck,
  type DeckEntry,
} from '../../lib/deckbuilder'
import { useI18n, useT } from '../../lib/i18n'
import Sheet from '../components/Sheet'
import { Btn, PageHeader, QtyStepper, Usd } from '../components/bits'
import { emptyDeck } from '../deckDraft'
import { owns, useOwnedNames } from '../collection'
import AddCardSheet from './AddCardSheet'

export default function DeckEditPage() {
  const { id } = useParams()
  const t = useT()
  const saved = useQuery({ queryKey: ['me', 'deck', id], queryFn: () => api.myDeck(id!), enabled: !!id })
  // Maybeboard do deck salvo: só existe no texto, então as cartas vêm do Scryfall (sem elas, salvar apagaria o maybeboard)
  const text = saved.data?.decklist_text ?? ''
  const maybeLines = useMemo(() => readDecklistText(text).maybe, [text])
  const maybe = useQuery({
    queryKey: ['app', 'deck-maybe', id, text],
    queryFn: () => fetchMaybe(maybeLines),
    enabled: maybeLines.length > 0,
    staleTime: Infinity,
  })
  if ((id && saved.isPending) || (maybeLines.length > 0 && maybe.isPending))
    return <p className="pt-24 text-center text-parchment/50">{t('Loading…')}</p>
  if (id && saved.isError)
    return (
      <>
        <PageHeader title={t('Deck')} left={<BackToDecks />} />
        <p className="p-8 text-center text-sm text-red-300">
          {saved.error instanceof ApiError && saved.error.status === 404 ? t('This deck no longer exists.') : t('Could not load the deck. Check your connection.')}
        </p>
      </>
    )
  return <Editor key={id ?? 'new'} id={id} saved={saved.data ? withMaybe(fromSavedDeck(saved.data), maybe.data) : null} />
}

/** Deck salvo com o maybeboard carregado; o que não carregou continua como texto (maybeText) */
function withMaybe(deck: BuilderDeck, loaded?: { maybe: DeckEntry[]; maybeText: string[] }): BuilderDeck {
  if (!loaded) return deck
  return { ...deck, maybe: loaded.maybe, maybeText: loaded.maybeText.length ? loaded.maybeText : undefined }
}

function BackToDecks() {
  const t = useT()
  return (
    <Link to="/app/decks" aria-label={t('Back')} className="-ml-1 grid h-9 w-9 place-items-center rounded-full text-parchment/70 hover:bg-parchment/10">
      <ChevronLeft className="h-5 w-5" aria-hidden />
    </Link>
  )
}

function Editor({ id, saved }: { id?: string; saved: BuilderDeck | null }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const owned = useOwnedNames()
  const [restored] = useState(() => loadDraft(id))
  const [deck, setDeck] = useState<BuilderDeck>(() => restored ?? saved ?? emptyDeck())
  const [dirty, setDirty] = useState(!!restored)
  const [adding, setAdding] = useState<null | 'card' | 'commander'>(null)
  const [open, setOpen] = useState<{ card: BuilderCard; where: 'commander' | 'deck' | 'maybe' } | null>(null)
  const [showMaybe, setShowMaybe] = useState(false)
  const [warnings, setWarnings] = useState<string[]>(() => (location.state as { warnings?: string[] } | null)?.warnings ?? [])

  useEffect(() => {
    if (dirty) saveDraft(deck, id)
  }, [deck, dirty, id])

  const change = (fn: (d: BuilderDeck) => BuilderDeck) => {
    setDeck(fn)
    setDirty(true)
  }

  const issues = problemsOf(deck)
  const identity = deckIdentity(deck)
  const total = deckCount(deck)
  const all = [...deck.commanders.map((card) => ({ card, qty: 1 })), ...deck.cards]
  const have = all.filter((e) => owns(owned, e.card.name)).reduce((n, e) => n + e.qty, 0)
  const inDeck = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of deck.cards) m.set(e.card.name, (m.get(e.card.name) ?? 0) + e.qty)
    for (const c of deck.commanders) m.set(c.name, (m.get(c.name) ?? 0) + 1)
    return m
  }, [deck])
  const groups = GROUPS.map((g) => ({ g, entries: deck.cards.filter((e) => groupOf(e.card) === g).sort(byCmc) })).filter((x) => x.entries.length)

  const save = useMutation({
    mutationFn: () =>
      api.saveMyDeck(
        {
          name: deck.name.trim() || deck.commanders.map((c) => c.name.split(' // ')[0]).join(' & '),
          decklist: toDecklist(deck),
          commanders: deck.commanders.map((c) => c.name),
        },
        id,
      ),
    onSuccess: (res) => {
      clearDraft(id)
      setDirty(false)
      void queryClient.invalidateQueries({ queryKey: ['me'] })
      if (!id) navigate(`/app/decks/${res.slug}`, { replace: true, state: { warnings: res.warnings } })
      else setWarnings(res.warnings)
    },
  })
  const discard = () => {
    clearDraft(id)
    setDeck(saved ?? emptyDeck())
    setDirty(false)
  }

  const addCard = (card: BuilderCard) =>
    change((d) => {
      if (adding === 'commander') {
        if (d.commanders.some((c) => c.name === card.name)) return d
        const cards = d.cards.filter((e) => e.card.name !== card.name)
        return { ...d, commanders: [...d.commanders, card].slice(0, 2), cards }
      }
      const i = d.cards.findIndex((e) => e.card.name === card.name)
      if (i < 0) return { ...d, cards: [...d.cards, { card, qty: 1 }] }
      const cards = [...d.cards]
      cards[i] = { ...cards[i], qty: cards[i].qty + 1 }
      return { ...d, cards }
    })
  const setQty = (list: 'cards' | 'maybe', card: BuilderCard, qty: number) =>
    change((d) => ({
      ...d,
      [list]: qty > 0 ? d[list].map((e) => (e.card.id === card.id ? { ...e, qty } : e)) : d[list].filter((e) => e.card.id !== card.id),
    }))

  const scanTarget = id ?? 'new'
  return (
    <>
      <PageHeader
        title={deck.name || (id ? t('Deck') : t('New deck'))}
        left={<BackToDecks />}
        right={
          <a
            href={id ? `/my-pool/build/${id}` : '/my-pool/build'}
            aria-label={t('Open in the site’s deckbuilder')}
            title={t('Open in the site’s deckbuilder')}
            className="grid h-9 w-9 place-items-center rounded-full text-parchment/60 hover:bg-parchment/10"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4 px-3 pt-3 pb-28">
        <input
          value={deck.name}
          onChange={(e) => change((d) => ({ ...d, name: e.target.value }))}
          placeholder={deck.commanders[0]?.name ?? t('Deck name')}
          maxLength={120}
          aria-label={t('Deck name')}
          className="w-full rounded-lg border border-line bg-ink px-3 py-2.5 text-parchment placeholder:text-parchment/35 focus:border-gold/70 focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-ink/40 px-3 py-2 text-sm">
          <span className={`font-display text-xl tabular-nums ${total === DECK_SIZE ? 'text-emerald-300' : 'text-parchment'}`}>
            {total}/{DECK_SIZE}
          </span>
          {deck.commanders.length > 0 && <ColorIdentity colors={identity.join('')} />}
          <Usd value={deckPrice(deck)} />
          {total > 0 && (
            <span className="flex items-center gap-1 text-xs text-parchment/60">
              <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden />
              {t('{n} of {total} in your collection', { n: have, total })}
            </span>
          )}
        </div>

        {warnings.length > 0 && (
          <div className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-3 text-sm text-amber-100/90">
            <p className="font-semibold">{t('Saved, with notes:')}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            <button type="button" onClick={() => setWarnings([])} className="mt-2 text-xs text-parchment/60 underline">
              {t('OK')}
            </button>
          </div>
        )}

        {/* Comandantes */}
        <section className="space-y-2">
          <h2 className="text-xs font-semibold tracking-[0.15em] text-gold/80 uppercase">{t('Commander')}</h2>
          {deck.commanders.length ? (
            <div className="flex gap-3">
              {deck.commanders.map((c) => (
                <button key={c.id} type="button" onClick={() => setOpen({ card: c, where: 'commander' })} className="w-32 text-left">
                  <img src={c.small} alt={c.name} className="aspect-[63/88] w-full rounded-[5%] bg-ink object-cover ring-2 ring-gold/60" />
                  <p className="mt-1 truncate text-xs text-parchment/80">{c.name}</p>
                </button>
              ))}
              {deck.commanders.length < 2 && (
                <button
                  type="button"
                  onClick={() => setAdding('commander')}
                  className="grid aspect-[63/88] w-24 place-items-center self-start rounded-[5%] border border-dashed border-line text-center text-[0.7rem] text-parchment/50"
                >
                  <span>
                    <Plus className="mx-auto mb-1 h-5 w-5" aria-hidden />
                    {t('Second commander')}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding('commander')}
              className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-gold/50 bg-gold/5 p-4 text-left text-gold"
            >
              <Crown className="h-6 w-6 shrink-0" aria-hidden />
              <span>
                <span className="block font-semibold">{t('Choose a commander')}</span>
                <span className="block text-xs text-parchment/55">{t('A legendary creature: it sets the colors of the deck.')}</span>
              </span>
            </button>
          )}
        </section>

        <div className="grid grid-cols-2 gap-2">
          <Btn variant="outline" onClick={() => setAdding('card')}>
            <Plus className="h-4 w-4" aria-hidden />
            {t('Add cards')}
          </Btn>
          <Link
            to={`/app/scan?deck=${scanTarget}`}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-gold/60 px-4 py-2.5 text-sm font-semibold text-gold hover:bg-gold/10"
          >
            <ScanLine className="h-4 w-4" aria-hidden />
            {t('Scan cards')}
          </Link>
        </div>

        {issues.length > 0 && (deck.cards.length > 0 || deck.commanders.length > 0) && (
          <ul className="space-y-1 rounded-xl border border-amber-300/25 bg-amber-300/5 p-3 text-xs text-amber-100/85">
            {issues.map((p, i) => (
              <li key={i} className="flex gap-2">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden />
                <span>{problemText(t, p)}</span>
              </li>
            ))}
          </ul>
        )}

        {/* As cartas, por tipo */}
        {groups.map(({ g, entries }) => (
          <section key={g}>
            <h2 className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-3 bg-ink/95 px-3 py-1.5 text-xs font-semibold tracking-[0.15em] text-gold/80 uppercase backdrop-blur">
              {typeGroupLabel(t, g)} <span className="text-parchment/40 tabular-nums">{entries.reduce((n, e) => n + e.qty, 0)}</span>
            </h2>
            <ul className="divide-y divide-line">
              {entries.map((e) => (
                <CardRow key={e.card.id} entry={e} owned={owns(owned, e.card.name)} onOpen={() => setOpen({ card: e.card, where: 'deck' })} onQty={(n) => setQty('cards', e.card, n)} />
              ))}
            </ul>
          </section>
        ))}

        {!deck.cards.length && deck.commanders.length > 0 && (
          <p className="py-6 text-center text-sm text-parchment/50">{t('No cards yet: add them by name or scan the ones you have.')}</p>
        )}

        {deck.maybe.length > 0 && (
          <section>
            <button type="button" onClick={() => setShowMaybe((v) => !v)} className="flex w-full items-center gap-2 py-1.5 text-xs font-semibold tracking-[0.15em] text-parchment/55 uppercase">
              {t('Maybeboard')} <span className="tabular-nums">{deck.maybe.reduce((n, e) => n + e.qty, 0)}</span>
              <ChevronDown className={`h-4 w-4 transition ${showMaybe ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {showMaybe && (
              <ul className="divide-y divide-line opacity-80">
                {deck.maybe.map((e) => (
                  <CardRow key={e.card.id} entry={e} owned={owns(owned, e.card.name)} onOpen={() => setOpen({ card: e.card, where: 'maybe' })} onQty={(n) => setQty('maybe', e.card, n)} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Salvar: fica acima da barra de abas */}
      {(dirty || !id) && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-ink/95 px-3 py-2 backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            {save.error && (
              <p className="min-w-0 flex-1 truncate text-xs text-red-300">
                {save.error instanceof ApiError ? save.error.message : t('Could not save. Check your connection and try again.')}
              </p>
            )}
            {!save.error && (
              <p className="min-w-0 flex-1 truncate text-xs text-parchment/55">
                {deck.commanders.length ? t('Changes saved on this phone until you save the deck.') : t('Choose a commander to save.')}
              </p>
            )}
            {dirty && id && (
              <button type="button" onClick={discard} aria-label={t('Discard changes')} title={t('Discard changes')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-parchment/60 hover:bg-parchment/10">
                <Undo2 className="h-4 w-4" aria-hidden />
              </button>
            )}
            <Btn className="shrink-0" disabled={save.isPending || !deck.commanders.length || !dirty} onClick={() => save.mutate()}>
              {save.isPending ? t('Saving…') : t('Save deck')}
            </Btn>
          </div>
        </div>
      )}

      {adding && (
        <AddCardSheet
          commander={adding === 'commander'}
          identity={identity}
          hasCommander={deck.commanders.length > 0}
          inDeck={inDeck}
          onAdd={addCard}
          onClose={() => setAdding(null)}
        />
      )}
      {open && (
        <CardSheet
          card={open.card}
          where={open.where}
          owned={owns(owned, open.card.name)}
          canLead={open.where === 'deck' && deck.commanders.length < 2 && canCommand(open.card)}
          onClose={() => setOpen(null)}
          onLead={() => change((d) => withCommanders(d, [...d.commanders.map((c) => c.id), open.card.id]))}
          onUnlead={() => change((d) => withCommanders(d, d.commanders.filter((c) => c.id !== open.card.id).map((c) => c.id)))}
          onMove={() =>
            change((d) => {
              const from = open.where === 'maybe' ? d.maybe : d.cards
              const entry = from.find((e) => e.card.id === open.card.id)
              if (!entry) return d
              const rest = from.filter((e) => e.card.id !== open.card.id)
              return open.where === 'maybe'
                ? { ...d, maybe: rest, cards: [...d.cards, { ...entry, qty: 1 }] }
                : { ...d, cards: rest, maybe: [...d.maybe, { ...entry, qty: 1 }] }
            })
          }
          onRemove={() =>
            change((d) =>
              open.where === 'commander'
                ? { ...d, commanders: d.commanders.filter((c) => c.id !== open.card.id) }
                : open.where === 'maybe'
                  ? { ...d, maybe: d.maybe.filter((e) => e.card.id !== open.card.id) }
                  : { ...d, cards: d.cards.filter((e) => e.card.id !== open.card.id) },
            )
          }
        />
      )}
    </>
  )
}

/** Os problemas só depois de começar o deck (deck vazio não precisa de aviso de 0/100) */
const problemsOf = (d: BuilderDeck) => (d.cards.length || d.commanders.length ? problems(d) : [])

const byCmc = (a: DeckEntry, b: DeckEntry) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)

function CardRow({ entry, owned, onOpen, onQty }: { entry: DeckEntry; owned: boolean; onOpen: () => void; onQty: (n: number) => void }) {
  const t = useT()
  return (
    <li className="flex items-center gap-2 py-1.5">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <img src={entry.card.small} alt="" loading="lazy" className="h-[2.8rem] w-8 shrink-0 rounded-[6%] bg-ink object-cover" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-sm">{entry.card.name}</span>
            {owned && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-label={t('in your collection')} />}
          </span>
          <ManaCost cost={entry.card.manaCost} className="text-xs" />
        </span>
      </button>
      <QtyStepper value={entry.qty} onChange={onQty} />
    </li>
  )
}

function CardSheet({
  card,
  where,
  owned,
  canLead,
  onClose,
  onLead,
  onUnlead,
  onMove,
  onRemove,
}: {
  card: BuilderCard
  where: 'commander' | 'deck' | 'maybe'
  owned: boolean
  canLead: boolean
  onClose: () => void
  onLead: () => void
  onUnlead: () => void
  onMove: () => void
  onRemove: () => void
}) {
  const t = useT()
  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <Sheet title={card.name} onClose={onClose}>
      <div className="space-y-4 p-4">
        <img src={card.image} alt={card.name} className="mx-auto w-60 max-w-full rounded-[4.5%] shadow-2xl shadow-black" />
        <p className="flex items-center justify-center gap-2 text-sm text-parchment/65">
          <span className="uppercase">{card.set}</span>
          <span>· {card.number}</span>
          <Usd value={card.priceUsd} />
          {owned && (
            <span className="flex items-center gap-0.5 text-emerald-300/90">
              <Check className="h-3.5 w-3.5" aria-hidden />
              {t('in your collection')}
            </span>
          )}
        </p>
        <div className="grid gap-2">
          {canLead && (
            <Btn variant="outline" onClick={act(onLead)}>
              <Crown className="h-4 w-4" aria-hidden />
              {t('Make it the commander')}
            </Btn>
          )}
          {where === 'commander' && (
            <Btn variant="outline" onClick={act(onUnlead)}>
              {t('Move to the deck')}
            </Btn>
          )}
          {where !== 'commander' && (
            <Btn variant="ghost" onClick={act(onMove)}>
              {where === 'maybe' ? t('Move to the deck') : t('Move to the maybeboard')}
            </Btn>
          )}
          <Btn variant="danger" onClick={act(onRemove)}>
            <Trash className="h-4 w-4" aria-hidden />
            {t('Remove from the deck')}
          </Btn>
        </div>
      </div>
    </Sheet>
  )
}
