import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowUpFromLine,
  ChevronDown,
  ChevronUp,
  Library,
  History,
  Eye,
  EyeOff,
  Crown,
  RefreshCw,
  RotateCcw,
  ScanEye,
  Search,
  Shuffle,
  Sparkles,
  Rows3,
  BookOpen,
  Plus,
  Megaphone,
  ThumbsUp,
  Mountain,
  Menu,
  Ban,
  Dice5,
  FerrisWheel,
  Globe2,
  Skull,
  ArrowDownWideNarrow,
  Coins,
  Palette,
  Shapes,
  SquareDashed,
  ListOrdered,
  HandHelping,
  Layers,
} from 'lucide-react'
import { ManaCost } from '../Mana'
import { ReactionButton } from './Reactions'
import { FanIcon, Tombstone } from '../../lib/icons'
import { ToolbarMenu } from './ToolbarMenu'
import { DiceMenu } from './TableExtras'
import { SoundboardButton } from './Soundboard'
import { HAND_CARD, updateTableSettings, useTableSettings } from '../../lib/tableSettings'
import { CardView, DropZone, IconButton, LibraryMenu } from './TableKit'
import { CARD_RATIO, useTable } from './tableUtils'
import { type TableCard, type TablePlayer, type ZoneName } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { arrangeAction } from '../../lib/arrangeGrid'
import { MAX_PILES, setPileWindow } from '../../lib/tablePiles'
import { ZoneTile } from './Board'
import { FAN_SCALE, fanHeight, SEAT_TEXT, overlapFor } from './tableLook'
import { HandFan } from './HandFan'
import { keepBackView } from './backView'

