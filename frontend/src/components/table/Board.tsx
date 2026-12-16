import { Fragment, memo, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { Ban, Eye, SquareDashedMousePointer, Swords } from 'lucide-react'
import { BOARD_CARD, useTableSettings } from '../../lib/tableSettings'
import { setArrangeGrid } from '../../lib/arrangeGrid'
import { setHoverPreview, useHoverPreview } from '../../lib/hoverPreview'
import { Tombstone } from '../../lib/icons'
import { cardImage, smallImage } from '../../lib/cardImage'
import { CardBack, CardPreviewPanel, CardView, DropZone, SymbolStrip } from './TableKit'
import { CARD_RATIO, dragInfo, shownStats, TEAM_CHIP, useTable, zoneLabel } from './tableUtils'
import { type FieldCard, type TableCard, type TablePlayer, type ZoneName } from '../../hooks/useTableSocket'
import { ordinal, useI18n, useT } from '../../lib/i18n'
import { isUploadedImage } from '../../lib/moderation'
import SupporterBadge, { FounderBadge } from '../SupporterBadge'
import { Avatar, LifeNumber, ManaBox, PerkImageReport } from './PlayerPanel'
import { CMD_LABEL, CMD_PAD, CMD_STAT, REF_BOARD, SEAT_TINT, SMALL_MIN, clamp01 } from './tableLook'
import { CardImg } from './CardImg'
import { InkLayer } from './InkLayer'
import { CursorLayer } from './CursorLayer'
import { boardAttrs } from '../../lib/tableCursors'
import { FieldBoxes } from './FieldBoxes'
import { isDragging } from './drag'
import { FieldPiles } from './FieldPiles'
import { arrangeBox, boxAt, cardsIn } from './boxLayout'

/** Campo de um jogador: as cartas ficam onde o dono soltou (posição em fração do campo). */
/**
 * Campo de um jogador. Memorizado: numa atualização da mesa só redesenha o campo que mudou (o delta
 * do servidor preserva os jogadores sem mudança e a TablePage passa funções estáveis).
 */
export const Board = memo(BoardBase)

function BoardBase({
  seat,
  player,
  size,
  mine,
  facing,
  selected,
  active,
  onSelect,
  onPickDeck,
  onOpenZone,
  choosing,
  shaking,
  selection,
  onMarquee,
  onClearSelection,
  onSelectAll,
}: {
  seat: number
  player: TablePlayer | null
  size: 'large' | 'small'
  mine: boolean
  /**
   * Campo de baixo, do ponto de vista do dono (o seu ou, assistindo, o de quem você segue): os
   * terrenos ficam embaixo. Os outros campos são espelhados (terrenos longe de você)
   */
  facing: boolean
  selected: boolean
  /** É o turno deste jogador */
  active: boolean
  onSelect: () => void
  onPickDeck: () => void
  onOpenZone: (zone: ZoneName) => void
  /** Escolhendo alvo: clicar no campo mira no jogador */
  choosing: boolean
  /** Cartas selecionadas (de qualquer campo) */
  selection: Set<string>
  /** Retângulo arrastado no campo vazio: seleciona as cartas dentro dele (somando, com Shift/Ctrl) */
  onMarquee: (ids: string[], add: boolean) => void
  onClearSelection: () => void
  /** Seleciona todas as cartas deste campo (só no seu) */
  onSelectAll?: () => void
  /** Cartas sacudidas agora (id → registro do log, que reinicia a animação) */
  shaking: Map<string, number>
}) {
  const t = useT()
  const { send, you, startPick } = useTable()
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const marqueed = useRef(false) // o clique que termina um retângulo não conta como clique no campo
  const startMarquee = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || choosing || (e.target as HTMLElement).closest('[data-card-id], button')) return
    e.preventDefault()
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    const x0 = e.clientX - r.left
    const y0 = e.clientY - r.top
    marqueed.current = false
    const move = (ev: globalThis.MouseEvent) => {
      const x1 = ev.clientX - r.left
      const y1 = ev.clientY - r.top
      if (Math.abs(x1 - x0) + Math.abs(y1 - y0) > 6) marqueed.current = true
      if (marqueed.current) setBox({ x0, y0, x1, y1 })
    }
    const up = (ev: globalThis.MouseEvent) => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setBox(null)
      if (!marqueed.current) return
      const left = r.left + Math.min(x0, ev.clientX - r.left)
      const right = r.left + Math.max(x0, ev.clientX - r.left)
      const top = r.top + Math.min(y0, ev.clientY - r.top)
      const bottom = r.top + Math.max(y0, ev.clientY - r.top)
      const ids = [...el.querySelectorAll('[data-card-id]')]
        .filter((n) => {
          const c = n.getBoundingClientRect()
          return c.right > left && c.left < right && c.bottom > top && c.top < bottom
        })
        .map((n) => n.getAttribute('data-card-id')!)
      onMarquee(ids, ev.shiftKey || ev.ctrlKey || ev.metaKey)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  const large = size === 'large'
  const { boardScale, reduceMotion, showSymbols, showBoardNames, showPlaymats, manaCounter, gridSnap, gridVisible, attachSide } = useTableSettings()
  // Oponente: cemitério (e exílio) em pilhas no canto do campo, com a carta de cima à mostra
  const piles = !facing && !!player?.deck
  const pileW = large ? 58 : 42
  // Campo pequeno (destaque, todos iguais): as posições são frações do campo de quem jogou, então a
  // carta encolhe na mesma proporção do campo, para não ficarem umas em cima das outras
  const [area, setArea] = useState<{ w: number; h: number } | null>(null)
  // (o tamanho da camada também serve à grade e às caixas, nos dois tamanhos de campo)
  useEffect(() => {
    const el = layer.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const fit = !large && area ? Math.min(area.w / REF_BOARD.w, area.h / REF_BOARD.h) : 1
  const w = large
    ? Math.round(BOARD_CARD.large * boardScale)
    : Math.round(Math.max(SMALL_MIN, Math.min(BOARD_CARD.small, BOARD_CARD.large * fit) * boardScale))
  const h = w * CARD_RATIO
  const sizes = area ? { W: area.w, H: area.h, w, h } : null
  const boxes = player?.boxes ?? []
  // Grade para encaixar as cartas (só no seu campo): pequena, média ou grande, pela largura da carta
  const cell = mine && gridSnap ? Math.max(8, Math.round(w * [0, 0.25, 0.5, 1][gridSnap])) : 0
  // Cartas presas (equipamentos, auras) aparecem atrás da carta em que estão, um pouco deslocadas
  const field = player?.battlefield ?? []
  const ids = new Set(field.map((c) => c.id))
  const attached = new Map<string, FieldCard[]>()
  for (const c of field)
    if (c.attached_to && ids.has(c.attached_to))
      attached.set(c.attached_to, [...(attached.get(c.attached_to) ?? []), c])
  const hosts = field.filter((c) => !c.attached_to || !ids.has(c.attached_to))
  // Soma da força/resistência das cartas selecionadas neste campo (só as que têm força/resistência)
  const total = field.reduce(
    (acc, c) => {
      const s = selection.has(c.id) ? shownStats(c) : null
      return s ? { p: acc.p + s.p, t: acc.t + s.t, n: acc.n + 1 } : acc
    },
    { p: 0, t: 0, n: 0 },
  )
  // Zona do comandante: quadro no canto (em cima à esquerda no seu campo; embaixo nos oponentes,
  // que aparecem espelhados), uma vaga do tamanho da carta por comandante, lado a lado
  const cmdBox = useRef<HTMLDivElement>(null)
  const cmdSlots = Math.max(1, player?.commanders ?? field.filter((c) => c.commander && c.owner === player?.id).length)
  const cmdBoxW = cmdSlots * w + (cmdSlots - 1) * CMD_PAD + CMD_PAD * 2
  // A tecla A organiza pela grade: deixa as medidas dela à mão de quem manda a ação
  const gridCols = cell && area ? Math.max(0, area.w - w) / cell : 0
  const gridRows = cell && area ? Math.max(0, area.h - h) / cell : 0
  const cmdLeft = cell ? (4 + cmdBoxW) / cell : 0
  const cmdTop = cell ? (4 + h + CMD_PAD * 2 + CMD_LABEL + CMD_STAT) / cell : 0
  useEffect(() => {
    if (!mine) return
    setArrangeGrid(
      gridSnap && gridCols ? { size: gridSnap, cols: gridCols, rows: gridRows, left: cmdLeft, top: cmdTop } : null,
    )
    return () => setArrangeGrid(null)
  }, [mine, gridSnap, gridCols, gridRows, cmdLeft, cmdTop])
  const inBox = (e: { clientX: number; clientY: number }) => {
    const r = cmdBox.current?.getBoundingClientRect()
    return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  }
  // Conjunto (carta + presas) com o mouse em cima: as presas abrem em leque e tudo vem para a frente.
  // Uma folga ao sair evita fechar quando o mouse passa no vão entre duas cartas
  const [fanned, setFanned] = useState<string | null>(null)
  const fanTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(fanTimer.current), [])
  const fanHandlers = (id: string) => ({
    onMouseEnter: () => {
      window.clearTimeout(fanTimer.current)
      if (!isDragging()) setFanned(id)
    },
    onMouseLeave: () => {
      window.clearTimeout(fanTimer.current)
      fanTimer.current = window.setTimeout(() => setFanned((cur) => (cur === id ? null : cur)), 140)
    },
  })
  /** Para onde as presas de uma carta saem (esquerda; direita se ela está colada na borda) e os passos */
  const stackOf = (host: FieldCard) => {
    const n = attached.get(host.id)?.length ?? 0
    const open = n > 0 && fanned === host.id
    const left = host.slot != null && player?.deck ? 4 + CMD_PAD + host.slot * (w + CMD_PAD) : ((area?.w ?? 0) - w) * host.x
    const right = (area?.w ?? 0) - w - left
    const dir = !area || left >= w * 0.28 * n || left >= right ? -1 : 1
    const room = area ? (dir < 0 ? left : right) : 0
    const closed = Math.min(w * 0.28, (w * 1.1) / Math.max(1, n)) // muitas presas: monte mais apertado
    const stepX = open ? Math.max(closed, Math.min(w * 0.84, room / n)) : closed
    const up = (facing ? -1 : 1) * (attachSide === 'down' ? -1 : 1)
    const riseOf = (k: number) => up * h * (open ? 0.12 : Math.min(0.12 * k, 0.36))
    return { n, open, dir, stepX, riseOf }
  }
  const spot = (c: FieldCard, host: FieldCard, dx: number, dy: number): CSSProperties => {
    const statRoom = c.stats ? (large ? 16 : 13) : 0
    const slot = host.slot ?? null
    // Comandante na zona dele: na vaga do quadro, não no ponto x/y
    if (slot !== null && player?.deck) {
      const boxLeft = 4 + CMD_PAD + slot * (w + CMD_PAD)
      const boxTop = 4 + CMD_LABEL + CMD_PAD
      return {
        left: Math.max(0, boxLeft + dx),
        top: facing ? `${boxTop + dy}px` : `calc(100% - ${boxTop + h + CMD_STAT - dy}px)`,
      }
    }
    return {
      left: `clamp(0px, calc((100% - ${w}px) * ${host.x} + ${dx}px), calc(100% - ${w}px))`,
      // Força/resistência fica logo abaixo da carta: na beira de baixo do campo a carta sobe
      // um pouco para ela não ser cortada pela divisória
      top: `clamp(0px, calc((100% - ${h}px) * ${facing ? host.y : 1 - host.y} + ${dy}px), calc(100% - ${h + statRoom}px))`,
    }
  }
  const card = (c: FieldCard, host: FieldCard, k: number) => {
    // Presas: atrás da carta, um pouco para o lado e para cima (ou para baixo, nas configurações), sem
    // sair do campo
    const stack = stackOf(host)
    const dx = k ? stack.dir * k * stack.stepX : 0
    const dy = k ? stack.riseOf(k) : 0
    return (
      <div
        key={c.id}
        // Mouse em cima: a carta vem para a frente das que a cobrem, com uma sombra para se destacar
        className={`absolute hover:z-30 hover:drop-shadow-[0_6px_14px_rgba(0,0,0,0.85)] focus-within:z-30 ${
          stack.open ? 'z-20' : ''
        } ${k && !reduceMotion ? 'transition-[left,top] duration-150' : ''}`}
        // Campo dos oponentes espelhado: os terrenos deles ficam do lado deles, longe de você
        style={spot(c, host, dx, dy)}
        {...(stack.n ? fanHandlers(host.id) : {})}
      >
        <div
          key={shaking.get(c.id) ?? 0}
          className={
            shaking.has(c.id)
              ? `${reduceMotion ? '' : 'animate-[card-shake_0.55s_ease-in-out_2]'} rounded-[6%] shadow-[0_0_0_2px_var(--color-gold),0_0_22px_rgb(var(--gold-rgb)/0.75)]`
              : ''
          }
        >
          <CardView
            card={c}
            zone="battlefield"
            // Arrasta quem controla a carta (a sua, ou uma que te deram o controle)
            mine={mine && (c.controller ?? c.owner) === you}
            selected={selection.has(c.id)}
            width={w}
            tapped={c.tapped}
            tax={c.commander && c.owner === player?.id ? player.tax[c.id] : undefined}
            onDoubleClick={mine ? () => send({ type: 'tap', card: c.id }) : undefined}
          />
        </div>
        {showSymbols && <SymbolStrip symbols={c.symbols} small={!large} side={host.x > 0.92 ? 'left' : 'right'} />}
      </div>
    )
  }
  const zoneChip = (zone: 'graveyard' | 'exile', Icon: typeof Ban) =>
    player?.deck && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpenZone(zone)
        }}
        title={t('View {zone} of {name}', { zone: zoneLabel(t, zone), name: player.name })}
        aria-label={t('View {zone} of {name}', { zone: zoneLabel(t, zone), name: player.name })}
        className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 transition hover:border-gold hover:text-gold ${
          player.counts[zone] ? 'border-parchment/25 text-parchment/80' : 'border-line text-parchment/40'
        }`}
      >
        <Icon className="h-3 w-3" aria-hidden />
        {player.counts[zone]}
      </button>
    )
  return (
    <DropZone
      enabled={mine && !!player?.deck}
      onCard={(card, e) => {
        // Solta no ponto onde o mouse pegou a carta, corrigindo a diferença de tamanho (mão → campo)
        // Posição relativa à camada das cartas (abaixo da faixa do nome, sem a coluna das pilhas)
        const r = (layer.current ?? e.currentTarget).getBoundingClientRect()
        const scale = w / dragInfo.w
        let x = clamp01((e.clientX - dragInfo.dx * scale - r.left) / Math.max(1, r.width - w))
        let y = clamp01((e.clientY - dragInfo.dy * scale - r.top) / Math.max(1, r.height - h))
        // Grade ligada: o canto da carta vai para o ponto da grade mais perto
        if (cell) {
          const snap = (v: number, span: number) => clamp01((Math.round((v * span) / cell) * cell) / Math.max(1, span))
          x = snap(x, r.width - w)
          y = snap(y, r.height - h)
        }
        // Arrastou uma carta selecionada: o grupo todo anda junto
        const dragged = field.find((c) => c.id === card.id)
        if (dragged && selection.has(card.id) && selection.size > 1) {
          const places = field
            .filter((c) => selection.has(c.id) && (c.controller ?? c.owner) === you && !c.locked && !c.attached_to)
            .map((c) => ({ card: c.id, x: clamp01(c.x + x - dragged.x), y: clamp01(c.y + y - dragged.y) }))
          send({ type: 'place_many', places })
          return
        }
        // Soltou com Alt: entra virada para baixo (a que já está no campo só muda de lugar)
        const down = !!e.altKey && card.from !== 'battlefield'
        // Equipamento/aura solto em cima de outra carta: já prende nela
        const host = card.attach && !down
          ? document
              .elementsFromPoint(e.clientX, e.clientY)
              .map((el) => el.closest('[data-card-id]')?.getAttribute('data-card-id'))
              .find((id) => id && id !== card.id)
          : null
        if (host) {
          if (card.from !== 'battlefield') send({ type: 'move', card: card.id, to: 'battlefield', x, y })
          send({ type: 'attach', card: card.id, to: host })
          return
        }
        // Solto no quadro da zona do comandante: o comandante vai para a vaga dele
        const toSlot = !down && inBox(e)
        send({ type: 'move', card: card.id, to: 'battlefield', x, y, ...(toSlot ? { slot: true } : {}), ...(down ? { down } : {}) })
        // Solto dentro de uma caixa: as cartas dela se arrumam (a que chegou entra na ordem pelo ponto)
        const inside = !toSlot && sizes && !card.attach ? boxAt(boxes, { x, y }, sizes) : null
        if (inside && sizes) {
          const others = cardsIn(inside, field, sizes, you).filter((c) => c.id !== card.id)
          send({ type: 'place_many', places: arrangeBox(inside, [...others, { id: card.id, x, y }], sizes) })
        }
        // Equipamento/aura que acabou de entrar: pede a carta onde prender (Esc deixa solta)
        if (card.attach && !down && card.from !== 'battlefield')
          startPick('attach', { id: card.id, name: card.name ?? '', image: '', back: '' })
      }}
      onMouseDown={startMarquee}
      // As reações para a mesa toda aparecem no meio do campo de quem reagiu (Reactions.tsx)
      data-board-seat={seat}
      // Clicar no campo (o seu ou o de outro jogador) mostra as zonas dele ao lado da mão e,
      // no split, traz o campo para o foco. Também limpa a seleção.
      onClick={() => {
        if (marqueed.current) {
          marqueed.current = false
          return
        }
        onClearSelection()
        onSelect()
      }}
      className={`relative min-h-0 flex-1 overflow-hidden bg-gradient-to-b to-transparent ${player?.out != null ? 'grayscale-[0.7]' : ''} [&+&]:border-t [&+&]:border-line ${SEAT_TINT[seat - 1]} ${
        active ? 'shadow-[inset_0_0_0_2px_rgb(var(--gold-rgb)/0.55)]' : ''
      } ${choosing ? 'cursor-crosshair' : mine ? '' : 'cursor-pointer'}`}
    >
      {/* Fundo do campo escolhido pelo apoiador, escurecido para as cartas continuarem legíveis */}
      {showPlaymats && player?.playmat && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-35"
          style={{ backgroundImage: `url("${player.playmat}")` }}
        />
      )}
      <span
        className={`font-display pointer-events-none absolute inset-0 grid place-items-center truncate px-4 select-none ${
          player?.supporter ? 'text-gold/[0.09]' : 'text-parchment/[0.06]'
        } ${large ? 'text-5xl xl:text-7xl' : 'text-2xl xl:text-3xl'}`}
      >
        {showBoardNames ? (player?.name ?? t('Open seat')) : ''}
      </span>
      <div className="absolute top-2 left-2 z-10 flex items-center gap-2 text-xs text-parchment/60">
        <Avatar
          seat={seat}
          player={player}
          selected={selected}
          onSelect={onSelect}
          className={large ? 'h-8 w-8 text-sm' : 'h-6 w-6 text-xs'}
        />
        {player && (
          <>
            {player.supporter && <SupporterBadge className={large ? 'h-4 w-4' : 'h-3 w-3'} />}
            {player.founder && <FounderBadge className={large ? 'h-4 w-4' : 'h-3 w-3'} />}
            {player.ai_of && (
              <span
                className="rounded bg-sky-400/20 px-1.5 py-0.5 text-[0.65rem] font-bold tracking-wide text-sky-200 uppercase"
                title={t('AI of {name}: it plays on its own, like any opponent', { name: player.ai_of })}
              >
                {t('AI of {name}', { name: player.ai_of })}
              </span>
            )}
            {active && (
              <span className="rounded bg-gold px-1.5 py-0.5 text-[0.65rem] font-bold tracking-wide text-ink uppercase">
                {t('Turn')}
              </span>
            )}
            {player.team != null && (
              <span
                className={`rounded px-1.5 py-0.5 text-[0.65rem] font-bold tracking-wide uppercase ${TEAM_CHIP[player.team - 1] ?? TEAM_CHIP[0]}`}
              >
                {t('Team {n}', { n: player.team })}
              </span>
            )}
            {player.out != null && <OutBadge place={player.out} />}
            <LifeNumber life={player.life} flash={!mine} className="font-semibold" label={t('Life')} />
            {player.deck && (
              <span className="hidden sm:inline" title={t('Hand') + ' · ' + t('Library')}>
                ✋ {player.counts.hand} · ▤ {player.counts.library}
                {player.poison > 0 && <span className="ml-1 text-emerald-400">☠ {player.poison}</span>}
              </span>
            )}
            {/* No campo dos oponentes, cemitério e exílio ficam em pilhas no canto (abaixo) */}
            {mine && zoneChip('graveyard', Tombstone)}
            {mine && zoneChip('exile', Ban)}
            {mine && onSelectAll && field.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectAll()
                }}
                title={t('Select all your cards') + ' (Ctrl + A)'}
                aria-label={t('Select all your cards')}
                className="flex items-center rounded-full border border-line px-1.5 py-0.5 text-parchment/60 transition hover:border-sky-400 hover:text-sky-300"
              >
                <SquareDashedMousePointer className="h-3 w-3" aria-hidden />
              </button>
            )}
            {total.n > 0 && (
              <span
                title={t('Total power/toughness of the {n} selected creature(s)', { n: total.n })}
                aria-label={t('Total power/toughness of the {n} selected creature(s)', { n: total.n })}
                className="flex items-center gap-1 rounded-full border border-sky-400/60 bg-ink/80 px-2 py-0.5 font-bold text-sky-300"
              >
                <Swords className="h-3 w-3" aria-hidden />
                {total.p}/{total.t}
                <span className="font-normal text-sky-300/60">· {total.n}</span>
              </span>
            )}
            {!mine && showPlaymats && isUploadedImage(player.playmat) && (
              <PerkImageReport url={player.playmat} label={t('Report this battlefield background')} />
            )}
            {!mine && isUploadedImage(player.sleeve_image) && (
              <PerkImageReport url={player.sleeve_image} label={t('Report these card sleeves')} />
            )}
          </>
        )}
      </div>
      {box && (
        <div
          className="pointer-events-none absolute z-20 rounded border border-sky-400 bg-sky-400/10"
          style={{
            left: Math.min(box.x0, box.x1),
            top: Math.min(box.y0, box.y1),
            width: Math.abs(box.x1 - box.x0),
            height: Math.abs(box.y1 - box.y0),
          }}
        />
      )}
      {piles && player && (
        <div className="absolute top-2 right-2 bottom-2 z-10 flex flex-col items-center justify-start gap-2">
          {/* Topo do grimório virado ("Virar o topo"): todos veem a carta de cima */}
          {player.top_revealed && player.top && <RevealedTop player={player} width={pileW} />}
          <BoardPile player={player} zone="graveyard" width={pileW} onOpen={onOpenZone} />
          {player.counts.exile > 0 && <BoardPile player={player} zone="exile" width={pileW} onOpen={onOpenZone} />}
          {manaCounter && Object.keys(player.mana).length > 0 && (
            <div className="mt-auto">
              <ManaBox player={player} mine={false} compact />
            </div>
          )}
        </div>
      )}
      {manaCounter && !piles && player?.deck && (mine || Object.keys(player.mana).length > 0) && (
        <div className={`pointer-events-none absolute right-2 z-20 ${large ? 'top-12' : 'top-9'}`}>
          <ManaBox player={player} mine={mine} compact={!large} />
        </div>
      )}
      {/* Cartas numa camada que deixa livres a faixa do nome/vida em cima e a coluna das pilhas */}
      <div
        ref={layer}
        {...(player ? boardAttrs(player.id, facing) : {})}
        className={`absolute bottom-0 left-0 ${large ? 'top-11' : 'top-8'}`}
        style={{ right: piles ? pileW + 16 : 0 }}
      >
        {/* Grade (a sua, ligada nas configurações): linhas bem fracas onde as cartas encaixam */}
        {cell > 0 && gridVisible && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
              backgroundSize: `${cell}px ${cell}px`,
            }}
          />
        )}
        {player && (
          <FieldBoxes boxes={boxes} field={field} size={sizes} mine={mine} facing={facing} you={you} send={send} />
        )}
        {player && <FieldPiles player={player} size={sizes} facing={facing} selection={selection} />}
        {player?.deck && (
          <div
            ref={cmdBox}
            className={`pointer-events-none absolute left-1 rounded-lg border border-dashed border-gold/30 bg-gold/[0.05] ${facing ? 'top-1' : 'bottom-1'}`}
            style={{ width: cmdBoxW, height: h + CMD_PAD * 2 + CMD_LABEL + CMD_STAT }}
          >
            <span
              className={`absolute inset-x-0 truncate px-1 text-center text-[0.55rem] leading-[14px] font-semibold tracking-wider text-gold/45 uppercase ${facing ? 'top-0' : 'bottom-0'}`}
            >
              {t('Commander')}
            </span>
          </div>
        )}
        {hosts.map((host) => {
          const list = attached.get(host.id) ?? []
          const stack = stackOf(host)
          const reach = stack.n * stack.stepX
          return (
            <Fragment key={host.id}>
              {/* Aberto: uma área invisível atrás do conjunto, para não fechar com o mouse entre as cartas */}
              {stack.open && (
                <div
                  className="absolute z-[19]"
                  style={{ ...spot(host, host, stack.dir < 0 ? -reach : 0, -h * 0.36), width: w + reach, height: h * 1.72 }}
                  {...fanHandlers(host.id)}
                />
              )}
              {list.map((c, i) => card(c, host, list.length - i))}
              {card(host, host, 0)}
            </Fragment>
          )
        })}
        {/* Caneta: traços de qualquer jogador neste campo (e, com a caneta na mão, onde desenhar) */}
        {player && <InkLayer board={player.id} facing={facing} />}
        {/* O mouse dos outros jogadores, com a carta que estão arrastando */}
        {player && <CursorLayer board={player.id} facing={facing} cardW={w} />}
      </div>
      {mine && player && !player.deck && (
        <div className="absolute inset-0 grid place-items-center">
          <button
            onClick={onPickDeck}
            className="font-display rounded-md btn-ember px-6 py-3 text-xl text-ink transition hover:brightness-110"
          >
            {t('Choose your deck')}
          </button>
        </div>
      )}
    </DropZone>
  )
}

/**
 * Pilha no canto do campo de um oponente (cemitério ou exílio): a carta de cima à mostra, a
 * quantidade e o ícone da zona. Clique abre a lista; passar o mouse amplia a carta de cima.
 */
/** Grimório de um oponente com o topo virado para cima: a carta de cima e quantas restam. */
function RevealedTop({ player, width }: { player: TablePlayer; width: number }) {
  const t = useT()
  const { preview } = useTable()
  const top = player.top!
  const label = t('Top of {name}’s library (revealed)', { name: player.name })
  return (
    <div
      title={label}
      aria-label={label}
      onMouseEnter={(e) => preview(top, e.clientX)}
      onMouseLeave={() => preview(null)}
      style={{ width, height: width * CARD_RATIO }}
      className="relative shrink-0 rounded-[6%] ring-2 ring-sky-400/70"
    >
      <CardImg
        src={smallImage(top.image)}
        alt={top.name}
        draggable={false}
        className="h-full w-full rounded-[6%] object-cover shadow-md shadow-black/60"
      />
      <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-ink px-1.5 py-px text-[0.65rem] font-bold whitespace-nowrap text-sky-300 ring-1 ring-sky-400/50">
        <Eye className="h-3 w-3" aria-hidden />
        {player.counts.library}
      </span>
    </div>
  )
}

/** Quantas cartas da pilha têm marcador ou nota (bolinha no canto da pilha). */
function MarkedDot({ cards }: { cards: TableCard[] | null | undefined }) {
  const t = useT()
  const n = (cards ?? []).filter((c) => c.note || c.counters).length
  if (!n) return null
  const label = t('{n} card(s) with counters or a note', { n })
  return (
    <span
      title={label}
      aria-label={label}
      className="pointer-events-none absolute -top-1.5 -right-1.5 z-10 grid h-4 min-w-4 place-items-center rounded-full bg-amber-300 px-1 text-[0.6rem] leading-none font-bold text-ink ring-1 ring-ink"
    >
      {n}
    </span>
  )
}

function BoardPile({
  player,
  zone,
  width,
  onOpen,
}: {
  player: TablePlayer
  zone: 'graveyard' | 'exile'
  width: number
  onOpen: (z: ZoneName) => void
}) {
  const t = useT()
  const { preview } = useTable()
  const count = player.counts[zone]
  const top = player[zone]?.at(-1)
  const Icon = zone === 'graveyard' ? Tombstone : Ban
  const label = t('View {zone} of {name}', { zone: zoneLabel(t, zone), name: player.name })
  return (
    <button
      type="button"
      disabled={!count}
      onClick={(e) => {
        e.stopPropagation()
        onOpen(zone)
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseEnter={(e) => top && preview(top, e.clientX)}
      onMouseLeave={() => preview(null)}
      title={label}
      aria-label={label}
      style={{ width, height: width * CARD_RATIO }}
      className="group relative shrink-0 rounded-[6%] border border-dashed border-parchment/20 bg-ink/40 transition enabled:hover:border-gold/70"
    >
      {top ? (
        <CardImg
          src={cardImage(top.image, width)}
          alt={top.name}
          draggable={false}
          className={`h-full w-full rounded-[6%] object-cover shadow-md shadow-black/60 ${zone === 'exile' ? 'opacity-80 saturate-50' : ''}`}
        />
      ) : (
        <Icon className="absolute inset-0 m-auto h-1/3 w-1/3 text-parchment/25" aria-hidden />
      )}
      <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-ink px-1.5 py-px text-[0.65rem] font-bold whitespace-nowrap text-parchment/90 ring-1 ring-line group-enabled:group-hover:text-gold">
        <Icon className="h-3 w-3" aria-hidden />
        {count}
      </span>
      <MarkedDot cards={player[zone]} />
    </button>
  )
}

/** Uma zona (grimório, comando, pilha virada, exílio, cemitério): carta do topo e quantidade. */
export function ZoneTile({
  player,
  zone,
  mine,
  onOpen,
  onLibrary,
  compact = false,
}: {
  player: TablePlayer
  zone: ZoneName
  mine: boolean
  onOpen: (z: ZoneName) => void
  /** Clique no seu grimório: abre o menu do deck */
  onLibrary: (x: number, y: number) => void
  /** Só o topo da carta, com o nome da zona por cima (mão compacta) */
  compact?: boolean
}) {
  const t = useT()
  const { send } = useTable()
  const count = player.counts[zone]
  const list = zone === 'library' ? null : (player[zone as 'graveyard'] as TableCard[] | null)
  // Grimório com o topo revelado: todos veem a carta de cima
  const top = zone === 'library' ? player.top : list?.at(-1)
  const hidden = (zone === 'library' && !top) || (zone === 'facedown' && !mine)
  const canOpen = zone !== 'library' && !hidden && count > 0
  const click = (e: MouseEvent) => {
    if (zone === 'library' && mine) {
      const r = e.currentTarget.getBoundingClientRect()
      onLibrary(r.left, r.top)
    } else if (canOpen) onOpen(zone)
  }
  return (
    <DropZone
      enabled={mine && !!player.deck}
      onCard={(card) => send({ type: 'move', card: card.id, to: zone, position: 'top' })}
      className={`flex w-[4.25rem] flex-col items-center rounded-md p-0.5 ${compact ? '' : 'gap-1'}`}
    >
      <button
        onClick={click}
        onContextMenu={(e) => {
          if (zone !== 'library' || !mine) return
          e.preventDefault()
          click(e)
        }}
        disabled={!(zone === 'library' && mine) && !canOpen}
        title={zone === 'library' && mine ? t('Library options') : zoneLabel(t, zone)}
        aria-label={zone === 'library' && mine ? t('Library options') : zoneLabel(t, zone)}
        className={`relative grid w-16 place-items-center border border-dashed border-parchment/15 enabled:hover:border-gold/60 ${
          compact ? 'h-12 place-items-start overflow-hidden rounded-md' : 'h-[5.6rem] rounded-[6%]'
        }`}
      >
        {count > 0 &&
          (hidden || !top ? (
            <CardBack width={62} sleeve={player} />
          ) : (
            <CardImg
              src={smallImage(top.image)}
              alt={top.name}
              className={`w-full rounded-[6%] object-cover ${compact ? 'object-top' : 'h-full'}`}
            />
          ))}
        {count > 0 && (
          <span
            className={`absolute rounded-full bg-ink px-1.5 text-[0.7rem] font-bold ring-1 ring-line ${
              compact ? 'top-0.5 right-0.5' : '-right-1.5 -bottom-1.5'
            }`}
          >
            {count}
          </span>
        )}
        {(zone === 'graveyard' || zone === 'exile') && <MarkedDot cards={list} />}
        {compact && (
          <span className="absolute inset-x-0 bottom-0 truncate bg-ink/80 px-0.5 text-center text-[0.55rem] tracking-wide text-parchment/70 uppercase">
            {zone === 'command' ? t('Command') : zone === 'facedown' ? t('Facedown') : zoneLabel(t, zone)}
          </span>
        )}
      </button>
      {!compact && (
        <span className="max-w-full truncate text-[0.62rem] tracking-wide text-parchment/50 uppercase">
          {zone === 'command' ? t('Command') : zone === 'facedown' ? t('Facedown') : zoneLabel(t, zone)}
        </span>
      )}
    </DropZone>
  )
}

/** Muitas cartas na mão: elas se sobrepõem para caber */

/** Uma linha do log, montada no idioma de quem lê. */
/**
 * Carta ampliada ao passar o mouse. Fica num componente à parte, que escuta só a prévia: passar o
 * mouse pelas cartas não redesenha a mesa inteira (com o campo cheio isso deixava tudo lento).
 * Mostra a versão mais nova da carta (ex.: uma nota escrita com o mouse em cima).
 */
export function PreviewHost({ players }: { players: TablePlayer[] | undefined }) {
  const preview = useHoverPreview()
  useEffect(() => () => setHoverPreview(null), []) // saiu da mesa: nada de prévia presa
  const live = preview
    ? ((players ?? []).flatMap((p) => p.battlefield).find((c) => c.id === preview.card.id) ?? preview.card)
    : null
  return <CardPreviewPanel card={live} side={preview?.side ?? 'right'} />
}

/** Selo de quem saiu da partida (desistiu ou foi eliminado), com a colocação */
export function OutBadge({ place, className = '' }: { place: number; className?: string }) {
  const { t, lang } = useI18n()
  return (
    <span
      title={t('Out of the game ({place} place)', { place: ordinal(place, lang) })}
      className={`rounded bg-red-900/90 px-1.5 py-0.5 text-[0.65rem] font-bold tracking-wide text-red-100 uppercase ${className}`}
    >
      OUT · {ordinal(place, lang)}
    </span>
  )
}
