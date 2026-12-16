import { ArrowLeftRight, CircleCheck, Crown, Hand, ImagePlus, Layers, Lightbulb, Minus, Plus, Repeat2, Shuffle, Star, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ManaCost } from '../Mana'
import { useFavorites } from '../../lib/favorites'
import { toggleBuilderBack, useBuilderBack } from '../../lib/builderHover'
import { withArt } from '../../lib/cardArts'
import { useI18n, useT } from '../../lib/i18n'
import { money } from '../../lib/money'
import {
  canCommand,
  colorBalance,
  COLORS,
  GROUPS,
  groupOf,
  maxCopies,
  ROLES,
  roleOf,
  type BuilderCard,
  type BuilderDeck,
  type DeckEntry,
  type Group,
  type Role,
  type RoleMap,
} from '../../lib/deckbuilder'
import { roleLabel, typeGroupLabel, type T } from './labels'
import { deckKey, maybeKey, PickMark, type Selection } from './Selection'

export type GroupBy = 'role' | 'type' | 'cmc'
export type SortBy = 'name' | 'cmc' | 'price'
export type ViewAs = 'list' | 'stacks'

type Actions = {
  onQty: (id: string, delta: number) => void
  onCategory: (id: string, category: Role | undefined) => void
  onMaybe: (id: string) => void
  onCommander: (c: BuilderCard) => void
  onHover: (c: BuilderCard | null) => void
  /** Artes personalizadas do deck {oracle_id: url} e abrir a escolha de arte de uma carta */
  arts?: Record<string, string>
  /** Artes do verso das cartas de duas faces {oracle_id: url} */
  backArts?: Record<string, string>
  onArt?: (c: BuilderCard) => void
  /** Trocar a edição (print) da carta */
  onPrint?: (c: BuilderCard) => void
  /** Nomes (minúsculas) das cartas da sua coleção: marca o que você já tem */
  owned?: Set<string>
}

/** A carta está na sua coleção (pelo nome; cartas de duas faces também pelo nome da frente) */
export function ownsCard(owned: Set<string> | undefined, name: string): boolean {
  if (!owned?.size) return false
  const n = name.toLowerCase()
  return owned.has(n) || owned.has(n.split(' // ')[0])
}

const BASIC = /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i

/** "Você tem X de Y cartas deste deck" (sem os terrenos básicos) */
function OwnedSummary({ deck, owned }: { deck: BuilderDeck; owned: Set<string> }) {
  const { t } = useI18n()
  const all = [...deck.commanders.map((c) => ({ card: c, qty: 1 })), ...deck.cards].filter((e) => !BASIC.test(e.card.name))
  if (!all.length) return null
  const have = all.filter((e) => ownsCard(owned, e.card.name)).length
  const missing = all.length - have
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-1.5 text-sm">
      <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
      <span className="text-emerald-200">{t('You own {n} of the {total} cards in this deck', { n: have, total: all.length })}</span>
      {missing > 0 && <span className="text-parchment/55">{t('({n} missing, basic lands not counted)', { n: missing })}</span>}
    </p>
  )
}


/** Botão de virar a carta de duas faces no deckbuilder (o L com o mouse em cima faz o mesmo) */
function FlipBtn({ card, boxed, solid }: { card: BuilderCard; boxed?: boolean; solid?: boolean }) {
  const t = useT()
  const back = useBuilderBack(card.id)
  if (!card.back) return null
  return (
    <IconBtn label={back ? t('Show the front (L)') : t('Show the back (L)')} onClick={() => toggleBuilderBack(card.id)} boxed={boxed} solid={solid}>
      <Repeat2 className={`h-3.5 w-3.5 ${back ? 'text-gold' : ''}`} aria-hidden />
    </IconBtn>
  )
}

