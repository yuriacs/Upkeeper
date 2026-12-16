/*
 * Montes no campo: pilhas de cartas com nome, abertas (todos veem) ou fechadas, só do dono ou de todos
 * (qualquer jogador compra e põe cartas). Clique abre o menu; carta solta em cima entra no monte; o dono
 * arrasta o monte pelo campo. Posições como as das cartas (os campos dos oponentes aparecem espelhados).
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Ban, BookOpen, Eye, EyeOff, Hand, Layers, Lock, Pencil, Send, Shuffle, Trash2, Users, type LucideIcon } from 'lucide-react'
import type { FieldPile, TableCard, TablePlayer, ZoneName } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { Tombstone } from '../../lib/icons'
import { setPileWindow, usePileWindow } from '../../lib/tablePiles'
import type { Size } from './boxLayout'
import { CardImg } from './CardImg'
import { useDropTarget } from './drag'
import { Modal } from './Modal'
import { CardBack } from './TableKit'
import { clamp01 } from './tableLook'
import { CARD_RATIO, useTable, zoneLabel } from './tableUtils'

export function FieldPiles({
  player,
  size,
  facing,
  selection,
}: {
  player: TablePlayer
  size: Size | null
  facing: boolean
  selection: Set<string>
}) {
  if (!size || !player.piles?.length) return null
  return (
    <>
      {player.piles.map((p) => (
        <PileView key={p.id} pile={p} player={player} size={size} facing={facing} selection={selection} />
      ))}
    </>
  )
}

function PileView({
  pile,
  player,
  size,
  facing,
  selection,
}: {
  pile: FieldPile
  player: TablePlayer
  size: Size
  facing: boolean
  selection: Set<string>
}) {
  const t = useT()
  const { send, you, players, preview } = useTable()
  const seated = players.some((p) => p.id === you)
  const mine = player.id === you
  const canUse = seated && (mine || pile.shared)
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  const [live, setLive] = useState<{ x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useDropTarget(ref, {
    accepts: () => canUse,
    over: (p) => setOver(!!p),
    // Carta de uma seleção: vai o grupo inteiro
    drop: (card) =>
      send({
        type: 'pile_put',
        owner: player.id,
        pile: pile.id,
        cards: selection.has(card.id) ? [...selection] : [card.id],
      }),
  })
  const pos = live ?? pile
  const top = pile.cards?.[0]
  const name = pile.label || t('Pile')
  const title = [
    name,
    pile.open ? t('face up: everyone sees the cards') : t('face down'),
    pile.shared ? t('everyone can draw from it') : t('only {name} draws from it', { name: player.name }),
  ].join(' · ')

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    const x0 = e.clientX
    const y0 = e.clientY
    let next: { x: number; y: number } | null = null
    const move = (ev: PointerEvent) => {
      if (!mine || (!next && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6)) return
      preview(null)
      next = {
        x: clamp01(pile.x + (ev.clientX - x0) / Math.max(1, size.W - size.w)),
        y: clamp01(pile.y + ((ev.clientY - y0) / Math.max(1, size.H - size.h)) * (facing ? 1 : -1)),
      }
      setLive(next)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setLive(null)
      if (next) send({ type: 'pile_set', pile: pile.id, ...next })
      else {
        preview(null)
        setMenu({ x: x0, y: y0 })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return (
    <div
      ref={ref}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`absolute ${live ? 'z-30' : 'z-[5]'}`}
      style={{
        width: size.w,
        left: (size.W - size.w) * pos.x,
        top: (size.H - size.h) * (facing ? pos.y : 1 - pos.y),
      }}
    >
      <button
        type="button"
        title={title}
        aria-label={`${title} · ${t('{n} cards', { n: pile.n })}`}
        onPointerDown={down}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.right, y: r.top })
        }}
        onMouseEnter={(e) => top && preview(top, e.clientX)}
        onMouseLeave={() => preview(null)}
        style={{ width: size.w, height: size.w * CARD_RATIO }}
        className={`relative block touch-none rounded-[6%] transition ${mine ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${
          over ? 'ring-2 ring-gold' : pile.shared ? 'ring-1 ring-emerald-400/60' : 'ring-1 ring-parchment/25'
        }`}
      >
        {/* Beirada das cartas de baixo: dá para ver que é um monte */}
        {pile.n > 1 &&
          [2, 1].map((k) => (
            <span
              key={k}
              aria-hidden
              className="absolute inset-0 rounded-[6%] border border-parchment/30 bg-surface"
              style={{ transform: `translate(${k * 3}px, ${k * 3}px)` }}
            />
          ))}
        <span className="relative block h-full w-full">
          {pile.n === 0 ? (
            <span className="grid h-full w-full place-items-center rounded-[6%] border border-dashed border-parchment/30 bg-ink/60">
              <Layers className="h-1/3 w-1/3 text-parchment/30" aria-hidden />
            </span>
          ) : top ? (
            <CardImg src={top.image} alt={top.name} draggable={false} className="h-full w-full rounded-[6%] object-cover" />
          ) : (
            <CardBack width={size.w} sleeve={player} />
          )}
        </span>
        <span className="absolute -top-2 -right-2 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[0.7rem] font-bold text-parchment ring-1 ring-line">
          {pile.n}
        </span>
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 rounded-b-[6%] bg-ink/85 px-1 py-0.5 text-[0.6rem] font-semibold text-parchment/90">
          {pile.shared ? (
            <Users className="h-2.5 w-2.5 shrink-0 text-emerald-300" aria-hidden />
          ) : (
            <Lock className="h-2.5 w-2.5 shrink-0 text-parchment/50" aria-hidden />
          )}
          <span className="truncate">{name}</span>
        </span>
      </button>
      {menu && <PileMenu at={menu} pile={pile} player={player} mine={mine} canUse={canUse} onClose={() => setMenu(null)} />}
    </div>
  )
}

