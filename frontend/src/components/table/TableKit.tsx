import {
  ArrowDownFromLine,
  BookOpen,
  ArrowUpFromLine,
  Ban,
  Check,
  ChevronRight,
  CirclePlus,
  Coins,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  FlipVertical2,
  Hand,
  History,
  Highlighter,
  Layers,
  Link2,
  Lock,
  ListChecks,
  LockOpen,
  Repeat2,
  RotateCcw,
  RotateCw,
  Send,
  Shapes,
  SmilePlus,
  Sparkles,
  StickyNote,
  Swords,
  Unlink2,
  UserRoundCog,
  Vibrate,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import type {
  DrawTarget,
  EachAction,
  FieldCard,
  TableAction,
  TableCard,
  TablePlayer,
  ZoneName,
} from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { Hint } from './Hint'
import { RandomBottom, RandomTop, Tombstone } from '../../lib/icons'
import { cardImage } from '../../lib/cardImage'
import { isUploadedImage, reportImage } from '../../lib/moderation'
import { forgetCounter, rememberCounter, useSavedCounters } from '../../lib/savedCounters'
import { helperByName } from './helpers'
import { actLabel, costLabel, isSpell, ptText } from './cardActs'
import { useTypeFilter } from './typeFilter'
import { clearBackView, peekKey, toggleBackView, useBackView } from './backView'
import { openRulings } from '../../lib/rulings'
import { useTableSettings } from '../../lib/tableSettings'
import { LogoMark } from '../Logo'
import { CardText } from '../CardText'
import { sleeveLook, type SleeveOwner } from '../../lib/sleeves'
import {
  CARD_RATIO,
  COUNTER_KINDS,
  isField,
  ABILITY_KEYS,
  MARK_KEYS,
  SYMBOL_ICONS,
  symbolLabel,
  useTable,
  zoneLabel,
  type MenuTarget,
  counterLabel,
} from './tableUtils'
import { isDragging, startCardDrag, useDropTarget, type DragCard, type DropPoint } from './drag'
import { CardImg } from './CardImg'
import { ReactionPicker } from './ReactionPicker'
import { MySymbols } from './MySymbols'
import { parseSymbol } from '../../lib/mySymbols'
import { useAuth } from '../../lib/auth'
import { quoteCard } from '../../lib/tableTyping'
import { hasSinceBadge, toggleSinceBadge, useSinceBadge } from '../../lib/sinceBadges'

/** Submenu que passaria do fim da tela: sobe o que falta para caber (sem passar do topo), também quando cresce */
function keepOnScreen(el: HTMLElement | null) {
  if (!el) return
  const place = () => {
    el.style.top = ''
    const { top, bottom } = el.getBoundingClientRect()
    const over = Math.min(bottom - (window.innerHeight - 8), top - 8)
    if (over > 0) el.style.top = `${-over}px`
  }
  place()
  const ro = new ResizeObserver(place)
  ro.observe(el)
  return () => ro.disconnect()
}


/*
 * Peças da mesa virtual: carta, verso, prévia ampliada, menu da carta e visualizador de zona.
 * As ações vão pelo contexto (TableCtx) para não passar `send` por todos os componentes.
 */

/**
 * Botão só com ícone. O texto aparece num balão ao passar o mouse (e vai para leitores de tela).
 * `hotkey` aparece no balão.
 */
export function IconButton({
  icon: Icon,
  text,
  label,
  hotkey,
  fixedKey = false,
  onClick,
  disabled,
  active,
  tone = 'default',
  size = 'md',
  tipSide = 'top',
}: {
  /** Ícone, ou um texto curto no lugar dele (ex.: "d20") */
  icon?: LucideIcon
  text?: string
  label: string
  hotkey?: string
  /** A tecla não é dos atalhos da mesa (rever a partida): mostra como veio */
  fixedKey?: boolean
  onClick: () => void
  disabled?: boolean
  active?: boolean
  tone?: 'default' | 'gold' | 'danger'
  size?: 'sm' | 'md'
  tipSide?: 'top' | 'bottom' | 'right'
}) {
  const tones = {
    default: 'border-line text-parchment/80 enabled:hover:border-parchment/40 enabled:hover:bg-parchment/10',
    gold: 'border-gold/50 text-gold enabled:hover:bg-gold/15',
    danger: 'border-line text-parchment/70 enabled:hover:border-red-400/60 enabled:hover:text-red-300',
  }
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`group relative grid shrink-0 place-items-center rounded-md border transition disabled:opacity-35 ${
        size === 'sm' ? 'h-7 min-w-7' : 'h-8 min-w-8'
      } ${Icon ? '' : 'px-1.5 text-xs font-semibold'} ${active ? 'border-gold bg-gold/15 text-gold' : tones[tone]}`}
    >
      {Icon ? <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={2} aria-hidden /> : text}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-[70] rounded-md border border-line bg-black px-2 py-1 text-[0.7rem] whitespace-nowrap text-parchment opacity-0 shadow-lg transition-opacity delay-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${
          tipSide === 'right'
            ? 'top-1/2 left-full ml-2 -translate-y-1/2'
            : `left-1/2 -translate-x-1/2 ${tipSide === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`
        }`}
      >
        {label}
        {hotkey && (
          <kbd className="ml-1.5 rounded border border-line px-1 text-[0.6rem] text-parchment/60">{fixedKey ? hotkey : <Hint k={hotkey} />}</kbd>
        )}
      </span>
    </button>
  )
}

/** Uma carta visível. Se for sua, dá para arrastar; cartas do campo têm menu para todos. */
function CardViewBase({
  card,
  zone,
  mine,
  width,
  tapped = false,
  tax,
  onDoubleClick,
  menuOnClick = false,
  onHover,
  selected = false,
  className = '',
}: {
  card: TableCard | FieldCard
  zone: ZoneName
  tax?: number
  mine: boolean
  width: number
  tapped?: boolean
  onDoubleClick?: () => void
  menuOnClick?: boolean
  /** Prévia própria (janela de zona); sem isso, usa a prévia da mesa */
  onHover?: (card: TableCard | null) => void
  /** Faz parte da seleção (várias cartas) */
  selected?: boolean
  className?: string
}) {
  const t = useT()
  const { preview, openMenu, pickCard, toggleSelect, players, you } = useTable()
  const { showSince: sinceAll } = useTableSettings()
  const showSince = useSinceBadge(card.id) || sinceAll
  const field = isField(card) ? card : null
  const hidden = !card.image // virada para baixo e você não pode ver
  // Outra face da carta de duas faces só para você: L na mão e no grimório, Shift+L no campo (backView.ts)
  const peek =
    card.back && (zone === 'hand' || zone === 'library' || (field && !field.face_down)) ? peekKey(card.id, zone, field?.flipped) : undefined
  const back = useBackView(peek)
  // Carta do campo que sai da tela: a espiada acaba (se voltar, volta do lado que está na mesa)
  const onField = !!field
  useEffect(() => (onField && peek ? () => clearBackView(peek) : undefined), [onField, peek])
  // Sleeve do dono da carta (apoiador): no campo, o dono vem na carta; nas outras zonas, é sua
  const ownerId = field ? field.owner : mine ? you : null
  const look = sleeveLook(hidden ? players.find((p) => p.id === ownerId) : null)
  const menu = (e: MouseEvent) => {
    // Cartas do campo: menu para qualquer jogador. Nas outras zonas, só o dono.
    // Carta emprestada (pegou do grimório de outro jogador): só quem pegou mexe nela
    const lentToYou = card.lent === you
    if (!mine && !lentToYou && zone !== 'battlefield') return
    e.preventDefault()
    openMenu({ card, zone, tapped, tax, x: e.clientX, y: e.clientY })
  }
  const rotate =
    tapped && field?.inverted ? 'rotate-[270deg]' : tapped ? 'rotate-90' : field?.inverted ? 'rotate-180' : ''
  return (
    <div
      data-card-id={card.id}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={
        (mine || card.lent === you) && !field?.locked
          ? (e) =>
              // Alt+clique cita a carta no chat: não começa a arrastar
              !e.altKey &&
              startCardDrag(e, { id: card.id, from: zone, attach: card.attach ?? null, name: card.name }, () =>
                onHover ? onHover(null) : preview(null),
              )
          : undefined
      }
      onMouseEnter={(e) => {
        if (isDragging()) return
        if (onHover) onHover(card)
        else preview(hidden ? null : card, e.clientX, { card, zone, mine, tapped })
      }}
      onMouseLeave={() => (onHover ? onHover(null) : preview(null))}
      onContextMenu={menu}
      onClick={(e) => {
        // Alt+clique: cita esta cópia no chat (só carta à vista de todos: nada da mão, do grimório ou virada)
        if (e.altKey && !hidden && zone !== 'hand' && zone !== 'library' && zone !== 'facedown' && !field?.face_down) {
          e.preventDefault()
          e.stopPropagation()
          quoteCard({ id: card.id, name: card.name })
          return
        }
        if (pickCard(card.id, zone)) {
          e.stopPropagation()
          return
        }
        // Ctrl/Shift + clique: seleciona várias cartas do campo
        if (zone === 'battlefield' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
          e.stopPropagation()
          toggleSelect(card.id)
          return
        }
        if (menuOnClick) menu(e)
      }}
      onDoubleClick={onDoubleClick}
      style={{ width, height: width * CARD_RATIO }}
      className={`relative shrink-0 rounded-[6%] bg-surface select-none transition-transform duration-150 ${rotate} ${
        selected
          ? 'shadow-[0_0_0_3px_#38bdf8,0_0_14px_rgba(56,189,248,0.7)]'
          : field?.highlight
            ? 'shadow-[0_0_0_2px_#facc15,0_0_16px_rgba(250,204,21,0.65)]'
            : 'shadow-md shadow-black/50'
      } ${(mine || card.lent === you) && !field?.locked ? `cursor-grab active:cursor-grabbing ${zone === 'battlefield' ? 'touch-none' : ''}` : ''} ${className}`}
    >
      {hidden ? (
        <div
          style={look.style}
          className={`grid h-full w-full place-items-center overflow-hidden rounded-[6%] border ${look.className}`}
        >
          {look.logo && <LogoMark className="h-1/4 w-1/4 opacity-70" />}
        </div>
      ) : (
        <CardImg
          src={cardImage(back ? card.back : card.image, width)}
          alt={card.name}
          draggable={false}
          decoding="async"
          className={`h-full w-full rounded-[6%] object-cover ${field?.face_down ? 'opacity-45 grayscale' : ''}`}
        />
      )}
      {/* Espiando a outra face no campo: só você vê; para os outros a carta segue como está */}
      {back && field && (
        <span
          title={t('Other face, only you see it')}
          className="pointer-events-none absolute inset-0 grid place-items-start justify-end rounded-[6%] ring-2 ring-sky-300/80"
        >
          <span className="m-[4%] rounded-full bg-sky-950/90 p-0.5 text-sky-200 ring-1 ring-sky-300/80">
            <Eye className={width < 60 ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-label={t('Other face, only you see it')} />
          </span>
        </span>
      )}
      {field ? (
        <CardBadges card={field} tax={tax} small={width < 60} />
      ) : (
        (card.note || card.counters) && <PileBadges card={card} small={width < 60} />
      )}
      {showSince && !!card.since && zone !== 'hand' && !hidden && <SinceBadge turn={card.since} small={width < 60} />}
    </div>
  )
}

/**
 * Carta memorizada: a cada atualização da mesa só redesenha as cartas que mudaram de verdade
 * (com 4 jogadores são centenas de cartas na tela).
 */
const fieldKey = (c: TableCard | FieldCard) =>
  isField(c)
    ? JSON.stringify({ ...c, x: 0, y: 0 })
    : c.image + c.name + (c.counters ? JSON.stringify(c.counters) : '') + (c.note ?? '') + (c.since ?? '') + (c.lent ?? '')
export const CardView = memo(CardViewBase, (a, b) => {
  // Mesmo objeto (o delta do servidor preserva as cartas que não mudaram): só confere o resto
  if (a.card !== b.card && (a.card.id !== b.card.id || fieldKey(a.card) !== fieldKey(b.card))) return false
  if (a.zone !== b.zone || a.mine !== b.mine || a.width !== b.width || a.tapped !== b.tapped) return false
  if (a.tax !== b.tax || a.menuOnClick !== b.menuOnClick || a.className !== b.className) return false
  if (a.onHover !== b.onHover || a.selected !== b.selected) return false
  return (a.onDoubleClick === undefined) === (b.onDoubleClick === undefined)
})

/** Turno em que a carta chegou onde está (campo, cemitério, exílio), no canto de baixo à esquerda */
function SinceBadge({ turn, small }: { turn: number; small: boolean }) {
  const t = useT()
  return (
    <span
      title={t('Arrived here on turn {n}', { n: turn })}
      aria-label={t('Arrived here on turn {n}', { n: turn })}
      className={`pointer-events-none absolute bottom-[3%] left-[3%] rounded bg-ink/80 leading-none font-semibold text-parchment/75 ring-1 ring-parchment/25 ${
        small ? 'px-0.5 py-px text-[0.45rem]' : 'px-1 py-0.5 text-[0.55rem]'
      }`}
    >
      {t('T{n}', { n: turn })}
    </span>
  )
}

/** Marcadores, ficha, imposto, nota, símbolo e travas desenhados por cima da carta no campo. */
function CardBadges({ card, tax, small }: { card: FieldCard; tax?: number; small: boolean }) {
  const t = useT()
  const pill = `rounded bg-ink/90 font-bold leading-none ring-1 ring-gold/60 ${small ? 'px-0.5 py-px text-[0.5rem]' : 'px-1 py-0.5 text-[0.62rem]'}`
  const allCounters = Object.entries(card.counters)
  const loyalty = card.counters['Loyalty']
  const counters = allCounters.filter(([kind]) => kind !== 'Loyalty')
  const icon = small ? 'h-2.5 w-2.5' : 'h-3 w-3'
  return (
    <>
      {card.note && (
        <div
          title={card.note}
          className={`absolute inset-x-[4%] top-[4%] line-clamp-2 rounded bg-amber-200/95 text-center leading-tight font-semibold break-words text-ink shadow ${
            small ? 'px-0.5 text-[0.45rem]' : 'px-1 py-px text-[0.6rem]'
          }`}
        >
          {card.note}
        </div>
      )}
      {((card.token && !card.helper) || (card.commander && !!tax)) && (
        <div className={`absolute right-[4%] flex flex-col items-end gap-0.5 ${card.note ? 'top-[24%]' : 'top-[8%]'}`}>
          {card.token && !card.helper && <span className={pill}>{t('Token')}</span>}
          {card.commander && !!tax && <span className={`${pill} text-gold`}>{t('Tax +{n}', { n: tax * 2 })}</span>}
        </div>
      )}
      {/* Lealdade: só o número, no canto de baixo à direita (onde a carta imprime a lealdade) */}
      {loyalty !== undefined && (
        <span
          title={counterLabel(t, 'Loyalty')}
          className={`pointer-events-none absolute right-[3%] bottom-[3%] grid place-items-center rounded-full bg-ink/95 leading-none font-bold text-gold shadow shadow-black/70 ring-1 ring-gold/70 ${
            small ? 'h-3 min-w-3 px-0.5 text-[0.5rem]' : 'h-4 min-w-4 px-1 text-[0.65rem]'
          }`}
        >
          {loyalty}
        </span>
      )}
      {/* Canto de cima à esquerda: marcadores (pequenos) e travas */}
      {(counters.length > 0 || card.locked || card.face_down) && (
        <div
          className={`pointer-events-none absolute left-[4%] flex flex-col items-start gap-0.5 ${card.note ? 'top-[24%]' : 'top-[4%]'}`}
        >
          {counters.map(([kind, n]) => (
            <span
              key={kind}
              title={counterLabel(t, kind)}
              className={`rounded leading-none font-bold whitespace-nowrap shadow shadow-black/70 ring-1 ${
                small ? 'px-0.5 py-px text-[0.5rem]' : 'px-1 py-0.5 text-[0.62rem]'
              } ${
                kind === '+1/+1'
                  ? 'bg-emerald-950/95 text-emerald-200 ring-emerald-400/80'
                  : kind === '-1/-1'
                    ? 'bg-red-950/95 text-red-200 ring-red-400/80'
                    : 'bg-ink/95 text-gold ring-gold/60'
              }`}
            >
              {kind === '+1/+1' || kind === '-1/-1' ? `${kind[0]}${n}/${kind[0]}${n}` : `${counterLabel(t, kind)} ${n}`}
            </span>
          ))}
          {(card.locked || card.face_down) && (
            <div className="flex gap-0.5">
              {card.locked && (
                <span className={pill} title={t('Locked')}>
                  <Lock className={icon} aria-label={t('Locked')} />
                </span>
              )}
              {card.face_down && (
                <span className={pill} title={t('Face down')}>
                  <EyeOff className={icon} aria-label={t('Face down')} />
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {card.stats && <StatBox card={card} small={small} />}
      {/* Atração: os números acesos (rolar para visitar) */}
      {card.lights && !card.face_down && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[3%] flex justify-center">
          <span className="inline-flex gap-px rounded-full bg-ink/85 p-0.5 ring-1 ring-gold/50">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <span
                key={n}
                className={`grid place-items-center rounded-full font-bold ${small ? 'h-2 w-2 text-[0.35rem]' : 'h-3 w-3 text-[0.5rem]'} ${
                  card.lights!.includes(n) ? 'bg-gold text-ink' : 'text-parchment/30'
                }`}
              >
                {n}
              </span>
            ))}
          </span>
        </div>
      )}
    </>
  )
}

/** Marcadores e nota de uma carta do cemitério ou do exílio (o dono põe pelo menu da carta). */
function PileBadges({ card, small }: { card: TableCard; small: boolean }) {
  const t = useT()
  const counters = Object.entries(card.counters ?? {})
  return (
    <>
      {card.note && (
        <div
          title={card.note}
          className={`pointer-events-none absolute inset-x-[4%] top-[4%] line-clamp-2 rounded bg-amber-200/95 text-center leading-tight font-semibold break-words text-ink shadow ${
            small ? 'px-0.5 text-[0.45rem]' : 'px-1 py-px text-[0.6rem]'
          }`}
        >
          {card.note}
        </div>
      )}
      {counters.length > 0 && (
        <div
          className={`pointer-events-none absolute left-[4%] flex flex-col items-start gap-0.5 ${card.note ? 'top-[24%]' : 'top-[4%]'}`}
        >
          {counters.map(([kind, n]) => (
            <span
              key={kind}
              title={counterLabel(t, kind)}
              className={`rounded bg-ink/95 leading-none font-bold text-gold shadow shadow-black/70 ring-1 ring-gold/60 ${
                small ? 'px-0.5 py-px text-[0.5rem]' : 'px-1 py-0.5 text-[0.62rem]'
              }`}
            >
              {counterLabel(t, kind)} {n}
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Símbolos da carta do campo, pequenos e discretos, numa coluna ao lado dela (fora da carta,
 * para não cobrir a arte). `side` = de que lado da carta a coluna fica.
 */
export function SymbolStrip({
  symbols,
  small,
  side = 'right',
}: {
  symbols: string[]
  small: boolean
  side?: 'right' | 'left'
}) {
  const t = useT()
  if (!symbols.length) return null
  const perColumn = small ? 5 : 6
  return (
    <div
      // Muitos símbolos: quebra em mais colunas (grade que corre de cima para baixo), sem passar
      // da altura da carta
      style={{ gridTemplateRows: `repeat(${Math.min(symbols.length, perColumn)}, auto)` }}
      className={`pointer-events-auto absolute top-0 z-10 grid grid-flow-col gap-0.5 ${side === 'right' ? 'left-full ml-0.5' : 'right-full mr-0.5 [direction:rtl]'}`}
    >
      {symbols.map((key) => {
        const own = parseSymbol(key)
        if (own)
          return (
            <span
              key={key}
              title={own.name}
              role="img"
              aria-label={own.name}
              className={`grid place-items-center rounded-full bg-ink/85 leading-none ring-1 ring-gold/40 ${
                small ? 'h-3.5 w-3.5 text-[0.5rem]' : 'h-[1.1rem] w-[1.1rem] text-[0.7rem]'
              }`}
            >
              {own.emoji}
            </span>
          )
        const Icon = SYMBOL_ICONS[key]
        if (!Icon) return null
        return (
          <span
            key={key}
            title={symbolLabel(t, key)}
            className={`grid place-items-center rounded-full bg-ink/85 text-gold/90 ring-1 ring-gold/40 ${small ? 'h-3.5 w-3.5' : 'h-[1.1rem] w-[1.1rem]'}`}
          >
            <Icon className={small ? 'h-2 w-2' : 'h-2.5 w-2.5'} aria-label={symbolLabel(t, key)} />
          </span>
        )
      })}
    </div>
  )
}

/**
 * Força/resistência logo abaixo da caixa impressa (sem cobrir o texto). Clique soma 1, botão direito
 * tira 1 (só quem controla a carta; os outros só veem). Marcadores +1/+1 e -1/-1 já entram na conta.
 */
function StatBox({ card, small }: { card: FieldCard; small: boolean }) {
  const t = useT()
  const { send, you, selected } = useTable()
  // Várias cartas selecionadas e o clique numa delas: a força/resistência muda em todas
  const bump = (which: 'p' | 't', delta: 1 | -1) => {
    const group = selected()
    if (group.length > 1 && group.includes(card.id))
      send({ type: 'each', cards: group, action: { type: 'stat', which, delta } })
    else send({ type: 'stat', card: card.id, which, delta })
  }
  const canEdit = (card.controller ?? card.owner) === you
  const stats = card.stats!
  const mod = (card.counters['+1/+1'] ?? 0) - (card.counters['-1/-1'] ?? 0)
  const shown = { p: stats.p + mod, t: stats.t + mod }
  const tone = (which: 'p' | 't') => {
    const base = card.base?.[which]
    if (base === undefined) return ''
    return shown[which] > base ? 'text-emerald-300' : shown[which] < base ? 'text-red-300' : ''
  }
  const part = (which: 'p' | 't') => {
    const label = which === 'p' ? t('Power') : t('Toughness')
    if (!canEdit)
      return (
        <span aria-label={label} className={`px-0.5 ${tone(which)}`}>
          {shown[which]}
        </span>
      )
    return (
      <button
        type="button"
        title={t('{stat}: click +1, right-click −1', { stat: label })}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation()
          bump(which, 1)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          bump(which, -1)
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className={`rounded px-0.5 hover:bg-gold/30 ${tone(which)}`}
      >
        {shown[which]}
      </button>
    )
  }
  // Atalho "+N/+N até o fim do turno": borda azul e o quanto no título (volta no próximo turno)
  const eot = card.eot ? t('{pt} until end of turn', { pt: ptText(card.eot.p, card.eot.t) }) : undefined
  return (
    <div
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      title={eot}
      className={`font-display absolute top-[95%] right-[3%] z-10 flex items-center rounded-md bg-ink/95 leading-none text-parchment ring-1 ${
        eot ? 'ring-sky-300' : 'ring-gold/70'
      } ${small ? 'px-0.5 py-px text-[0.55rem]' : 'px-0.5 py-px text-[0.72rem]'}`}
    >
      {part('p')}
      <span className="text-parchment/50">/</span>
      {part('t')}
    </div>
  )
}


/**
 * Verso de carta (grimório e pilha virada): não usamos o verso oficial, só a marca do site. Apoiador
 * escolhe a cor do sleeve; Fundador, também imagem e foil (lib/sleeves.ts).
 */
export function CardBack({
  width,
  sleeve,
  className = '',
}: {
  width: number
  sleeve?: SleeveOwner | null
  className?: string
}) {
  const look = sleeveLook(sleeve)
  return (
    <div
      style={{ width, height: width * CARD_RATIO, ...look.style }}
      className={`grid shrink-0 place-items-center overflow-hidden rounded-[6%] border ${look.className} ${className}`}
    >
      {look.logo && <LogoMark className="h-1/4 w-1/4 opacity-70" />}
    </div>
  )
}

/** Carta ampliada ao passar o mouse: aparece do lado oposto ao cursor. */
export function CardPreviewPanel({ card, side }: { card: TableCard | null; side: 'left' | 'right' }) {
  const t = useT()
  const { previewEnabled, previewWidth, previewSide, previewText, reduceMotion, chatSide } = useTableSettings()
  const field = card && isField(card) ? card : null
  // Carta mostrando a outra face só para você (L na mão, Shift+L no campo): a prévia também mostra
  const back = useBackView(
    !card?.back || field?.face_down ? undefined : field ? peekKey(card.id, 'battlefield', field.flipped) : card.id,
  )
  if (!card?.image || !previewEnabled) return null
  const where = previewSide === 'auto' ? side : previewSide
  // Nome original e texto oficial embaixo (fichas e cartas de ajuda não: o nome delas não é de carta)
  const text = previewText && !field?.token && !field?.helper && !!card.name
  return (
    <div
      // Nunca maior que a altura da tela (com o texto da carta, a imagem cede espaço para ele)
      style={{ width: `min(${previewWidth}px, calc((100dvh - ${text ? '19rem' : '8rem'}) / 1.4))` }}
      className={`pointer-events-none fixed top-24 z-[45] hidden lg:block ${reduceMotion ? '' : 'animate-[fade-in_0.12s_ease-out]'} ${
        where === 'left' ? (chatSide === 'left' ? 'left-[21.5rem]' : 'left-6') : chatSide === 'left' ? 'right-6' : 'right-[19rem]'
      }`}
    >
      <div className="relative">
        <CardImg src={back ? card.back : card.image} alt={card.name} className="w-full rounded-[4.5%] shadow-2xl shadow-black/80" />
        {/* Como a carta está no campo: marcadores e força/resistência atuais */}
        {field && <PreviewBadges card={field} />}
      </div>
      {/* Espaço para a força/resistência, que fica logo abaixo da carta */}
      {field?.stats && <div className="h-5" />}
      {field && <PreviewStatus card={field} />}
      {!field && card.back && (
        <p className="mx-auto mt-2 w-fit rounded-md bg-ink/95 px-2 py-1 text-center text-xs text-parchment/80 ring-1 ring-line">
          <kbd className="rounded border border-line bg-ink px-1 font-mono text-[0.65rem]"><Hint k="L" /></kbd>{' '}
          {back ? t('Showing the back (only you see it)') : t('Two faces: see the back')}
        </p>
      )}
      {field && card.back && !field.face_down && (
        <p
          className={`mx-auto mt-2 w-fit rounded-md bg-ink/95 px-2 py-1 text-center text-xs ring-1 ${
            back ? 'text-sky-200 ring-sky-300/70' : 'text-parchment/80 ring-line'
          }`}
        >
          <kbd className="rounded border border-line bg-ink px-1 font-mono text-[0.65rem]"><Hint k="Shift L" /></kbd>{' '}
          {back ? t('Other face, only you see it (on the table it has not turned)') : t('Peek at the other face (only you)')}
        </p>
      )}
      {field?.note && (
        <p className="mt-2 rounded-md bg-amber-200 px-3 py-2 text-sm font-semibold break-words text-ink shadow-lg">
          {field.note}
        </p>
      )}
      {text && <CardText name={card.name} back={field ? field.flipped !== back : back} className="mt-2" />}
      {text && (
        <p className="mt-1.5 text-center text-[0.7rem] text-parchment/50">
          <kbd className="rounded border border-line bg-ink px-1 font-mono text-[0.6rem]"><Hint k="Q" /></kbd> {t('Official rulings')}
        </p>
      )}
    </div>
  )
}

/** Marcadores (canto de cima) e força/resistência atual (logo abaixo da caixa impressa) na carta ampliada. */
function PreviewBadges({ card }: { card: FieldCard }) {
  const t = useT()
  const counters = Object.entries(card.counters)
  const mod = (card.counters['+1/+1'] ?? 0) - (card.counters['-1/-1'] ?? 0)
  const shown = card.stats ? { p: card.stats.p + mod, t: card.stats.t + mod } : null
  const tone = (which: 'p' | 't') => {
    const base = card.base?.[which]
    if (base === undefined || !shown) return ''
    return shown[which] > base ? 'text-emerald-300' : shown[which] < base ? 'text-red-300' : ''
  }
  return (
    <>
      {counters.length > 0 && (
        <div className="absolute top-[12%] left-[6%] flex flex-col items-start gap-1">
          {counters.map(([kind, n]) => (
            <span
              key={kind}
              className={`rounded-md px-2 py-1 text-base leading-none font-bold shadow-lg shadow-black/70 ring-2 ${
                kind === '+1/+1'
                  ? 'bg-emerald-950/95 text-emerald-200 ring-emerald-400'
                  : kind === '-1/-1'
                    ? 'bg-red-950/95 text-red-200 ring-red-400'
                    : 'bg-ink/95 text-gold ring-gold/70'
              }`}
            >
              {kind === '+1/+1' || kind === '-1/-1' ? `${kind[0]}${n}/${kind[0]}${n}` : `${counterLabel(t, kind)} ${n}`}
            </span>
          ))}
        </div>
      )}
      {shown && (
        <span className="font-display absolute top-[95.5%] right-[4%] rounded-lg bg-ink/95 px-2.5 py-1 text-2xl leading-none text-parchment shadow-lg shadow-black/70 ring-2 ring-gold/80">
          <span className={tone('p')}>{shown.p}</span>
          <span className="text-parchment/50">/</span>
          <span className={tone('t')}>{shown.t}</span>
        </span>
      )}
    </>
  )
}

/** Situação da carta no campo, embaixo da carta ampliada: virada, símbolos, travada... */
function PreviewStatus({ card }: { card: FieldCard }) {
  const t = useT()
  const { players } = useTable()
  const tags: { key: string; label: string; Icon?: LucideIcon }[] = []
  if (card.tapped) tags.push({ key: 'tapped', label: t('Tapped'), Icon: RotateCw })
  if (card.face_down) tags.push({ key: 'down', label: t('Face down'), Icon: EyeOff })
  if (card.inverted) tags.push({ key: 'inv', label: t('Inverted'), Icon: FlipVertical2 })
  if (card.locked) tags.push({ key: 'lock', label: t('Locked'), Icon: Lock })
  if (card.highlight) tags.push({ key: 'hl', label: t('Highlighted'), Icon: Highlighter })
  if (card.controller && card.controller !== card.owner) {
    const name = players.find((p) => p.id === card.controller)?.name ?? '?'
    tags.push({ key: 'ctrl', label: t('Controlled by {name}', { name }), Icon: UserRoundCog })
  }
  if (card.token && !card.helper) tags.push({ key: 'token', label: t('Token') })
  for (const key of card.symbols) {
    const own = parseSymbol(key)
    tags.push({ key: `s-${key}`, label: own ? `${own.emoji} ${own.name}` : symbolLabel(t, key), Icon: SYMBOL_ICONS[key] })
  }
  if (!tags.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {tags.map(({ key, label, Icon }) => (
        <span
          key={key}
          className="inline-flex items-center gap-1 rounded-full bg-ink/95 px-2 py-0.5 text-xs font-semibold text-gold shadow ring-1 ring-gold/50"
        >
          {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
          {label}
        </span>
      ))}
    </div>
  )
}

/**
 * Quantidade de um marcador que dá para digitar (ex.: 7): vale ao apertar Enter ou sair do campo.
 */
function CountInput({ value, label, onCommit }: { value: number; label: string; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    // o valor mudou por fora (clique em +/−, outro jogador): acompanha
    setSeen(value)
    setText(String(value))
  }
  const commit = () => {
    const n = Math.max(0, Math.min(999, Math.trunc(Number(text)) || 0))
    setText(String(n))
    if (n !== value) onCommit(n)
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={999}
      value={text}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        }
      }}
      className="w-10 rounded border border-line bg-ink py-0.5 text-center text-xs [appearance:textfield] focus:border-gold focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
    />
  )
}

/**
 * Marcadores do menu: o da carta de ajuda (Rad, Energy...) primeiro, depois os comuns e, por fim,
 * os de nome próprio que a carta já tem (somem da lista quando chegam a 0).
 */
const counterKinds = (card: FieldCard): string[] => {
  const own = helperByName(card.name)?.counter
  const base: string[] = own ? [own, ...COUNTER_KINDS] : [...COUNTER_KINDS]
  return [...base, ...Object.keys(card.counters).filter((k) => !base.includes(k))]
}

type Sub = 'counters' | 'symbol' | 'send' | 'control' | 'note' | 'react' | null

/**
 * Menu da carta (botão direito, ou clique na mão). No campo vale para qualquer carta, sua ou de
 * um oponente: atalhos em ícones no topo, e a lista com submenus (marcadores, símbolo, enviar
 * para, dar o controle). Nas outras zonas: revelar e mover.
 */
/** Atalhos que o texto da carta permite (buscar terreno, criar fichas...): um clique, o servidor faz */
function ShortcutRows({ card, row, onDone }: { card: TableCard; row: string; onDone: () => void }) {
  const t = useT()
  const { cardAction } = useTable()
  const acts = card.acts ?? []
  if (!acts.length) return null
  return (
    <div className="border-b border-line py-1">
      <p className="px-3 pt-0.5 pb-1 text-[0.65rem] font-semibold tracking-wide text-gold/80 uppercase">
        {t('Card shortcuts')}
      </p>
      {acts.map((act, i) => {
        const cost = costLabel(t, act)
        return (
          <button
            key={i}
            role="menuitem"
            onClick={() => {
              cardAction(card, i)
              onDone()
            }}
            className={`${row} items-start`}
          >
            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-gold/70" aria-hidden />
            <span className="min-w-0">
              <span className="block leading-snug">{actLabel(t, act)}</span>
              {cost && <span className="block text-[0.65rem] text-parchment/45">{cost}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Marcadores sugeridos nas pilhas: suspender (tempo), Myra e outros que vivem no exílio */
const PILE_COUNTERS = ['Time', 'Silver'] as const

/**
 * Marcadores e nota numa carta do seu cemitério ou exílio (suspender, "exilada por Myra"...). Todos
 * veem; somem quando a carta sai da pilha.
 */
function PileMarks({ card, onClose }: { card: TableCard; onClose: () => void }) {
  const t = useT()
  const { send } = useTable()
  const [note, setNote] = useState(card.note ?? '')
  const [custom, setCustom] = useState('')
  const counters = card.counters ?? {}
  const kinds = [...Object.keys(counters), ...PILE_COUNTERS.filter((k) => !(k in counters))]
  const add = (kind: string, delta: number) => send({ type: 'zone_counter', card: card.id, kind, delta })
  const btn = 'h-6 w-6 shrink-0 rounded border border-line hover:border-gold hover:text-gold'
  return (
    <div className="border-t border-line px-3 pt-1.5 pb-2">
      <p className="pb-1 text-[0.65rem] font-semibold tracking-wide text-gold/80 uppercase">{t('Counters and note')}</p>
      {kinds.map((kind) => (
        <div key={kind} className="flex items-center gap-2 py-0.5">
          <span className="flex-1 truncate" title={counterLabel(t, kind)}>
            {counterLabel(t, kind)}
          </span>
          <button
            aria-label={t('Remove {kind} counter', { kind: counterLabel(t, kind) })}
            disabled={!counters[kind]}
            onClick={() => add(kind, -1)}
            className={`${btn} disabled:opacity-30`}
          >
            −
          </button>
          <CountInput
            value={counters[kind] ?? 0}
            label={counterLabel(t, kind)}
            onCommit={(n) => add(kind, n - (counters[kind] ?? 0))}
          />
          <button
            aria-label={t('Add {kind} counter', { kind: counterLabel(t, kind) })}
            onClick={() => add(kind, 1)}
            className={btn}
          >
            +
          </button>
        </div>
      ))}
      <form
        className="flex items-center gap-1.5 pt-1"
        onSubmit={(e) => {
          e.preventDefault()
          const kind = custom.trim()
          if (kind) add(kind, 1)
          setCustom('')
        }}
      >
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value.slice(0, 16))}
          placeholder={t('Other counter…')}
          aria-label={t('Other counter…')}
          className="min-w-0 flex-1 rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
        />
        <button className={btn}>+</button>
      </form>
      <form
        className="flex items-center gap-1.5 pt-2"
        onSubmit={(e) => {
          e.preventDefault()
          send({ type: 'zone_note', card: card.id, text: note })
          onClose()
        }}
      >
        <StickyNote className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
        <input
          value={note}
          maxLength={120}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('Note on the card')}
          aria-label={t('Note on the card')}
          className="min-w-0 flex-1 rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
        />
        <button className="rounded border border-gold/50 px-2 py-1 text-xs text-gold hover:bg-gold/15">{t('Save')}</button>
      </form>
    </div>
  )
}

export function CardMenu({
  target,
  onClose,
  selection = [],
}: {
  target: MenuTarget
  onClose: () => void
  /** Cartas selecionadas: com o menu aberto numa delas, as ações valem para todas */
  selection?: string[]
}) {
  const t = useT()
  const { send, players, startPick, you, react } = useTable()
  const { showSince: sinceAll, handCosts, showReactions } = useTableSettings()
  const [sub, setSub] = useState<Sub>(null)
  const [symbolEdit, setSymbolEdit] = useState(false)
  const { user } = useAuth()
  const [cloneN, setCloneN] = useState(1)
  // A nota fica aberta mesmo passando o mouse por outras linhas (e já abre pelo atalho N)
  const [noteOpen, setNoteOpen] = useState(target.sub === 'note')
  const [note, setNote] = useState(() => (isField(target.card) ? (target.card.note ?? '') : ''))
  const [custom, setCustom] = useState('')
  const [customN, setCustomN] = useState(1)
  const saved = useSavedCounters()
  const boxRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ top: number; max?: number } | null>(null)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    // offsetHeight: sem contar os submenus abertos ao lado (com rolagem, a altura do conteúdo)
    const h = el.style.maxHeight ? el.scrollHeight : el.offsetHeight
    const room = window.innerHeight - 16
    const next = h > room ? { top: 8, max: room } : { top: Math.max(8, Math.min(target.y, window.innerHeight - h - 8)) }
    setFit((cur) => (cur && cur.top === next.top && cur.max === next.max ? cur : next))
  }, [target.x, target.y, target.card.id, noteOpen])
  useEffect(() => {
    const close = () => onClose()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    // pointerdown (e não click): o clique que abriu o menu já passou e não o fecha na mesma hora
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])

  const { card, zone } = target
  const field = zone === 'battlefield' && isField(card) ? card : null
  const id = card.id
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  // Várias cartas selecionadas e o menu aberto numa delas: as ações valem para todas
  const group = field && selection.length > 1 && selection.includes(id) ? selection : null
  const act = (action: EachAction) =>
    send(group ? { type: 'each', cards: group, action } : ({ ...action, card: id } as TableAction))
  const move = (to: ZoneName, position?: 'top' | 'bottom', random?: boolean) =>
    send(group ? { type: 'move_many', cards: group, to, position, random } : { type: 'move', card: id, to, position })

  // Mantém o menu (e os submenus) dentro da tela
  const width = 308 // cabe a fileira de 9 ícones do campo
  const left = Math.max(8, Math.min(target.x, window.innerWidth - width - 8))
  const flyLeft = left + width * 2 + 16 > window.innerWidth
  const pile = zone === 'graveyard' || zone === 'exile'
  const guess = Math.max(
    8,
    Math.min(target.y, window.innerHeight - (field ? 560 : pile ? 560 : 340) - (card.acts?.length ?? 0) * 44),
  )
  // Depois de desenhar, a altura de verdade: o menu sobe até caber; mais alto que a tela, rola por dentro
  const top = fit?.top ?? guess
  const fitStyle = fit?.max ? { maxHeight: fit.max, overflowY: 'auto' as const } : undefined
  const shell = 'fixed z-50 rounded-lg border border-line bg-surface py-1 text-sm shadow-2xl shadow-black/70'
  const row = 'flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-parchment/10 hover:text-gold'
  const kbd = 'ml-auto rounded border border-line px-1 text-[0.6rem] leading-4 text-parchment/50'
  const header = (
    <p className="truncate border-b border-line px-3 pt-1 pb-1.5 text-xs font-semibold text-parchment/60">
      {card.name || t('Face-down card')}
      {group && <span className="ml-1.5 font-normal text-sky-300">· {t('{n} selected', { n: group.length })}</span>}
    </p>
  )
  const stop = {
    onClick: (e: MouseEvent) => e.stopPropagation(),
    onPointerDown: (e: MouseEvent) => e.stopPropagation(),
  }

  // Destinos ao mover: no campo a carta vai para as zonas do dono
  const destinations: [string, LucideIcon, () => void][] = [
    [zoneLabel(t, 'hand'), Hand, () => move('hand')],
    [zoneLabel(t, 'graveyard'), Tombstone, () => move('graveyard')],
    [zoneLabel(t, 'exile'), Ban, () => move('exile')],
    [t('Top of library'), ArrowUpFromLine, () => move('library', 'top')],
    [t('Bottom of library'), ArrowDownFromLine, () => move('library', 'bottom')],
    ...(group
      ? ([
          [t('Top of library (random order)'), RandomTop, () => move('library', 'top', true)],
          [t('Bottom of library (random order)'), RandomBottom, () => move('library', 'bottom', true)],
        ] as [string, LucideIcon, () => void][])
      : []),
    [zoneLabel(t, 'facedown'), Layers, () => move('facedown')],
  ]

  // Carta do exílio de outro jogador que ele te deixou pegar do grimório: você só pode jogá-la
  if (!field && card.lent === you && zone === 'exile') {
    return (
      <div ref={boxRef} role="menu" style={{ left, top, width, ...fitStyle }} {...stop} className={shell}>
        {header}
        <button role="menuitem" onClick={run(() => move('battlefield'))} className={row}>
          <Send className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
          {t('Play it (to your battlefield)')}
        </button>
      </div>
    )
  }

  if (!field) {
    const options: [string, LucideIcon, () => void][] = [
      ...(zone === 'hand' && card.cost && handCosts
        ? ([[t('Pay the cost ({cost})', { cost: card.cost }), Coins, () => send({ type: 'pay', card: id })]] as [
            string,
            LucideIcon,
            () => void,
          ][])
        : []),
      ...((zone === 'hand' || zone === 'library') && card.back
        ? ([[t('See the other face (only you)'), Repeat2, () => toggleBackView(peekKey(id, zone))]] as [string, LucideIcon, () => void][])
        : []),
      ...(zone !== 'library' && zone !== 'facedown'
        ? ([[t('Cast (put on the stack)'), Layers, () => send({ type: 'cast', card: id })]] as [string, LucideIcon, () => void][])
        : []),
      ...(zone !== 'revealed'
        ? ([[t('Reveal to everyone'), Sparkles, () => send({ type: 'reveal', card: id })]] as [string, LucideIcon, () => void][])
        : []),
      ...(zone !== 'battlefield'
        ? ([
            [
              zoneLabel(t, 'battlefield'),
              Send,
              () => {
                move('battlefield')
                // Equipamento/aura: já pede a carta onde prender
                if (card.attach) startPick('attach', card)
              },
            ],
          ] as [string, LucideIcon, () => void][])
        : []),
      ...destinations.filter(([label]) => label !== zoneLabel(t, zone)),
      ...(card.name ? ([[t('Official rulings'), BookOpen, () => openRulings(card.name)]] as [string, LucideIcon, () => void][]) : []),
      // Selo do turno só nesta carta (com o selo desligado para todas nas configurações)
      ...(zone !== 'hand' && card.since && card.image && !sinceAll
        ? ([[hasSinceBadge(id) ? t('Hide the turn it arrived') : t('Show the turn it arrived'), History, () => toggleSinceBadge(id)]] as [
            string,
            LucideIcon,
            () => void,
          ][])
        : []),
    ]
    return (
      <div ref={boxRef} role="menu" style={{ left, top, width, ...fitStyle }} {...stop} className={shell}>
        {header}
        {/* Mágica na mão, no cemitério ou no exílio (flashback, foretell...): os atalhos dela (ao usar o
            último, ela vai para o cemitério) */}
        {(zone === 'hand' || zone === 'graveyard' || zone === 'exile') && isSpell(card) && (
          <ShortcutRows card={card} row={row} onDone={onClose} />
        )}
        {options.map(([label, Icon, fn]) => (
          <button key={label} role="menuitem" onClick={run(fn)} className={row}>
            <Icon className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
            {label}
          </button>
        ))}
        {pile && <PileMarks card={card} onClose={onClose} />}
      </div>
    )
  }

  // ---- campo ----
  const controller = field.controller ?? field.owner
  // Marcadores e força/resistência: só quem controla a carta muda
  const canEdit = controller === you
  const subPanel = (key: Exclude<Sub, null | 'note'>, children: ReactNode) =>
    sub === key && (
      <div
        ref={keepOnScreen}
        role="menu"
        className={`absolute top-0 z-10 min-w-48 rounded-lg border border-line bg-surface py-1 shadow-2xl shadow-black/70 ${
          flyLeft ? 'right-full mr-1' : 'left-full ml-1'
        }`}
      >
        {children}
      </div>
    )
  const item = (label: string, Icon: LucideIcon, fn: () => void, hotkey?: string) => (
    <button key={label} role="menuitem" onClick={run(fn)} onMouseEnter={() => setSub(null)} className={row}>
      <Icon className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
      <span className="truncate">{label}</span>
      {hotkey && <kbd className={kbd}><Hint k={hotkey} /></kbd>}
    </button>
  )
  const opener = (key: Exclude<Sub, null>, label: string, Icon: LucideIcon, panel?: ReactNode) => (
    <div className="relative" onMouseEnter={() => key !== 'note' && setSub(key)}>
      <button
        role="menuitem"
        aria-haspopup={key !== 'note'}
        aria-expanded={sub === key}
        onClick={() => (key === 'note' ? setNoteOpen(!noteOpen) : setSub(sub === key ? null : key))}
        className={`${row} ${sub === key ? 'bg-parchment/10 text-gold' : ''}`}
      >
        <Icon className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
        <span className="truncate">{label}</span>
        {key !== 'note' && <ChevronRight className="ml-auto h-3.5 w-3.5 text-parchment/40" aria-hidden />}
      </button>
      {panel}
    </div>
  )

  return (
    <div ref={boxRef} role="menu" style={{ left, top, width, ...fitStyle }} {...stop} className={shell}>
      {header}
      {/* Ações rápidas em ícones */}
      <div className="flex items-center justify-between gap-1 border-b border-line px-2 py-1.5">
        <IconButton
          size="sm"
          icon={field.tapped ? RotateCcw : RotateCw}
          label={field.tapped ? t('Untap') : t('Tap')}
          hotkey={t('Space')}
          tipSide="bottom"
          onClick={run(() =>
            send(group ? { type: 'tap_many', cards: group, tapped: !field.tapped } : { type: 'tap', card: id }),
          )}
        />
        <IconButton
          size="sm"
          icon={FlipVertical2}
          label={field.inverted ? t('Turn right side up') : t('Invert')}
          hotkey="I"
          active={field.inverted}
          tipSide="bottom"
          onClick={run(() => act({ type: 'invert' }))}
        />
        <IconButton
          size="sm"
          icon={field.locked ? Lock : LockOpen}
          label={field.locked ? t('Unlock position') : t('Lock position')}
          active={field.locked}
          tipSide="bottom"
          onClick={run(() => act({ type: 'lock' }))}
        />
        <IconButton
          size="sm"
          icon={Vibrate}
          label={t('Shake (call attention)')}
          hotkey="H"
          tipSide="bottom"
          onClick={run(() => act({ type: 'shake' }))}
        />
        <IconButton
          size="sm"
          icon={Highlighter}
          label={field.highlight ? t('Remove highlight') : t('Highlight card')}
          hotkey="Shift+H"
          active={field.highlight}
          tipSide="bottom"
          onClick={run(() => act({ type: 'highlight' }))}
        />
        {/* Ações curtas também em ícone (o menu ficava mais alto que a tela) */}
        <IconButton
          size="sm"
          icon={EyeOff}
          label={field.face_down ? t('Turn face up') : t('Turn face down')}
          hotkey="J"
          active={field.face_down}
          tipSide="bottom"
          onClick={run(() => act({ type: 'face_down' }))}
        />
        {!field.helper && (
          <IconButton
            size="sm"
            icon={Zap}
            label={t('Put an ability on the stack')}
            hotkey="Shift+Space"
            tipSide="bottom"
            onClick={run(() => send({ type: 'ability', card: id, text: '' }))}
          />
        )}
        <IconButton
          size="sm"
          icon={Crosshair}
          label={group ? t('Target with {n} cards…', { n: group.length }) : t('Target…')}
          hotkey="O"
          tipSide="bottom"
          onClick={run(() => startPick('target', card))}
        />
        {card.name && !field.token && !field.helper && (
          <IconButton
            size="sm"
            icon={BookOpen}
            label={t('Official rulings')}
            hotkey="Q"
            tipSide="bottom"
            onClick={run(() => openRulings(card.name))}
          />
        )}
      </div>

      {canEdit && !field.face_down && <ShortcutRows card={field} row={row} onDone={onClose} />}
      <div className="py-1">
        {canEdit &&
          opener(
            'counters',
            t('Counters'),
            CirclePlus,
            subPanel(
              'counters',
              <>
                {counterKinds(field).map((kind) => (
                  <div key={kind} className="flex items-center gap-2 px-3 py-1">
                    <span className="flex-1 truncate whitespace-nowrap" title={counterLabel(t, kind)}>
                      {counterLabel(t, kind)}
                    </span>
                    <button
                      aria-label={t('Remove {kind} counter', { kind: counterLabel(t, kind) })}
                      onClick={() => act({ type: 'counter', kind, delta: -1 })}
                      className="h-6 w-6 rounded border border-line hover:border-gold hover:text-gold"
                    >
                      −
                    </button>
                    <CountInput
                      value={field.counters[kind] ?? 0}
                      label={counterLabel(t, kind)}
                      onCommit={(n) =>
                        act({ type: 'counter', kind, delta: n - (field.counters[kind] ?? 0) })
                      }
                    />
                    <button
                      aria-label={t('Add {kind} counter', { kind: counterLabel(t, kind) })}
                      onClick={() => act({ type: 'counter', kind, delta: 1 })}
                      className="h-6 w-6 rounded border border-line hover:border-gold hover:text-gold"
                    >
                      +
                    </button>
                  </div>
                ))}
                <form
                  className="flex items-center gap-1.5 border-t border-line px-3 pt-2 pb-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const kind = custom.trim()
                    if (kind && customN > 0) {
                      act({ type: 'counter', kind, delta: customN })
                      rememberCounter(kind)
                    }
                    setCustom('')
                    setCustomN(1)
                  }}
                >
                  <input
                    value={custom}
                    onChange={(e) => setCustom(e.target.value.slice(0, 16))}
                    placeholder={t('Other counter…')}
                    aria-label={t('Other counter…')}
                    className="min-w-0 flex-1 rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
                  />
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={customN}
                    onChange={(e) => setCustomN(Math.max(1, Math.min(999, Math.trunc(Number(e.target.value)) || 1)))}
                    aria-label={t('How many')}
                    className="w-11 rounded border border-line bg-ink px-1 py-1 text-center text-xs focus:border-gold focus:outline-none"
                  />
                  <button className="h-6 w-6 rounded border border-line hover:border-gold hover:text-gold">+</button>
                </form>
                {/* Marcadores de nome próprio já usados: um clique põe +1 nesta carta */}
                {saved.filter((k) => !(k in field.counters)).length > 0 && (
                  <div className="flex flex-wrap gap-1 px-3 pt-1 pb-2">
                    {saved
                      .filter((k) => !(k in field.counters))
                      .map((k) => (
                        <span
                          key={k}
                          className="inline-flex items-center overflow-hidden rounded-full border border-line text-[0.7rem]"
                        >
                          <button
                            onClick={() => act({ type: 'counter', kind: k, delta: 1 })}
                            title={t('Add {kind} counter', { kind: k })}
                            className="py-0.5 pr-1 pl-2 hover:text-gold"
                          >
                            + {k}
                          </button>
                          <button
                            onClick={() => forgetCounter(k)}
                            aria-label={t('Forget “{kind}”', { kind: k })}
                            title={t('Forget “{kind}”', { kind: k })}
                            className="px-1.5 py-0.5 text-parchment/40 hover:text-red-300"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                  </div>
                )}
              </>,
            ),
          )}
        {canEdit &&
          item(field.stats ? t('Remove power/toughness counter') : t('Add power/toughness counter'), Swords, () =>
            act({ type: 'toggle_stats' }),
          )}
        {opener('note', field.note ? t('Edit note') : t('Add note'), StickyNote)}
        {noteOpen && (
          <form
            className="flex items-center gap-1.5 px-3 pb-2"
            onSubmit={(e) => {
              e.preventDefault()
              act({ type: 'note', text: note })
              onClose()
            }}
          >
            <input
              autoFocus
              value={note}
              maxLength={120}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('Note on the card')}
              aria-label={t('Note on the card')}
              className="min-w-0 flex-1 rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
            />
            <button className="rounded border border-gold/50 px-2 py-1 text-xs text-gold hover:bg-gold/15">
              {t('Save')}
            </button>
          </form>
        )}
        {opener(
          'symbol',
          t('Add symbol'),
          Shapes,
          subPanel(
            'symbol',
            <div className="w-[13.5rem] p-2">
              {user && (
                <MySymbols
                  active={field.symbols}
                  onPick={(key) => act({ type: 'symbol', symbol: key })}
                  editing={symbolEdit}
                  onEditing={setSymbolEdit}
                />
              )}
              {!symbolEdit &&
                (
                [
                  [t('Marks'), MARK_KEYS],
                  [t('Abilities'), ABILITY_KEYS],
                ] as const
              ).map(([title, keys]) => (
                <div key={title} className="mb-2">
                  <p className="mb-1 text-[0.65rem] tracking-wide text-parchment/40 uppercase">{title}</p>
                  <div className="grid grid-cols-6 gap-1">
                    {keys.map((key) => (
                      <IconButton
                        key={key}
                        size="sm"
                        icon={SYMBOL_ICONS[key]}
                        label={symbolLabel(t, key)}
                        active={field.symbols.includes(key)}
                        onClick={() => act({ type: 'symbol', symbol: key })}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {!symbolEdit && field.symbols.length > 0 && (
                <button
                  onClick={run(() => act({ type: 'symbol', symbol: null }))}
                  className="w-full rounded border border-line py-1 text-xs text-parchment/70 hover:text-gold"
                >
                  {t('Remove all symbols')}
                </button>
              )}
            </div>,
          ),
        )}
        {opener(
          'send',
          t('Send to'),
          Send,
          subPanel(
            'send',
            destinations.map(([label, Icon, fn]) => (
              <button key={label} role="menuitem" onClick={run(fn)} className={row}>
                <Icon className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
                <span className="whitespace-nowrap">{label}</span>
              </button>
            )),
          ),
        )}
      </div>

      <div className="border-t border-line py-1">
        {card.back && !field.face_down && item(t('Other face'), Repeat2, () => act({ type: 'flip' }), 'L')}
        {card.back && !field.face_down &&
          item(t('Peek at the other face (only you)'), Eye, () => toggleBackView(peekKey(id, 'battlefield', field.flipped)), '⇧L')}
        {!!card.since && !field.face_down && !sinceAll &&
          item(hasSinceBadge(id) ? t('Hide the turn it arrived') : t('Show the turn it arrived'), History, () => toggleSinceBadge(id))}
        {field.slot != null && field.owner === you && !field.controller &&
          item(t('Cast (put on the stack)'), Layers, () => send({ type: 'cast', card: id }))}
        {field.slot != null && field.owner === you && !field.controller && field.cost && handCosts &&
          item(t('Pay the cost ({cost})', { cost: field.cost + (target.tax ? ` +${target.tax * 2}` : '') }), Coins, () =>
            send({ type: 'pay', card: id }),
          )}
        {/* Quem controla dá o controle; os outros pedem (quem controla aceita ou recusa) */}
        {!canEdit && item(t('Request control'), Hand, () => send({ type: 'request_control', card: id }))}
        {canEdit &&
          opener(
            'control',
            t('Give control'),
            UserRoundCog,
            subPanel(
              'control',
              players.map((p) => (
                <button
                  key={p.id}
                  role="menuitem"
                  disabled={p.id === controller}
                  onClick={run(() => act({ type: 'control', to: p.id }))}
                  className={`${row} disabled:opacity-40`}
                >
                  <span className="whitespace-nowrap">{p.name}</span>
                  {p.id === field.owner && (
                    <span className="ml-auto text-[0.65rem] text-parchment/40">{t('owner')}</span>
                  )}
                </button>
              )),
            ),
          )}
        <div className="flex items-center" onMouseEnter={() => setSub(null)}>
          <button
            role="menuitem"
            onClick={run(() => act(cloneN > 1 ? { type: 'clone', n: cloneN } : { type: 'clone' }))}
            className={`${row} min-w-0 flex-1`}
          >
            <Copy className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
            <span className="truncate">{cloneN > 1 ? t('Clone ×{n} (tokens)', { n: cloneN }) : t('Clone card (token)')}</span>
            {cloneN === 1 && <kbd className={kbd}><Hint k="K" /></kbd>}
          </button>
          <input
            type="number"
            min={1}
            max={10}
            value={cloneN}
            onChange={(e) => setCloneN(Math.max(1, Math.min(10, Math.trunc(Number(e.target.value)) || 1)))}
            aria-label={t('How many copies (up to 10)')}
            title={t('How many copies (up to 10)')}
            className="mr-3 w-11 shrink-0 rounded border border-line bg-ink px-1 py-0.5 text-center text-xs focus:border-gold focus:outline-none"
          />
        </div>
        {showReactions && opener(
          'react',
          t('React on this card'),
          SmilePlus,
          subPanel(
            'react',
            <ReactionPicker
              onPick={(r) => {
                react({ ...r, card: id })
                onClose()
              }}
            />,
          ),
        )}
        {field.attached_to
          ? item(t('Detach'), Unlink2, () => send({ type: 'attach', card: id, to: null }))
          : item(
              card.attach === 'equipment' ? t('Equip to…') : card.attach === 'aura' ? t('Enchant…') : t('Attach to…'),
              Link2,
              () => startPick('attach', card),
            )}
        {field.commander && (
          <>
            {item(t('Cast from command zone (+2 tax)'), CirclePlus, () => send({ type: 'tax', card: id, delta: 1 }))}
            {!!target.tax && item(t('Undo commander tax'), RotateCcw, () => send({ type: 'tax', card: id, delta: -1 }))}
          </>
        )}
      </div>
      {/* Arte personalizada enviada por outro jogador: dá para denunciar (vai para a fila do admin) */}
      {field.owner !== you && isUploadedImage(card.image) && (
        <div className="border-t border-line py-1">
          {item(t('Report image'), Flag, () => {
            void reportImage(card.image, t).then((msg) => msg && window.alert(msg))
          })}
        </div>
      )}
    </div>
  )
}

/** Botões do filtro por tipo ("Tudo" + um por tipo, com a quantidade). Nada quando não há tipos. */
export function TypeChips({ f, className = '' }: { f: ReturnType<typeof useTypeFilter>; className?: string }) {
  const t = useT()
  if (!f.chips.length || f.total < 2) return null
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} role="group" aria-label={t('Filter by type')}>
      {[{ key: '', label: 'All', n: f.total }, ...f.chips].map(({ key, label, n }) => {
        const on = (f.filter ?? '') === key
        return (
          <button
            key={key || 'all'}
            type="button"
            aria-pressed={on}
            onClick={() => f.setOnly(key || null)}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition ${
              on ? 'border-gold bg-gold text-ink' : 'border-line text-parchment/70 hover:border-gold/60 hover:text-gold'
            }`}
          >
            {t(label)} <span className={on ? 'text-ink/60' : 'text-parchment/40'}>{n}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Janela com as cartas de uma zona (cemitério, exílio, pilha virada), com a carta ampliada ao lado. */