/** Faixa de baixo: zonas do jogador selecionado, sua mão e as ações (assistindo: a mão de quem você segue). */
export function HandBar({
  seat,
  player,
  me,
  onShowMine,
  onOpenZone,
  onPickDeck,
  onPeek,
  onTokens,
  onHelpers,
  onHistory,
  onAttractions,
  onExtraDeck,
  spectating,
  handNote,
  phaseBar,
  landsPlayed,
  onAskLibrary,
}: {
  seat: number
  player: TablePlayer | null
  me: TablePlayer | null
  /** Assistindo: só as zonas (sem mão nem ações) */
  spectating: boolean
  /** No lugar do aviso de mão escondida de quem assiste (rever a partida) */
  handNote?: string
  onShowMine: () => void
  onOpenZone: (z: ZoneName) => void
  onPickDeck: () => void
  onPeek: (n: number | null) => void
  onTokens: () => void
  /** Cartas de ajuda: Monarca, Iniciativa, O Anel, energia... */
  onHelpers: () => void
  onHistory: () => void
  /** Mini-grimório de Atrações (Myra the Magnificent e outras de Unfinity) */
  onAttractions?: () => void
  /** Deck de planos da mesa (Planechase) ou de esquemas (Archenemy) */
  onExtraDeck?: (mode: 'planes' | 'schemes') => void
  /** Fases do turno, à direita da faixa de ferramentas (logo acima das cartas) */
  phaseBar?: ReactNode
  /** Terrenos que você jogou neste turno (null: sem turno rolando, o botão some) */
  landsPlayed?: number | null
  /** Pedir uma carta do grimório de um oponente (só com oponentes na mesa) */
  onAskLibrary?: (mode: 'take' | 'play') => void
}) {
  const t = useT()
  const { send } = useTable()
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [topN, setTopN] = useState(3)
  // Menu do grimório (clique no seu deck)
  const [libMenu, setLibMenu] = useState<{ x: number; y: number } | null>(null)
  const closeLib = useCallback(() => setLibMenu(null), [])
  const mine = !!player && player.id === me?.id
  const hand = me?.hand ?? []
  const hasDeck = !!me?.deck
  // Carta que saiu da mão volta pela frente (o verso visto com L é só enquanto ela está lá)
  const handIds = hand.map((c) => c.id).join(',')
  useEffect(() => keepBackView(handIds ? handIds.split(',') : []), [handIds])
  // Muitas cartas na mão: elas se sobrepõem para caber
  const { handScale, compactHand, handFan: fan, handCosts, showSince, zonesSide } = useTableSettings()
  const compact = compactHand || fan // nos dois a mão mostra só uma parte das cartas
  const handW = Math.round(HAND_CARD * handScale * (fan ? FAN_SCALE : 1))
  const overlap = overlapFor(hand.length, handW)
  // Mão compacta (como no untap.in): aparece só o topo das cartas; a carta sob o mouse sobe inteira
  // por cima do campo. O resto fica cortado embaixo (clip-path deixa passar só para cima)
  const cardH = Math.round(handW * CARD_RATIO)
  const peekH = Math.max(48, Math.round(cardH * 0.42))
  const handBox = compact
    ? { style: fan ? { minHeight: fanHeight(handW) } : { height: peekH }, className: 'items-start overflow-visible [clip-path:inset(-100vh_0_0_0)]' }
    : { style: { minHeight: cardH + 10 }, className: 'items-center overflow-x-auto' }
  const lift = compact
    ? { style: { '--lift': `${-(cardH - peekH + 6)}px` } as CSSProperties, className: 'hover:z-40', card: 'group-hover/hand:translate-y-(--lift)' }
    : { style: {}, className: 'hover:z-10', card: 'group-hover/hand:-translate-y-2' }
  // A carta da sua mão, com o custo (e apagada se a sua mana não paga)
  const handCard = (c: TableCard) => (
    <div
      className={`relative ${
        handCosts && c.payable === false ? 'opacity-55 saturate-50 transition hover:opacity-100 hover:saturate-100' : ''
      }`}
    >
      <CardView card={c} zone="hand" mine width={handW} menuOnClick />
      {handCosts && c.cost && (
        <HandCost cost={c.cost} payable={!!c.payable} onPay={() => send({ type: 'pay', card: c.id })} />
      )}
    </div>
  )
  const btn =
    'rounded-md border border-line px-2.5 py-1 text-xs transition enabled:hover:border-parchment/40 enabled:hover:bg-parchment/10 disabled:opacity-40'
  // Mostrar a mão: para quem (nomes) e os outros jogadores sentados
  const { players } = useTable()
  const others = players.filter((p) => p.id !== me?.id)
  const shownTo = new Set(me?.hand_shown ?? [])
  const toSpectators = !!me?.hand_spectators
  const shownNames = [
    others.length > 1 && others.every((p) => shownTo.has(p.id))
      ? t('everyone')
      : others
          .filter((p) => shownTo.has(p.id))
          .map((p) => p.name)
          .join(', '),
    toSpectators ? t('spectators') : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const handVisible = shownTo.size > 0 || toSpectators

  return (
    <div className="flex flex-col border-t border-line">
      {/* Ações numa linha só, acima das zonas e da mão (como no untap.in): a mão ganha a largura toda */}
      {!spectating && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line/60 px-3 py-1">
          {/* Começo da partida: só aparece até você passar o primeiro turno */}
          {hasDeck && me?.opening && (hand.length === 0 ? !!me.counts.library : true) && (
            <button
              className="rounded-md border border-gold/60 bg-gold/15 px-2.5 py-1 text-xs font-semibold text-gold transition hover:bg-gold/25"
              onClick={() => send(hand.length === 0 ? { type: 'draw', n: 7 } : { type: 'mulligan' })}
              title={hand.length === 0 ? undefined : t('Hotkey: M')}
            >
              {hand.length === 0 ? t('Draw opening hand') : t('Mulligan')}
            </button>
          )}
          <IconButton
            icon={ArrowUpFromLine}
            label={t('Draw a card')}
            hotkey="C"
            disabled={!hasDeck || !me?.counts.library}
            onClick={() => send({ type: 'draw', n: 1 })}
          />
          <IconButton
            icon={RefreshCw}
            label={t('Untap all')}
            hotkey="X"
            disabled={!hasDeck}
            onClick={() => send({ type: 'untap_all' })}
          />
          {/* Grimório: embaralhar, procurar, olhar o topo */}
          <ToolbarMenu
            icon={BookOpen}
            label={t('Library')}
            disabled={!hasDeck}
            rows={[
              { icon: Shuffle, label: t('Shuffle library'), hotkey: 'V', onClick: () => send({ type: 'shuffle' }) },
              {
                icon: Search,
                label: t('Search library'),
                hotkey: 'F',
                disabled: !me?.counts.library,
                onClick: () => onPeek(null),
              },
              {
                icon: ScanEye,
                label: t('Scry: look at the top {n}', { n: topN }),
                hotkey: 'G',
                disabled: !me?.counts.library,
                onClick: () => onPeek(topN),
              },
              {
                icon: ListOrdered,
                label: t('Reveal until found (cascade, discover)'),
                disabled: !me?.counts.library,
                onClick: () => send({ type: 'reveal_next' }),
              },
              ...(onAskLibrary
                ? [
                    { icon: HandHelping, label: t('Take from an opponent’s library…'), onClick: () => onAskLibrary('take') },
                    { icon: Layers, label: t('Play the top of an opponent’s library…'), onClick: () => onAskLibrary('play') },
                  ]
                : []),
            ]}
            extra={() => (
              <label className="flex items-center gap-2 border-t border-line px-3 pt-1.5 pb-1 text-xs text-parchment/60">
                {t('How many cards')}
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={topN}
                  onChange={(e) => setTopN(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="ml-auto w-12 rounded border border-line bg-transparent px-1 py-0.5 text-center"
                />
              </label>
            )}
          />
          {/* Campo: fichas, cartas de ajuda e organizar */}
          <ToolbarMenu
            icon={Plus}
            label={t('Add to the battlefield')}
            disabled={!me}
            rows={[
              { icon: Sparkles, label: t('Create token'), hotkey: 'W', onClick: onTokens },
              { icon: Crown, label: t('Board helpers (Monarch, Initiative, The Ring, energy…)'), onClick: onHelpers },
              {
                icon: Rows3,
                label: t('Arrange your battlefield in rows'),
                hotkey: 'A',
                disabled: !hasDeck || !me?.battlefield.length,
                onClick: () => send(arrangeAction()),
              },
              {
                icon: SquareDashed,
                label: t('Add a box (command zone, combat…)'),
                disabled: (me?.boxes.length ?? 0) >= 6,
                onClick: () =>
                  send({
                    type: 'box_add',
                    // No meio do campo, longe do quadro do comandante (canto de cima à esquerda)
                    x: 0.34 + 0.05 * ((me?.boxes.length ?? 0) % 4),
                    y: 0.06 + 0.05 * ((me?.boxes.length ?? 0) % 4),
                    w: 0.32,
                    h: 0.42,
                    label: me?.boxes.length ? t('Box') : t('Combat'),
                  }),
              },
              {
                icon: Layers,
                label: t('Make a pile (face up or down, yours or shared)…'),
                disabled: !hasDeck || (me?.piles?.length ?? 0) >= MAX_PILES,
                onClick: () => setPileWindow({ mode: 'new', cards: [] }),
              },
              {
                icon: FerrisWheel,
                label: t('Attraction deck (Unfinity)…'),
                disabled: !hasDeck,
                onClick: () => onAttractions?.(),
              },
              { icon: Globe2, label: t('Planar deck (Planechase)…'), onClick: () => onExtraDeck?.('planes') },
              { icon: Skull, label: t('Scheme deck (Archenemy)…'), onClick: () => onExtraDeck?.('schemes') },
            ]}
          />
          {/* Ordenar a mão: terrenos sempre por último */}
          <ToolbarMenu
            icon={ArrowDownWideNarrow}
            label={t('Sort your hand')}
            disabled={!hasDeck || hand.length < 2}
            rows={[
              { icon: Shapes, label: t('By type'), onClick: () => send({ type: 'sort_hand', by: 'type' }) },
              { icon: Palette, label: t('By color'), onClick: () => send({ type: 'sort_hand', by: 'color' }) },
              { icon: Coins, label: t('By mana value'), onClick: () => send({ type: 'sort_hand', by: 'cost' }) },
            ]}
          />
          {/* Carta aleatória da mão: o servidor sorteia e todos veem a animação do sorteio */}
          <ToolbarMenu
            icon={Dice5}
            label={t('Random card from your hand')}
            disabled={!hasDeck || !hand.length}
            rows={[
              {
                icon: Eye,
                label: t('Reveal a random card from your hand'),
                onClick: () => send({ type: 'random_hand', to: 'reveal' }),
              },
              {
                icon: Tombstone,
                label: t('Discard at random'),
                onClick: () => send({ type: 'random_hand', to: 'graveyard' }),
              },
              {
                icon: Ban,
                label: t('Exile a random card from your hand'),
                onClick: () => send({ type: 'random_hand', to: 'exile' }),
              },
            ]}
          />
          {/* Atrações: aparece com o mini-grimório montado */}
          {hasDeck && !!me?.attraction_total && (
            <ToolbarMenu
              icon={FerrisWheel}
              label={t('Attractions ({n} in the deck)', { n: me.attractions ?? 0 })}
              rows={[
                {
                  icon: FerrisWheel,
                  label: t('Open an Attraction'),
                  disabled: !me.attractions,
                  onClick: () => send({ type: 'open_attraction' }),
                },
                { text: 'd6', label: t('Roll to visit your Attractions'), onClick: () => send({ type: 'visit' }) },
                { icon: Library, label: t('Change Attraction deck…'), onClick: () => onAttractions?.() },
              ]}
            />
          )}
          {/* Arqui-inimigo: aparece com o deck de esquemas montado */}
          {!!me?.schemes && (
            <ToolbarMenu
              icon={Skull}
              label={t('Schemes ({n} in the deck)', { n: me.schemes })}
              rows={[
                { icon: Skull, label: t('Set a scheme in motion'), onClick: () => send({ type: 'scheme' }) },
                { icon: Library, label: t('Change scheme deck…'), onClick: () => onExtraDeck?.('schemes') },
              ]}
            />
          )}
          {me && <DiceMenu />}
          {me && landsPlayed != null && (
            <button
              type="button"
              aria-pressed={landsPlayed > 0}
              onClick={() => send({ type: 'land', played: landsPlayed === 0 })}
              title={
                landsPlayed > 0
                  ? t('You already played a land this turn (click to unmark)')
                  : t('No land played this turn yet (playing one from your hand marks it; click to mark)')
              }
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition ${
                landsPlayed > 0
                  ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-line text-parchment/75 hover:border-parchment/40 hover:bg-parchment/10'
              }`}
            >
              <Mountain className="h-4 w-4" aria-hidden />
              {landsPlayed > 0
                ? landsPlayed > 1
                  ? t('Land played ×{n}', { n: landsPlayed })
                  : t('Land played')
                : t('Land: not yet')}
            </button>
          )}
          <span className="relative">
            <IconButton
              icon={Eye}
              label={t('Show your hand to…')}
              active={handVisible}
              disabled={!hasDeck}
              onClick={() => setShowMenu(!showMenu)}
            />
            {showMenu && (
              <ShowHandMenu
                others={others}
                shownTo={shownTo}
                toSpectators={toSpectators}
                onToggle={(to, show) => send({ type: 'show_hand', to, show })}
                onClose={() => setShowMenu(false)}
              />
            )}
          </span>
          {/* Liga e desliga na hora (as mesmas opções das configurações, só para você) */}
          <IconButton
            icon={Coins}
            label={handCosts ? t('Hide the costs and the Pay button') : t('Show the costs and the Pay button')}
            hotkey="Shift + M"
            active={handCosts}
            onClick={() => updateTableSettings({ handCosts: !handCosts })}
          />
          <IconButton
            icon={History}
            label={showSince ? t('Hide the turn badge on every card') : t('Show the turn each card arrived (on every card)')}
            hotkey="Shift + T"
            active={showSince}
            onClick={() => updateTableSettings({ showSince: !showSince })}
          />
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          {/* Avisos rápidos para a mesa (como no untap.in) */}
          <IconButton
            icon={Megaphone}
            label={t('Alert: wait, I have a response')}
            tone="danger"
            disabled={!me}
            onClick={() => send({ type: 'signal', what: 'alert' })}
          />
          <IconButton
            icon={ThumbsUp}
            label={t('No response: go ahead')}
            disabled={!me}
            onClick={() => send({ type: 'signal', what: 'ok' })}
          />
          <ReactionButton disabled={!me} />
          <SoundboardButton disabled={!me} />
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          {!hasDeck && (
            <button className={btn} disabled={!me} onClick={onPickDeck}>
              {t('Choose your deck')}
            </button>
          )}
          {/* Partida: deck, histórico, recomeçar e encerrar */}
          <ToolbarMenu
            icon={Menu}
            label={t('Game')}
            disabled={!me}
            active={confirmRestart}
            rows={[
              ...(hasDeck ? [{ icon: Library, label: t('Change deck'), onClick: onPickDeck }] : []),
              { icon: History, label: t('Game history (go back to a moment)'), onClick: onHistory },
              {
                icon: RotateCcw,
                label: confirmRestart ? t('Click again to restart') : t('Restart game'),
                disabled: !hasDeck,
                tone: 'danger' as const,
                stay: !confirmRestart,
                onClick: () => {
                  if (!confirmRestart) {
                    setConfirmRestart(true)
                    setTimeout(() => setConfirmRestart(false), 3000)
                    return
                  }
                  setConfirmRestart(false)
                  send({ type: 'restart' })
                },
              },
            ]}
          />
          {phaseBar && <div className="ml-auto w-full max-w-[30rem] min-w-[16rem]">{phaseBar}</div>}
        </div>
      )}
      {spectating && phaseBar && (
        <div className="flex justify-end border-b border-line/60 px-3 py-1">
          <div className="w-full max-w-[30rem]">{phaseBar}</div>
        </div>
      )}
      <div className={`flex items-stretch gap-3 px-3 py-2 ${zonesSide === 'right' ? 'flex-row-reverse' : ''}`}>
        <div className="flex flex-col">
          <p className="mb-1 flex items-center gap-2 text-[0.7rem] font-semibold tracking-wide uppercase">
            <span className={SEAT_TEXT[seat - 1]}>{t('Zones · {name}', { name: player?.name ?? '—' })}</span>
            {!mine && me && (
              <button
                onClick={onShowMine}
                className="font-normal text-parchment/50 normal-case underline hover:text-gold"
              >
                {t('Show my zones')}
              </button>
            )}
          </p>
          <div className="flex gap-1">
            {player ? (
              (['library', 'facedown', 'exile', 'graveyard'] as const).map((z) => (
                <ZoneTile
                  key={z}
                  player={player}
                  zone={z}
                  mine={mine}
                  onOpen={onOpenZone}
                  onLibrary={(x, y) => setLibMenu({ x, y })}
                  compact={compact && !fan} // no leque há altura para as zonas inteiras
                />
              ))
            ) : (
              <p className="text-xs text-parchment/40">{t('Open seat')}</p>
            )}
          </div>
        </div>

        {/* Seta entre as zonas e a mão: mão e zonas inteiras, ou compactas (só o topo das cartas) */}
        <div className="flex w-6 shrink-0 flex-col gap-1 self-stretch">
        <button
          type="button"
          onClick={() => updateTableSettings({ compactHand: !compact, handFan: false })}
          title={compact ? t('Show the whole hand') : t('Compact hand (more room for the battlefield)')}
          aria-label={compact ? t('Show the whole hand') : t('Compact hand (more room for the battlefield)')}
          aria-pressed={!compact}
          className="flex min-h-0 flex-1 items-center justify-center rounded-md border border-line text-parchment/60 transition hover:border-gold/60 hover:text-gold"
        >
          {compact ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
        </button>
        <button
          type="button"
          onClick={() => updateTableSettings({ handFan: !fan })}
          title={fan ? t('Hand side by side') : t('Hand in a fan')}
          aria-label={t('Hand in a fan')}
          aria-pressed={fan}
          className={`flex min-h-0 flex-1 items-center justify-center rounded-md border transition hover:border-gold/60 hover:text-gold ${
            fan ? 'border-gold/60 bg-gold/15 text-gold' : 'border-line text-parchment/60'
          }`}
        >
          <FanIcon className="h-4 w-4" aria-hidden />
        </button>
        </div>

        {libMenu && me && (
          <LibraryMenu
            x={libMenu.x}
            y={libMenu.y}
            player={me}
            onClose={closeLib}
            onPeek={onPeek}
            onPickDeck={onPickDeck}
            onAskLibrary={onAskLibrary}
          />
        )}
        {/* Assistindo: a mão de quem você segue, se ele estiver mostrando para quem assiste */}
        {spectating && player && (
          <div
            style={handBox.style}
            className={`relative flex min-w-48 flex-1 rounded-md border border-dashed border-parchment/10 px-2 ${handBox.className}`}
            aria-label={t('{name}’s hand', { name: player.name })}
          >
            {player.hand ? (
              player.hand.length === 0 ? (
                <span className="w-full text-center text-xs text-parchment/30">{t('Empty hand.')}</span>
              ) : fan ? (
                <HandFan items={player.hand} width={handW}>
                  {(c) => <CardView card={c} zone="hand" mine={false} width={handW} />}
                </HandFan>
              ) : (
                player.hand.map((c, i) => (
                  <div
                    key={c.id}
                    style={{ ...lift.style, marginLeft: i ? overlapFor(player.hand!.length, handW) : 0 }}
                    className={`group/hand relative ${lift.className}`}
                  >
                    <div className={`transition-transform ${lift.card}`}>
                      <CardView card={c} zone="hand" mine={false} width={handW} />
                    </div>
                  </div>
                ))
              )
            ) : (
              <span className="flex w-full items-center justify-center gap-1.5 text-center text-xs text-parchment/35">
                <EyeOff className="h-3.5 w-3.5" aria-hidden />
                {handNote ??
                  t('{name} has {n} card(s) in hand (hidden from spectators)', {
                    name: player.name,
                    n: player.counts.hand,
                  })}
              </span>
            )}
          </div>
        )}
        {!spectating && (
          <>
            <DropZone
              enabled={hasDeck}
              onCard={(card) => send({ type: 'move', card: card.id, to: 'hand' })}
              style={handBox.style}
              className={`relative flex min-w-48 flex-1 rounded-md border border-dashed px-2 ${handBox.className} ${
                handVisible ? 'border-sky-400/50' : 'border-parchment/10'
              }`}
              aria-label={t('Your hand')}
            >
              {handVisible && (
                <span className="pointer-events-none absolute top-0.5 left-2 z-20 flex items-center gap-1 rounded bg-ink/90 px-1.5 py-px text-[0.65rem] font-semibold text-sky-300 ring-1 ring-sky-400/50">
                  <Eye className="h-3 w-3" aria-hidden />
                  {t('Visible to {names}', { names: shownNames })}
                </span>
              )}
              {hand.length === 0 ? (
                <span className="w-full self-center text-center text-xs text-parchment/30">
                  {hasDeck ? t('Your hand is empty.') : t('Your hand')}
                </span>
              ) : fan ? (
                <HandFan items={hand} width={handW}>
                  {handCard}
                </HandFan>
              ) : (
                hand.map((c, i) => (
                  <div
                    key={c.id}
                    style={{ ...lift.style, marginLeft: i ? overlap : 0 }}
                    className={`group/hand relative ${lift.className}`}
                  >
                    {/* Quem recebe o mouse é a caixa parada; só a carta de dentro sobe. Se a própria
                        carta subisse, saía de baixo do mouse pela borda e voltava, piscando */}
                    <div className={`transition-transform ${lift.card}`}>{handCard(c)}</div>
                  </div>
                ))
              )}
            </DropZone>

          </>
        )}
      </div>
    </div>
  )
}

/**
 * Menu "Mostrar a mão para…": cada jogador e quem está assistindo (escondida deles por padrão)
 * ligam/desligam; "Todos" e "Esconder de todos".
 */
function ShowHandMenu({
  others,
  shownTo,
  toSpectators,
  onToggle,
  onClose,
}: {
  others: { id: number; name: string; seat: number }[]
  shownTo: Set<number>
  /** Mostrando para quem está assistindo */
  toSpectators: boolean
  onToggle: (to: number | null | 'spectators', show: boolean) => void
  onClose: () => void
}) {
  const t = useT()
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
  const all = others.every((p) => shownTo.has(p.id))
  const row =
    'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-sm transition hover:bg-parchment/10 hover:text-gold'
  return (
    <div
      role="menu"
      aria-label={t('Show your hand to…')}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute right-0 bottom-full z-50 mb-2 w-56 rounded-lg border border-line bg-surface p-1 shadow-2xl shadow-black/70"
    >
      <p className="px-2.5 pt-1 pb-1.5 text-[0.7rem] text-parchment/50">
        {t('They see your hand live until you hide it.')}
      </p>
      {others.map((p) => {
        const on = shownTo.has(p.id)
        return (
          <button
            key={p.id}
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => onToggle(p.id, !on)}
            className={row}
          >
            {on ? (
              <Eye className="h-4 w-4 text-sky-300" aria-hidden />
            ) : (
              <EyeOff className="h-4 w-4 text-parchment/40" aria-hidden />
            )}
            <span className={`truncate ${SEAT_TEXT[p.seat - 1]}`}>{p.name}</span>
          </button>
        )
      })}
      {others.length > 1 && !all && (
        <button role="menuitem" onClick={() => onToggle(null, true)} className={`${row} border-t border-line`}>
          {t('Show to all players')}
        </button>
      )}
      <button
        role="menuitemcheckbox"
        aria-checked={toSpectators}
        onClick={() => onToggle('spectators', !toSpectators)}
        className={`${row} ${others.length ? 'border-t border-line' : ''}`}
      >
        {toSpectators ? (
          <Eye className="h-4 w-4 text-sky-300" aria-hidden />
        ) : (
          <EyeOff className="h-4 w-4 text-parchment/40" aria-hidden />
        )}
        <span className="truncate">{t('Spectators')}</span>
      </button>
      {(shownTo.size > 0 || toSpectators) && (
        <button
          role="menuitem"
          onClick={() => {
            if (shownTo.size > 0) onToggle(null, false)
            if (toSpectators) onToggle('spectators', false)
          }}
          className={row}
        >
          {t('Hide from everyone')}
        </button>
      )}
    </div>
  )
}

/**
 * Mãos que outros jogadores estão mostrando para você: um painel pequeno no canto (ao vivo).
 * Dá para recolher; volta a abrir sozinho se a pessoa mostrar de novo.
 */
export function RevealedHands({ players, you }: { players: TablePlayer[]; you: number }) {
  const t = useT()
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const showing = players.filter((p) => p.id !== you && p.hand !== null)
  // Parou de mostrar: na próxima vez o painel abre de novo
  const ids = showing.map((p) => p.id).join(',')
  const [seen, setSeen] = useState(ids)
  if (seen !== ids) {
    setSeen(ids)
    setCollapsed((prev) => new Set([...prev].filter((id) => showing.some((p) => p.id === id))))
  }
  if (!showing.length) return null
  return (
    <div className="fixed bottom-44 left-16 z-40 [.chat-left_&]:lg:left-[21rem] flex max-w-[min(40rem,calc(100vw-6rem))] flex-col gap-2">
      {showing.map((p) => {
        const closed = collapsed.has(p.id)
        const toggle = () =>
          setCollapsed((prev) => {
            const next = new Set(prev)
            if (closed) next.delete(p.id)
            else next.add(p.id)
            return next
          })
        return (
          <div
            key={p.id}
            role="region"
            aria-label={t('{name}’s hand', { name: p.name })}
            className="rounded-xl border border-sky-400/50 bg-ink/95 p-2 shadow-2xl shadow-black"
          >
            <button onClick={toggle} className="flex w-full items-center gap-1.5 text-xs font-semibold text-sky-300">
              <Eye className="h-3.5 w-3.5" aria-hidden />
              {t('{name} is showing you their hand ({n})', { name: p.name, n: p.hand!.length })}
              <span className="ml-auto text-parchment/50">{closed ? t('Show') : t('Hide')}</span>
            </button>
            {!closed && (
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                {p.hand!.length === 0 ? (
                  <span className="text-xs text-parchment/40">{t('Empty hand.')}</span>
                ) : (
                  p.hand!.map((c) => <CardView key={c.id} card={c} zone="hand" mine={false} width={72} />)
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Custo da carta da mão, no alto: com a sua mana dando para pagar, o botão Pagar vira os terrenos
 * certos (e usa a mana em aberto) num clique.
 */
function HandCost({ cost, payable, onPay }: { cost: string; payable: boolean; onPay: () => void }) {
  const t = useT()
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[-0.55rem] flex flex-col items-center gap-0.5">
      <span className="rounded-full bg-ink/90 px-1 py-px text-[0.7rem] shadow shadow-black/70 ring-1 ring-line">
        <ManaCost cost={cost} />
      </span>
      {payable && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onPay()
          }}
          title={t('Pay the cost: taps the right lands')}
          className="pointer-events-auto hidden items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[0.65rem] font-bold text-ink shadow shadow-black/70 group-hover/hand:inline-flex hover:brightness-110"
        >
          <Coins className="h-3 w-3" aria-hidden />
          {t('Pay')}
        </button>
      )}
    </div>
  )
}