/** Grupos do deck (por função, tipo ou valor de mana), já ordenados */
function grouped(entries: DeckEntry[], by: GroupBy, sort: SortBy, roles: RoleMap, t: T) {
  const keyOf = (e: DeckEntry): string =>
    by === 'role'
      ? roleOf(e, roles)
      : by === 'type'
        ? groupOf(e.card)
        : groupOf(e.card) === 'land'
          ? 'land'
          : String(Math.min(7, Math.floor(e.card.cmc)))
  const order: string[] =
    by === 'role' ? [...ROLES] : by === 'type' ? [...GROUPS] : ['0', '1', '2', '3', '4', '5', '6', '7', 'land']
  const label = (k: string) =>
    by === 'role'
      ? roleLabel(t, k as Role)
      : by === 'type' || k === 'land'
        ? typeGroupLabel(t, k as Group)
        : k === '7'
          ? t('Mana value 7+')
          : t('Mana value {n}', { n: k })
  const cmp = (a: DeckEntry, b: DeckEntry) =>
    sort === 'price'
      ? (b.card.priceUsd ?? 0) - (a.card.priceUsd ?? 0)
      : sort === 'cmc'
        ? a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)
        : a.card.name.localeCompare(b.card.name)
  return order
    .map((k) => ({ key: k, label: label(k), entries: entries.filter((e) => keyOf(e) === k).sort(cmp) }))
    .filter((g) => g.entries.length)
}

/**
 * O deck na área principal (como o Archidekt): grupos em colunas, em lista ou em pilhas de cartas,
 * com quantidade, categoria escolhida à mão, maybeboard e a coroa para virar comandante.
 */