export function ZoneViewer({
  player,
  zone,
  mine,
  onClose,
}: {
  player: TablePlayer
  zone: ZoneName
  mine: boolean
  onClose: () => void
}) {
  const t = useT()
  const { preview, hoverKeys, send } = useTable()
  const [hover, setHover] = useState<TableCard | null>(null)
  // Seleção de várias cartas (só nas suas zonas): clique com "Selecionar" ligado, ou Ctrl/Shift + clique
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  // Esc com cartas selecionadas só limpa a seleção (o segundo Esc fecha a janela)
  const selRef = useRef(false)
  useEffect(() => {
    selRef.current = selecting || picked.length > 0
  }, [selecting, picked])
  useEffect(() => {
    preview(null)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (selRef.current) {
        setSelecting(false)
        setPicked([])
      } else onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose, preview])
  // Só ao fechar a janela (onClose muda a cada atualização da mesa: no efeito de cima, apagaria o
  // alvo dos atalhos no meio do uso)
  useEffect(() => () => hoverKeys(null), [hoverKeys])
  // Carta sob o mouse: ampliada ao lado e alvo dos atalhos (D cemitério, R mão, Espaço campo...)
  const onHover = (c: TableCard | null) => {
    setHover(c)
    hoverKeys(c ? { card: c, zone, mine, tapped: false } : null)
  }
  // A carta que desliza para baixo do mouse (a de antes saiu da zona) não gera "entrou": o
  // movimento do mouse (e o atalho, antes de agir) confere qual está sob ele
  const onMove = (e: MouseEvent<HTMLElement>) => {
    const id = (e.target as HTMLElement).closest('[data-card-id]')?.getAttribute('data-card-id')
    if (id !== hover?.id) onHover(cards.find((c) => c.id === id) ?? null)
  }
  // Mais recente primeiro (a última carta que entrou no cemitério é a que mais importa)
  const all = [...((player[zone as 'graveyard'] as TableCard[] | null) ?? [])].reverse()
  const f = useTypeFilter(all)
  const cards = f.cards
  // A carta sob o mouse pode ter saído da zona (atalho de teclado): volta para a primeira
  const shown = (hover && all.some((c) => c.id === hover.id) ? hover : null) ?? cards[0] ?? null
  // Selecionadas que ainda estão aqui (as que saíram da zona somem da seleção)
  const here = new Set(all.map((c) => c.id))
  const selected = picked.filter((id) => here.has(id))
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const allShown = cards.length > 0 && cards.every((c) => selected.includes(c.id))
  // Manda todas de uma vez (o servidor aceita até 60 por ação: mais que isso vai em partes)
  const moveSelected = (to: ZoneName, position?: 'top' | 'bottom', random?: boolean) => {
    // Ordem aleatória vai inteira: em partes, cada parte seria sorteada separada da outra
    if (random) send({ type: 'move_many', cards: selected, to, position, random })
    else for (let i = 0; i < selected.length; i += 60)
      send({ type: 'move_many', cards: selected.slice(i, i + 60), to, position })
    setPicked([])
    setSelecting(false)
  }
  const targets: [string, LucideIcon, () => void][] = (
    [
      ['exile', zoneLabel(t, 'exile'), Ban, () => moveSelected('exile')],
      ['graveyard', zoneLabel(t, 'graveyard'), Tombstone, () => moveSelected('graveyard')],
      ['hand', zoneLabel(t, 'hand'), Hand, () => moveSelected('hand')],
      ['top', t('Top of library'), ArrowUpFromLine, () => moveSelected('library', 'top')],
      ['bottom', t('Bottom of library'), ArrowDownFromLine, () => moveSelected('library', 'bottom')],
      ...(selected.length > 1
        ? [
            ['top-random', t('Top of library (random order)'), RandomTop, () => moveSelected('library', 'top', true)],
            ['bottom-random', t('Bottom of library (random order)'), RandomBottom, () => moveSelected('library', 'bottom', true)],
          ]
        : []),
    ] as [string, string, LucideIcon, () => void][]
  )
    .filter(([key]) => key !== zone)
    .map(([, label, Icon, fn]) => [label, Icon, fn])
  const selBtn =
    'inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs transition hover:border-parchment/40 hover:bg-parchment/10'
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        data-card-keys
        aria-label={zoneLabel(t, zone)}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-6xl flex-col rounded-xl border border-line bg-ink shadow-2xl shadow-black"
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 className="font-display text-2xl">
            {zoneLabel(t, zone)} · {player.name}
          </h2>
          <span className="rounded-full bg-parchment/10 px-2 py-0.5 text-sm text-parchment/70">{all.length}</span>
          {all.length > 1 && <span className="text-xs text-parchment/40">{t('Newest first')}</span>}
          {mine && all.length > 0 && (
            <button
              onClick={() => {
                if (selecting) setPicked([])
                setSelecting(!selecting)
              }}
              aria-pressed={selecting}
              title={t('Select several cards (or Ctrl/Shift + click)')}
              className={`ml-auto ${selBtn} ${selecting ? 'border-sky-400/70 bg-sky-400/15 text-sky-200' : ''}`}
            >
              <ListChecks className="h-4 w-4" aria-hidden />
              {selecting ? t('Done selecting') : t('Select')}
            </button>
          )}
          <button
            onClick={onClose}
            className={`${mine && all.length > 0 ? '' : 'ml-auto'} rounded-md px-2 py-1 text-parchment/60 hover:text-gold`}
            aria-label={t('Close')}
          >
            ✕
          </button>
        </div>
        <TypeChips f={f} className="border-b border-line px-5 py-2.5" />
        {mine && (selecting || selected.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-sky-400/5 px-5 py-2 text-xs">
            <span className="font-semibold text-sky-200">{t('{n} selected', { n: selected.length })}</span>
            <button
              className={selBtn}
              onClick={() =>
                allShown
                  ? setPicked(selected.filter((id) => !cards.some((c) => c.id === id)))
                  : setPicked([...new Set([...selected, ...cards.map((c) => c.id)])])
              }
            >
              {allShown ? t('Unselect all') : f.cards.length < all.length ? t('Select all shown') : t('Select all')}
            </button>
            {selected.length > 0 && (
              <>
                <span className="mx-1 h-4 w-px bg-line" aria-hidden />
                <span className="text-parchment/50">{t('Send to')}</span>
                {targets.map(([label, Icon, fn], i) => (
                  <button
                    key={label}
                    onClick={fn}
                    className={
                      i === 0
                        ? 'inline-flex items-center gap-1.5 rounded-md btn-ember px-2.5 py-1 font-semibold text-ink'
                        : selBtn
                    }
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {label}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        <div className="flex min-h-0 flex-1 gap-5 p-5">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {mine && cards.length > 0 && (
              <p className="mb-3 text-xs text-parchment/45">
                {selecting
                  ? t('Click the cards to select them, then choose where they go.')
                  : zone === 'graveyard' || zone === 'exile'
                    ? t('Click a card to move it, or to put counters and a note on it. Ctrl/Shift + click selects several.')
                    : t('Click a card to move it.')}
              </p>
            )}
            {cards.length === 0 && <p className="text-sm text-parchment/40">{t('Empty.')}</p>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3" onMouseMove={onMove}>
              {cards.map((c) => {
                const on = selected.includes(c.id)
                return (
                  <div
                    key={c.id}
                    className="relative"
                    // Selecionando (ou Ctrl/Shift): o clique marca a carta em vez de abrir o menu
                    onClickCapture={(e) => {
                      if (!mine || !(selecting || e.ctrlKey || e.metaKey || e.shiftKey)) return
                      e.stopPropagation()
                      e.preventDefault()
                      setSelecting(true)
                      toggle(c.id)
                    }}
                  >
                    <CardView
                      card={c}
                      zone={zone}
                      mine={mine}
                      width={136}
                      menuOnClick={!selecting}
                      selected={on}
                      onHover={onHover}
                      className="transition hover:ring-2 hover:ring-gold hover:brightness-110"
                    />
                    {selecting && (
                      <span
                        className={`pointer-events-none absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-md border-2 shadow shadow-black ${
                          on ? 'border-sky-300 bg-sky-400 text-ink' : 'border-parchment/60 bg-ink/70'
                        }`}
                      >
                        {on && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          {shown?.image && (
            <div className="hidden w-72 shrink-0 md:block">
              <CardImg src={shown.image} alt={shown.name} className="w-full rounded-[4.5%] shadow-2xl shadow-black/80" />
              <p className="mt-2 text-center text-sm text-parchment/70">{shown.name}</p>
              {(shown.note || shown.counters) && (
                <div className="mt-2 space-y-1 text-center text-xs">
                  {shown.counters && (
                    <p className="text-gold">
                      {Object.entries(shown.counters)
                        .map(([kind, n]) => `${counterLabel(t, kind)} ${n}`)
                        .join(' · ')}
                    </p>
                  )}
                  {shown.note && <p className="rounded bg-amber-200/95 px-2 py-1 font-semibold text-ink">{shown.note}</p>}
                </div>
              )}

            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Moldura de uma zona que aceita cartas arrastadas (só as suas). */
export function DropZone({
  enabled,
  onCard,
  className = '',
  children,
  ...rest
}: {
  enabled: boolean
  onCard: (card: DragCard, e: DropPoint) => void
  className?: string
  children?: ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, 'onDrop'>) {
  const [over, setOver] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDropTarget(ref, {
    accepts: () => enabled,
    over: (p) => setOver(!!p),
    drop: (card, p) => onCard(card, p),
  })
  return (
    <div {...rest} ref={ref} className={`${className} ${over ? 'ring-2 ring-gold/70 ring-inset' : ''}`}>
      {children}
    </div>
  )
}

/**
 * Menu do grimório (clique no seu deck), no estilo do untap: comprar, moer, exilar, jogar do
 * topo ou do fundo, vidência, revelar, embaralhar, recolher. Os números (−/+) valem para a linha.
 */
export function LibraryMenu({
  x,
  y,
  player,
  onClose,
  onPeek,
  onPickDeck,
  onAskLibrary,
}: {
  x: number
  y: number
  player: TablePlayer
  onClose: () => void
  onPeek: (n: number | null) => void
  onPickDeck: () => void
  /** Pedir uma carta do grimório de um oponente (só com oponentes na mesa) */
  onAskLibrary?: (mode: 'take' | 'play') => void
}) {
  const t = useT()
  const { send } = useTable()
  const [sub, setSub] = useState<'more' | 'bottom' | 'to' | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [confirmScoop, setConfirmScoop] = useState(false)
  useEffect(() => {
    const close = () => onClose()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])

  const width = 244
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8))
  const flyLeft = left + width * 2 + 16 > window.innerWidth
  // Abre para cima a partir do deck (ele fica embaixo da tela)
  const bottom = Math.max(8, window.innerHeight - y + 8)
  const row = 'flex w-full items-center gap-2 px-3 py-1.5 text-left transition hover:bg-parchment/10 hover:text-gold'
  const kbd = 'rounded border border-line px-1 text-[0.6rem] leading-4 text-parchment/50'
  const empty = !player.counts.library
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const count = (key: string) => counts[key] ?? 1
  const stepper = (key: string, max = 20) => (
    <span className="ml-auto flex items-center overflow-hidden rounded border border-line text-xs">
      <button
        type="button"
        aria-label={t('Fewer')}
        onClick={() => setCounts((c) => ({ ...c, [key]: Math.max(1, count(key) - 1) }))}
        className="px-1.5 py-0.5 hover:bg-parchment/10"
      >
        −
      </button>
      <span className="w-6 text-center tabular-nums">{count(key)}</span>
      <button
        type="button"
        aria-label={t('More')}
        onClick={() => setCounts((c) => ({ ...c, [key]: Math.min(max, count(key) + 1) }))}
        className="px-1.5 py-0.5 hover:bg-parchment/10"
      >
        +
      </button>
    </span>
  )
  // Linha com número: clicar no nome executa com o número escolhido
  const numbered = (key: string, label: string, fn: (n: number) => void, hotkey?: string, disabled = empty) => (
    <div
      key={key}
      className="flex items-center gap-2 pr-2"
      onMouseEnter={() => sub && !key.includes(':') && setSub(null)}
    >
      <button
        type="button"
        role="menuitem"
        disabled={disabled}
        onClick={run(() => fn(count(key)))}
        className="flex flex-1 items-center gap-2 py-1.5 pl-3 text-left whitespace-nowrap transition enabled:hover:text-gold disabled:opacity-40"
      >
        {label}
      </button>
      {stepper(key)}
      {hotkey ? <kbd className={kbd}><Hint k={hotkey} /></kbd> : <span className="w-[1.1rem]" />}
    </div>
  )
  const plain = (label: string, fn: () => void, hotkey?: string, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onMouseEnter={() => setSub(null)}
      onClick={run(fn)}
      className={`${row} disabled:opacity-40`}
    >
      <span className="truncate">{label}</span>
      {hotkey && <kbd className={`ml-auto ${kbd}`}><Hint k={hotkey} /></kbd>}
    </button>
  )
  const opener = (key: 'more' | 'bottom' | 'to', label: string, panel: ReactNode) => (
    <div className="relative" onMouseEnter={() => setSub(key)}>
      <button
        type="button"
        role="menuitem"
        aria-haspopup
        aria-expanded={sub === key}
        onClick={() => setSub(sub === key ? null : key)}
        className={`${row} ${sub === key ? 'bg-parchment/10 text-gold' : ''}`}
      >
        {label}
        <ChevronRight className="ml-auto h-3.5 w-3.5 text-parchment/40" aria-hidden />
      </button>
      {sub === key && (
        <div
          role="menu"
          className={`absolute bottom-0 z-10 min-w-56 rounded-lg border border-line bg-surface py-1 shadow-2xl shadow-black/70 ${
            flyLeft ? 'right-full mr-1' : 'left-full ml-1'
          }`}
        >
          {panel}
        </div>
      )}
    </div>
  )
  const destinations = (from: 'top' | 'bottom') => {
    const list: [DrawTarget, string, string?][] = [
      ['facedown', t('Facedown pile'), from === 'top' ? 'P' : undefined],
      ['exile', t('Exile'), from === 'top' ? 'S' : undefined],
      ['graveyard', t('Graveyard'), from === 'top' ? 'D' : undefined],
      ['battlefield_down', t('Play face down'), from === 'top' ? '⇧P' : undefined],
      ['battlefield', t('Play'), from === 'top' ? 'Z' : undefined],
    ]
    if (from === 'bottom') list.push(['hand', t('Hand')])
    return list.map(([to, label, key]) =>
      numbered(`${from}:${to}`, label, (n) => send({ type: 'draw_to', n, to, from }), key),
    )
  }
  const line = <div className="my-1 border-t border-line" />

  return (
    <div
      role="menu"
      aria-label={t('Library')}
      style={{ left, bottom, width }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-50 rounded-lg border border-line bg-surface py-1 text-sm shadow-2xl shadow-black/70"
    >
      <p className="border-b border-line px-3 pt-1 pb-1.5 text-xs font-semibold text-parchment/60">
        {t('Library')} · {player.counts.library}
      </p>
      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setSub(null)}
        onClick={() => {
          if (!confirmScoop) return setConfirmScoop(true)
          send({ type: 'scoop' })
          onClose()
        }}
        className={`${row} ${confirmScoop ? 'text-red-300' : ''}`}
      >
        {confirmScoop ? t('Click again: all your cards go back to the library') : t('Scoop deck')}
      </button>
      {plain(t('Change deck'), onPickDeck)}
      {onAskLibrary && plain(t('Take from an opponent’s library…'), () => onAskLibrary('take'))}
      {onAskLibrary && plain(t('Play the top of an opponent’s library…'), () => onAskLibrary('play'))}
      {line}
      {opener(
        'more',
        t('More…'),
        <>
          {plain(t('Show last draw'), () => send({ type: 'reveal_last_draw' }), undefined, !player.hand?.length)}
          {plain(t('Expand deck'), () => onPeek(null), undefined, empty)}
        </>,
      )}
      {/* Virar o topo: a carta de cima fica virada para cima até desvirar (todos veem, mesmo depois de comprar) */}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={player.top_revealed}
        disabled={empty && !player.top_revealed}
        onClick={run(() => send({ type: 'top_revealed' }))}
        className={`${row} disabled:opacity-40`}
      >
        {player.top_revealed ? t('Unflip top') : t('Flip top')}
        <span className={`ml-auto text-xs ${player.top_revealed ? 'text-gold' : 'text-parchment/40'}`}>
          {player.top_revealed ? t('On') : t('Off')}
        </span>
        <kbd className="rounded border border-line px-1 text-[0.6rem] leading-4 text-parchment/50"><Hint k="T" /></kbd>
      </button>
      {numbered('walk', t('Reveal from top'), (n) => send({ type: 'reveal_top', n }))}
      {plain(t('Reveal until found (cascade, discover)'), () => send({ type: 'reveal_next' }), undefined, empty)}
      {numbered('scry', t('Scry'), (n) => onPeek(n), 'G')}
      {plain(t('Find card'), () => onPeek(null), 'F', empty)}
      {line}
      {plain(t('Shuffle'), () => send({ type: 'shuffle' }), 'V', empty)}
      {line}
      {opener('bottom', t('Bottom draw'), destinations('bottom'))}
      {opener('to', t('Draw to'), destinations('top'))}
      {numbered('draw', t('Draw'), (n) => send({ type: 'draw', n }), 'C')}
    </div>
  )
}