function PileMenu({
  at,
  pile,
  player,
  mine,
  canUse,
  onClose,
}: {
  at: { x: number; y: number }
  pile: FieldPile
  player: TablePlayer
  mine: boolean
  canUse: boolean
  onClose: () => void
}) {
  const t = useT()
  const { send } = useTable()
  const box = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const [top, setTop] = useState(at.y)
  const [n, setN] = useState(1)
  const [part, setPart] = useState<'rename' | 'undo' | null>(null)
  const [label, setLabel] = useState(pile.label)
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 0
    setTop(Math.max(8, Math.min(at.y, window.innerHeight - h - 8)))
  }, [at.y, part])
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && closeRef.current()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('pointerdown', out)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', out)
      window.removeEventListener('keydown', esc)
    }
  }, [])
  const id = { owner: player.id, pile: pile.id }
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const item = (Icon: LucideIcon, text: string, fn: () => void, disabled = false) => (
    <button
      role="menuitem"
      disabled={disabled}
      onClick={fn}
      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-parchment/10 hover:text-gold disabled:pointer-events-none disabled:opacity-40"
    >
      <Icon className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
      {text}
    </button>
  )
  const most = Math.max(1, Math.min(20, pile.n))
  const many = Math.min(n, most)
  const rename = () => {
    if (label.trim() !== pile.label) send({ type: 'pile_set', pile: pile.id, label: label.trim() })
    onClose()
  }
  const undoTo: ['library' | 'hand' | 'graveyard' | 'exile', LucideIcon, string][] = [
    ['library', BookOpen, t('Library (shuffled)')],
    ['hand', Hand, zoneLabel(t, 'hand')],
    ['graveyard', Tombstone, zoneLabel(t, 'graveyard')],
    ['exile', Ban, zoneLabel(t, 'exile')],
  ]
  return createPortal(
    <div
      ref={box}
      role="menu"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ left: Math.max(8, Math.min(at.x, window.innerWidth - 288)), top, width: 280 }}
      className="fixed z-50 rounded-lg border border-line bg-surface py-1 text-sm text-parchment shadow-2xl shadow-black/70"
    >
      <p className="truncate border-b border-line px-3 pt-1 pb-1.5 text-xs font-semibold text-parchment/60">
        {pile.label || t('Pile')} · {player.name}
      </p>
      {canUse && (
        <div className="flex items-center">
          {item(
            Hand,
            many === 1 ? t('Draw a card') : t('Draw {n} cards', { n: many }),
            run(() => send({ type: 'pile_draw', ...id, n: many })),
            !pile.n,
          )}
          <input
            type="number"
            min={1}
            max={most}
            value={n}
            onChange={(e) => setN(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
            aria-label={t('How many cards')}
            className="mr-3 w-12 rounded border border-line bg-transparent px-1 py-0.5 text-center text-xs"
          />
        </div>
      )}
      {(pile.open || mine) &&
        item(
          Eye,
          pile.open ? t('See the cards') : t('Look at the cards (only you)'),
          run(() => {
            setPileWindow({ mode: 'view', ...id, cards: null })
            if (!pile.open) send({ type: 'pile_look', pile: pile.id })
          }),
          !pile.n,
        )}
      {canUse && item(Shuffle, t('Shuffle'), run(() => send({ type: 'pile_shuffle', ...id })), pile.n < 2)}
      {!canUse && !pile.open && (
        <p className="px-3 py-1.5 text-xs text-parchment/50">{t('Only {name} can use this pile.', { name: player.name })}</p>
      )}
      {mine && (
        <div className="mt-1 border-t border-line pt-1">
          {item(
            pile.open ? EyeOff : Eye,
            pile.open ? t('Turn it face down') : t('Turn it face up for everyone'),
            run(() => send({ type: 'pile_set', pile: pile.id, open: !pile.open })),
          )}
          {item(
            pile.shared ? Lock : Users,
            pile.shared ? t('Keep it only for you') : t('Let everyone draw from it'),
            run(() => send({ type: 'pile_set', pile: pile.id, shared: !pile.shared })),
          )}
          {item(Pencil, t('Rename the pile'), () => setPart(part === 'rename' ? null : 'rename'))}
          {part === 'rename' && (
            <form
              className="flex gap-2 px-3 py-1.5"
              onSubmit={(e) => {
                e.preventDefault()
                rename()
              }}
            >
              <input
                autoFocus
                value={label}
                maxLength={24}
                onChange={(e) => setLabel(e.target.value)}
                aria-label={t('Pile name')}
                className="min-w-0 flex-1 rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
              />
              <button className="rounded border border-line px-2 text-xs hover:text-gold">OK</button>
            </form>
          )}
          {pile.n === 0
            ? item(Trash2, t('Remove the pile'), run(() => send({ type: 'pile_remove', pile: pile.id, to: 'graveyard' })))
            : item(Trash2, t('Undo the pile: send the cards to…'), () => setPart(part === 'undo' ? null : 'undo'))}
          {part === 'undo' && pile.n > 0 && (
            <div className="ml-4 border-l border-line">
              {undoTo.map(([to, Icon, text]) => (
                <div key={to}>{item(Icon, text, run(() => send({ type: 'pile_remove', pile: pile.id, to })))}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body,
  )
}

/** As janelas dos montes: fazer um monte e ver as cartas de um. Uma por mesa (TablePage). */
export function PileWindows({ players, you }: { players: TablePlayer[]; you: number }) {
  const open = usePileWindow()
  useEffect(() => () => setPileWindow(null), []) // saiu da mesa: não abre na próxima
  const me = players.find((p) => p.id === you)
  if (open?.mode === 'new') return me ? <NewPile cards={open.cards} me={me} /> : null
  if (open?.mode !== 'view') return null
  const player = players.find((p) => p.id === open.owner)
  const pile = player?.piles?.find((p) => p.id === open.pile)
  return player && pile ? (
    <PileCards key={`${player.id}-${pile.id}`} player={player} pile={pile} looked={open.cards} seated={!!me} />
  ) : null
}

const close = () => setPileWindow(null)

function NewPile({ cards, me }: { cards: string[]; me: TablePlayer }) {
  const t = useT()
  const { send } = useTable()
  const [label, setLabel] = useState('')
  const [open, setOpen] = useState(false)
  const [shared, setShared] = useState(false)
  const [from, setFrom] = useState<'empty' | 'top' | 'all'>('empty')
  const [n, setN] = useState(5)
  const library = me.counts.library
  const count = me.piles?.length ?? 0
  const pill = (on: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition disabled:opacity-40 ${
      on ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/70 hover:text-parchment'
    }`
  const make = () => {
    send({
      type: 'pile_new',
      label,
      open,
      shared,
      top: cards.length || from === 'empty' ? 0 : from === 'all' ? library : Math.min(n, library),
      ...(cards.length ? { cards } : {}),
      // Um ao lado do outro, no meio do campo
      x: 0.42 + 0.09 * (count % 6),
      y: 0.4,
    })
    close()
  }
  return (
    <Modal
      narrow
      title={cards.length ? t('Make a pile with {n} card(s)', { n: cards.length }) : t('Make a pile')}
      onClose={close}
      footer={
        <button onClick={make} className="rounded-md btn-ember px-4 py-2 font-semibold text-ink hover:brightness-110">
          {t('Make the pile')}
        </button>
      }
    >
      <form
        className="space-y-5 overflow-y-auto p-4"
        onSubmit={(e) => {
          e.preventDefault()
          make()
        }}
      >
        <label className="block text-sm">
          <span className="mb-1 block text-parchment/60">{t('Name (optional)')}</span>
          <input
            autoFocus
            value={label}
            maxLength={24}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('Shared deck, set aside…')}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 focus:border-gold focus:outline-none"
          />
        </label>
        {!cards.length && (
          <fieldset>
            <legend className="mb-1.5 text-sm text-parchment/60">{t('Cards in it')}</legend>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-pressed={from === 'empty'} className={pill(from === 'empty')} onClick={() => setFrom('empty')}>
                {t('None yet')}
              </button>
              <button
                type="button"
                disabled={!library}
                aria-pressed={from === 'top'}
                className={pill(from === 'top')}
                onClick={() => setFrom('top')}
              >
                {t('From the top of your library')}
              </button>
              <button
                type="button"
                disabled={!library}
                aria-pressed={from === 'all'}
                className={pill(from === 'all')}
                onClick={() => setFrom('all')}
              >
                {t('Your whole library')}
              </button>
              {from === 'top' && (
                <input
                  type="number"
                  min={1}
                  max={library}
                  value={n}
                  onChange={(e) => setN(Math.max(1, Math.min(library, Number(e.target.value) || 1)))}
                  aria-label={t('How many cards')}
                  className="w-16 rounded border border-line bg-transparent px-2 py-1 text-center"
                />
              )}
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-1.5 text-sm text-parchment/60">{t('Who sees the cards')}</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={!open} className={pill(!open)} onClick={() => setOpen(false)}>
              {t('No one (face down)')}
            </button>
            <button type="button" aria-pressed={open} className={pill(open)} onClick={() => setOpen(true)}>
              {t('Everyone (face up)')}
            </button>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm text-parchment/60">{t('Who draws from it')}</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={!shared} className={pill(!shared)} onClick={() => setShared(false)}>
              {t('Only you')}
            </button>
            <button type="button" aria-pressed={shared} className={pill(shared)} onClick={() => setShared(true)}>
              {t('Everyone at the table')}
            </button>
          </div>
          {shared && (
            <p className="mt-2 text-xs text-parchment/50">
              {t('Everyone can also put cards in it. A card another player draws comes back to you when it goes to the graveyard, exile or library.')}
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  )
}

function PileCards({
  player,
  pile,
  looked,
  seated,
}: {
  player: TablePlayer
  pile: FieldPile
  looked: TableCard[] | null
  seated: boolean
}) {
  const t = useT()
  const { send, you } = useTable()
  const mine = player.id === you
  const [picked, setPicked] = useState<string | null>(null)
  const [gone, setGone] = useState<string[]>([])
  const cards = (pile.cards ?? looked)?.filter((c) => !gone.includes(c.id))
  const card = cards?.find((c) => c.id === picked) ?? null
  // O dono fechou o monte enquanto outro jogador olhava: a janela dele fecha junto
  const hidden = !pile.open && !mine
  useEffect(() => {
    if (hidden) close()
  }, [hidden])
  const take = (fn: (id: string) => void) => () => {
    if (!card) return
    fn(card.id)
    if (!pile.open) setGone((g) => [...g, card.id])
    setPicked(null)
  }
  const btn =
    'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm transition enabled:hover:border-gold enabled:hover:text-gold disabled:opacity-40'
  const to: [ZoneName, LucideIcon, string][] = [
    ['battlefield', Send, zoneLabel(t, 'battlefield')],
    ['graveyard', Tombstone, zoneLabel(t, 'graveyard')],
    ['exile', Ban, zoneLabel(t, 'exile')],
    ['library', BookOpen, t('Top of library')],
  ]
  return (
    <Modal
      title={`${pile.label || t('Pile')} · ${player.name}`}
      onClose={close}
      footer={
        seated && (mine || pile.shared) ? (
          <>
            <span className="mr-auto self-center text-sm text-parchment/60">{card ? card.name : t('Pick a card to take it.')}</span>
            <button
              disabled={!card}
              className={btn}
              onClick={take((id) => send({ type: 'pile_draw', owner: player.id, pile: pile.id, card: id }))}
            >
              <Hand className="h-4 w-4" aria-hidden />
              {zoneLabel(t, 'hand')}
            </button>
            {mine &&
              to.map(([zone, Icon, text]) => (
                <button key={zone} disabled={!card} className={btn} onClick={take((id) => send({ type: 'move', card: id, to: zone }))}>
                  <Icon className="h-4 w-4" aria-hidden />
                  {text}
                </button>
              ))}
          </>
        ) : undefined
      }
    >
      <div className="overflow-y-auto p-4">
        <p className="mb-3 text-xs text-parchment/50">{t('The first card is the one on top.')}</p>
        {!cards ? (
          <p className="text-sm text-parchment/50">{t('Loading…')}</p>
        ) : cards.length === 0 ? (
          <p className="text-sm text-parchment/40">{t('Empty.')}</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3">
            {cards.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === picked}
                onClick={() => setPicked(c.id === picked ? null : c.id)}
                className={`rounded-[6%] transition ${c.id === picked ? 'ring-3 ring-sky-400' : 'hover:ring-2 hover:ring-gold'}`}
              >
                <CardImg src={c.image} alt={c.name} className="aspect-[63/88] w-full rounded-[6%] object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