export function DeckView({
  deck,
  roles,
  groupBy,
  sortBy,
  viewAs,
  filter,
  actions,
  onMaybeToDeck,
  onMaybeRemove,
  selection,
}: {
  deck: BuilderDeck
  roles: RoleMap
  groupBy: GroupBy
  sortBy: SortBy
  viewAs: ViewAs
  filter: string
  actions: Actions
  onMaybeToDeck: (id: string) => void
  onMaybeRemove: (id: string) => void
  /** Várias cartas marcadas (Selection.tsx) */
  selection: Selection
}) {
  const { t } = useI18n()
  const q = filter.trim().toLowerCase()
  const match = (e: DeckEntry) => !q || e.card.name.toLowerCase().includes(q) || e.card.typeLine.toLowerCase().includes(q)
  const groups = grouped(deck.cards.filter(match), groupBy, sortBy, roles, t)
  const maybe = deck.maybe.filter(match)
  // Na ordem da tela: o Shift + clique marca tudo entre duas cartas
  const order = [...groups.flatMap((g) => g.entries.map((e) => deckKey(e.card.id))), ...maybe.map((e) => maybeKey(e.card.id))]
  const pick = (key: string): Pick => ({
    on: selection.keys.has(key),
    active: selection.active,
    onClick: (ev) => selection.click(ev, key, order),
    // Shift + clique não seleciona o texto da página
    onMouseDown: (ev) => ev.shiftKey && ev.preventDefault(),
  })
  const pickGroup = (entries: DeckEntry[]) =>
    selection.active ? () => selection.group(entries.map((e) => deckKey(e.card.id))) : undefined
  if (!deck.cards.length && !deck.maybe.length)
    return <p className="py-10 text-center text-sm text-parchment/50">{t('Your deck is empty. Search cards to add them.')}</p>
  return (
    <div className="@container space-y-6">
      {actions.owned && actions.owned.size > 0 && <OwnedSummary deck={deck} owned={actions.owned} />}
      {viewAs === 'list' ? (
        <Columns
          groups={groups}
          render={(g) => (
            <section key={g.key}>
              <GroupTitle label={g.label} entries={g.entries} onPick={pickGroup(g.entries)} />
              <ul className="divide-y divide-line/60 rounded-lg border border-line bg-surface/40">
                {g.entries.map((e) => (
                  <Row key={e.card.id} e={e} deck={deck} roles={roles} actions={actions} pick={pick(deckKey(e.card.id))} />
                ))}
              </ul>
            </section>
          )}
        />
      ) : (
        <div className="flex flex-wrap gap-4">
          {groups.map((g) => (
            <section key={g.key} className="w-[9.5rem]">
              <GroupTitle label={g.label} entries={g.entries} onPick={pickGroup(g.entries)} />
              <div className="flex flex-col">
                {g.entries.map((e, i) => (
                  <StackCard key={e.card.id} e={e} first={i === 0} actions={actions} pick={pick(deckKey(e.card.id))} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {deck.maybe.length > 0 && (
        <section>
          <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-sky-300 uppercase">
            <Lightbulb className="h-3.5 w-3.5" aria-hidden />
            {t('Maybeboard ({n})', { n: deck.maybe.reduce((n, e) => n + e.qty, 0) })}
            <span className="font-normal tracking-normal text-parchment/40 normal-case">{t('not counted in the 100')}</span>
          </h3>
          <ul className="grid gap-x-4 rounded-lg border border-dashed border-sky-400/30 bg-surface/30 @2xl:grid-cols-2 @6xl:grid-cols-3">
            {maybe.map((e) => (
              <MaybeRow
                key={e.card.id}
                pick={pick(maybeKey(e.card.id))}
                onMouseEnter={() => actions.onHover(e.card)}
                onMouseLeave={() => actions.onHover(null)}
              >
                <span className="min-w-0 flex-1 truncate">{e.card.name}</span>
                <ManaCost cost={e.card.manaCost.split(' // ')[0]} className="shrink-0 text-xs" />
                <IconBtn label={t('Move to the deck')} onClick={() => onMaybeToDeck(e.card.id)}>
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                </IconBtn>
                <IconBtn label={t('Remove {name}', { name: e.card.name })} onClick={() => onMaybeRemove(e.card.id)}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </IconBtn>
              </MaybeRow>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

type Pick = {
  on: boolean
  active: boolean
  onClick: (e: MouseEvent) => void
  onMouseDown: (e: MouseEvent) => void
}

function MaybeRow({
  pick,
  children,
  ...hover
}: {
  pick: Pick
  children: ReactNode
  onMouseEnter: () => void
  onMouseLeave: () => void
}) {
  return (
    <li
      {...hover}
      onClick={pick.onClick}
      onMouseDown={pick.onMouseDown}
      aria-selected={pick.active ? pick.on : undefined}
      className={`flex items-center gap-2 px-2 py-1 text-sm ${pick.active ? 'cursor-pointer' : ''} ${pick.on ? 'bg-gold/15' : ''}`}
    >
      {pick.active && <PickMark on={pick.on} />}
      {children}
    </li>
  )
}

type DeckGroup = ReturnType<typeof grouped>[number]

/**
 * Grupos em colunas fixas (1 a 3, pela largura): cada grupo vai para a coluna mais curta, contando as
 * linhas. Diferente das colunas automáticas do CSS, nada muda de coluna ao passar o mouse ou ao
 * redesenhar; só quando a largura ou as cartas mudam.
 */
function Columns({ groups, render }: { groups: DeckGroup[]; render: (g: DeckGroup) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(1)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth
      setCount(w >= 1100 ? 3 : w >= 640 ? 2 : 1)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  const cols: DeckGroup[][] = Array.from({ length: count }, () => [])
  const heights = Array(count).fill(0)
  for (const g of groups) {
    const i = heights.indexOf(Math.min(...heights))
    cols[i].push(g)
    heights[i] += g.entries.length + 2 // título e espaço contam como ~2 linhas
  }
  return (
    <div ref={ref} className="flex items-start gap-4">
      {cols.map((col, i) => (
        <div key={i} className="min-w-0 flex-1 space-y-4">
          {col.map(render)}
        </div>
      ))}
    </div>
  )
}

/** Título do grupo; selecionando várias cartas, clicar nele marca o grupo inteiro */
function GroupTitle({ label, entries, onPick }: { label: string; entries: DeckEntry[]; onPick?: () => void }) {
  const t = useT()
  const text = (
    <>
      {label} <span className="text-parchment/40">({entries.reduce((n, e) => n + e.qty, 0)})</span>
    </>
  )
  return (
    <h3 className="mb-1 text-xs font-semibold tracking-wide text-parchment/60 uppercase">
      {onPick ? (
        <button type="button" onClick={onPick} title={t('Select the whole group')} className="tracking-wide uppercase hover:text-gold">
          {text}
        </button>
      ) : (
        text
      )}
    </h3>
  )
}

/**
 * Uma carta na lista: quantidade, nome (com o máximo de espaço), custo e preço. Os botões (−/+,
 * categoria, coroa, maybeboard) aparecem por cima do custo ao passar o mouse ou tocar na linha.
 */
function Row({ e, deck, roles, actions, pick }: { e: DeckEntry; deck: BuilderDeck; roles: RoleMap; actions: Actions; pick: Pick }) {
  const { t, locale } = useI18n()
  const shown = withArt(e.card, actions.arts, actions.backArts)
  const auto = roleOf({ ...e, category: undefined }, roles)
  return (
    <li
      tabIndex={0}
      onMouseEnter={() => actions.onHover(shown)}
      onMouseLeave={() => actions.onHover(null)}
      onClick={pick.onClick}
      onMouseDown={pick.onMouseDown}
      aria-selected={pick.active ? pick.on : undefined}
      className={`group relative flex items-center gap-2 px-2 py-1 text-sm outline-none focus-visible:bg-gold/5 ${
        pick.active ? 'cursor-pointer hover:bg-parchment/[0.05]' : ''
      } ${pick.on ? 'bg-gold/15' : ''}`}
    >
      {pick.active && <PickMark on={pick.on} />}
      <span className={`w-4 shrink-0 text-right tabular-nums ${e.qty > 1 ? 'font-semibold text-gold' : 'text-parchment/50'}`}>{e.qty}</span>
      <span className="min-w-0 flex-1 truncate" title={e.card.name}>
        {e.card.name}
      </span>
      {ownsCard(actions.owned, e.card.name) && (
        <span title={t('In your collection')} className="shrink-0">
          <CircleCheck className="h-3.5 w-3.5 text-emerald-400" aria-label={t('In your collection')} />
        </span>
      )}
      <ManaCost cost={e.card.manaCost.split(' // ')[0]} className="shrink-0 text-xs" />
      <span className="w-12 shrink-0 text-right text-xs text-parchment/50 tabular-nums">
        {e.card.priceUsd != null ? money(e.card.priceUsd * e.qty, 'USD', locale) : '—'}
      </span>
      {/* Selecionando várias, a linha inteira é para marcar: os botões saem da frente */}
      <div
        className={`absolute inset-y-0 right-1 hidden items-center gap-0.5 bg-ink pl-2 shadow-[-12px_0_12px_-4px] shadow-ink ${
          pick.active ? '' : 'group-focus-within:flex group-hover:flex'
        }`}
      >
        <select
          value={e.category ?? ''}
          onChange={(ev) => actions.onCategory(e.card.id, (ev.target.value || undefined) as Role | undefined)}
          aria-label={t('Category of {name}', { name: e.card.name })}
          title={t('Category (automatic: {role})', { role: roleLabel(t, auto) })}
          className={`h-6 max-w-[7.5rem] cursor-pointer rounded border border-line bg-ink px-1 text-xs ${e.category ? 'text-gold' : 'text-parchment/70'}`}
        >
          <option value="">{t('Automatic: {role}', { role: roleLabel(t, auto) })}</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(t, r)}
            </option>
          ))}
        </select>
        {canCommand(e.card) && deck.commanders.length < 2 && (
          <IconBtn label={t('Make {name} your commander', { name: e.card.name })} onClick={() => actions.onCommander(e.card)}>
            <Crown className="h-3.5 w-3.5" aria-hidden />
          </IconBtn>
        )}
        <IconBtn label={t('Move to the maybeboard')} onClick={() => actions.onMaybe(e.card.id)}>
          <Lightbulb className="h-3.5 w-3.5" aria-hidden />
        </IconBtn>
        <FavStar card={e.card} />
        <FlipBtn card={e.card} />
        {actions.onPrint && e.card.oracleId && (
          <IconBtn label={t('Change the printing of {name}', { name: e.card.name })} onClick={() => actions.onPrint!(e.card)}>
            <Layers className="h-3.5 w-3.5" aria-hidden />
          </IconBtn>
        )}
        {actions.onArt && e.card.oracleId && (
          <IconBtn label={t('Custom art for {name}', { name: e.card.name })} onClick={() => actions.onArt!(e.card)}>
            <ImagePlus className={`h-3.5 w-3.5 ${shown !== e.card ? 'text-gold' : ''}`} aria-hidden />
          </IconBtn>
        )}
        <IconBtn label={t('Remove one')} onClick={() => actions.onQty(e.card.id, -1)} boxed>
          {e.qty > 1 ? <Minus className="h-3.5 w-3.5" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
        </IconBtn>
        <IconBtn label={t('Add one')} onClick={() => actions.onQty(e.card.id, 1)} disabled={e.qty >= maxCopies(e.card)} boxed>
          <Plus className="h-3.5 w-3.5" aria-hidden />
        </IconBtn>
      </div>
    </li>
  )
}

/** Uma carta na pilha (só o topo à mostra, como no Archidekt); ao passar o mouse, botões de −/+ */
function StackCard({ e, first, actions, pick }: { e: DeckEntry; first: boolean; actions: Actions; pick: Pick }) {
  const { t } = useI18n()
  const shown = withArt(e.card, actions.arts, actions.backArts)
  const back = useBuilderBack(e.card.id) && !!shown.back
  return (
    <div
      onMouseEnter={() => actions.onHover(shown)}
      onMouseLeave={() => actions.onHover(null)}
      onClick={pick.onClick}
      onMouseDown={pick.onMouseDown}
      aria-selected={pick.active ? pick.on : undefined}
      className={`group relative transition hover:z-10 ${first ? '' : '-mt-[10.4rem]'} ${pick.active ? 'cursor-pointer' : ''}`}
    >
      <img
        src={back ? shown.back : shown.small}
        alt={e.card.name}
        loading="lazy"
        className={`aspect-[488/680] w-full rounded-[4.5%] bg-surface object-cover shadow-md shadow-black/60 ${pick.on ? 'ring-2 ring-gold' : ''}`}
      />
      {pick.active && <PickMark on={pick.on} className="absolute top-1 left-1 h-5 w-5" />}
      {e.qty > 1 && (
        <span className="absolute top-6 left-1 rounded-full bg-gold px-1.5 text-xs font-bold text-ink">×{e.qty}</span>
      )}
      {ownsCard(actions.owned, e.card.name) && (
        <span title={t('In your collection')} className="absolute top-6 right-1 rounded-full bg-ink/90 p-0.5">
          <CircleCheck className="h-3.5 w-3.5 text-emerald-400" aria-label={t('In your collection')} />
        </span>
      )}
      <div className={`absolute top-1 right-1 flex gap-0.5 opacity-0 transition ${pick.active ? 'hidden' : 'group-hover:opacity-100'}`}>
        <IconBtn label={t('Remove one')} onClick={() => actions.onQty(e.card.id, -1)} boxed solid>
          <Minus className="h-3.5 w-3.5" aria-hidden />
        </IconBtn>
        <IconBtn label={t('Add one')} onClick={() => actions.onQty(e.card.id, 1)} disabled={e.qty >= maxCopies(e.card)} boxed solid>
          <Plus className="h-3.5 w-3.5" aria-hidden />
        </IconBtn>
        <IconBtn label={t('Move to the maybeboard')} onClick={() => actions.onMaybe(e.card.id)} boxed solid>
          <Lightbulb className="h-3.5 w-3.5" aria-hidden />
        </IconBtn>
        <FavStar card={e.card} boxed solid />
        <FlipBtn card={e.card} boxed solid />
        {actions.onPrint && e.card.oracleId && (
          <IconBtn label={t('Change the printing of {name}', { name: e.card.name })} onClick={() => actions.onPrint!(e.card)} boxed solid>
            <Layers className="h-3.5 w-3.5" aria-hidden />
          </IconBtn>
        )}
        {actions.onArt && e.card.oracleId && (
          <IconBtn label={t('Custom art for {name}', { name: e.card.name })} onClick={() => actions.onArt!(e.card)} boxed solid>
            <ImagePlus className={`h-3.5 w-3.5 ${shown !== e.card ? 'text-gold' : ''}`} aria-hidden />
          </IconBtn>
        )}
      </div>
    </div>
  )
}

/** Marcar/desmarcar a carta como favorita (aba Favoritas do deckbuilder) */
function FavStar({ card, boxed, solid }: { card: BuilderCard; boxed?: boolean; solid?: boolean }) {
  const t = useT()
  const favorites = useFavorites()
  if (!card.oracleId) return null
  const on = favorites.has(card.oracleId)
  return (
    <IconBtn
      label={on ? t('Remove {name} from favorites', { name: card.name }) : t('Add {name} to favorites', { name: card.name })}
      onClick={() => favorites.toggle(card.oracleId)}
      boxed={boxed}
      solid={solid}
    >
      <Star className={`h-3.5 w-3.5 ${on ? 'text-gold' : ''}`} fill={on ? 'currentColor' : 'none'} aria-hidden />
    </IconBtn>
  )
}

function IconBtn({
  label,
  onClick,
  disabled,
  boxed,
  solid,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  /** Com borda (botões de quantidade) */
  boxed?: boolean
  /** Fundo escuro (por cima da imagem da carta) */
  solid?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`grid h-6 w-6 shrink-0 place-items-center rounded text-parchment/60 transition enabled:hover:text-gold disabled:opacity-30 ${
        boxed ? 'border border-line enabled:hover:border-gold' : ''
      } ${solid ? 'bg-ink/90' : ''}`}
    >
      {children}
    </button>
  )
}

/** Cores: símbolos de mana que as mágicas pedem × cartas que geram cada cor */
export function ColorBalance({ deck }: { deck: BuilderDeck }) {
  const { t } = useI18n()
  const data = colorBalance(deck)
  const shown = COLORS.filter((c) => data[c].pips || data[c].sources)
  if (!shown.length) return null
  const pips = shown.reduce((n, c) => n + data[c].pips, 0) || 1
  return (
    <section className="space-y-1.5 rounded-lg border border-line bg-surface/60 p-3">
      <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Mana: cost × sources')}</h2>
      {shown.map((c) => (
        <div key={c} className="grid grid-cols-[1.25rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-xs">
          <i className={`ms ms-${c.toLowerCase()} ms-cost ms-shadow`} aria-hidden />
          <div className="h-1.5 rounded-full bg-parchment/10">
            <div className="h-full rounded-full bg-gold/70" style={{ width: `${(data[c].pips / pips) * 100}%` }} />
          </div>
          <span className="text-right text-parchment/60 tabular-nums" title={t('{p} symbols in costs · {s} cards that make this color', { p: data[c].pips, s: data[c].sources })}>
            {Math.round((data[c].pips / pips) * 100)}% · {t('{n} sources', { n: data[c].sources })}
          </span>
        </div>
      ))}
    </section>
  )
}

/** Mão de teste: embaralha o deck (sem os comandantes), compra 7 e deixa comprar mais */
export function Playtest({ deck, onClose }: { deck: BuilderDeck; onClose: () => void }) {
  const { t } = useI18n()
  const shuffle = () => {
    const pile = deck.cards.flatMap((e) => Array.from({ length: e.qty }, () => e.card))
    for (let i = pile.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pile[i], pile[j]] = [pile[j], pile[i]]
    }
    return pile
  }
  const [pile, setPile] = useState(shuffle)
  const [drawn, setDrawn] = useState(7)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const hand = pile.slice(0, drawn)
  const lands = hand.filter((c) => groupOf(c) === 'land').length
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t('Sample hand')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-5xl flex-col rounded-xl border border-line bg-ink"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <h2 className="font-display text-2xl">{t('Sample hand')}</h2>
          <span className="text-sm text-parchment/60">
            {t('{n} cards · {l} lands · {left} left in the library', { n: hand.length, l: lands, left: pile.length - hand.length })}
          </span>
          <button onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            ✕
          </button>
        </div>
        <div className="flex flex-wrap justify-center gap-2 overflow-y-auto p-4">
          {hand.length === 0 && <p className="text-sm text-parchment/50">{t('Add cards to the deck first.')}</p>}
          {hand.map((c, i) => (
            <img key={i} src={c.image || c.small} alt={c.name} className="w-40 rounded-[4.5%]" />
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">
          <button
            onClick={() => {
              setPile(shuffle())
              setDrawn(7)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm hover:border-parchment/40"
          >
            <Shuffle className="h-4 w-4" aria-hidden />
            {t('New hand')}
          </button>
          <button
            onClick={() => setDrawn((n) => Math.min(pile.length, n + 1))}
            disabled={drawn >= pile.length}
            className="inline-flex items-center gap-1.5 rounded-md btn-ember px-3 py-1.5 text-sm font-semibold text-ink hover:brightness-110 disabled:opacity-40"
          >
            <Hand className="h-4 w-4" aria-hidden />
            {t('Draw a card')}
          </button>
        </div>
      </div>
    </div>
  )
}
