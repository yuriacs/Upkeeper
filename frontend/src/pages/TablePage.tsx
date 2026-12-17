import '../i18n/ptTable' // traduções da mesa (carregam junto com esta página)
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Bot,
  ArrowDownFromLine,
  ArrowUpFromLine,
  Ban,
  Hand,
  RotateCw,
  Layers,
  X,
  Keyboard,
  Power,
  Settings,
  Undo2,
  Eye,
  LogOut,
  LayoutPanelLeft,
  RectangleHorizontal,
  RotateCcw,
  Share2,
  Trophy,
  Volume2,
  VolumeX,
  UserPlus,
  Swords,
  Check,
  ClipboardList,
  Crosshair,
  Flag,
  PenLine,
} from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { playstyleLabel } from '../lib/playstyles'
import { hasRules, ruleChips } from '../lib/tableRules'
import {
  GameOverOverlay,
  LogSounds,
  RandomPickOverlay,
  RevealOverlay,
  SignalBanner,
  TargetArrows,
} from '../components/table/TableExtras'
import { RollOverlay, StartRollOverlay } from '../components/table/RollOverlay'
import { SoundboardPlayer } from '../components/table/Soundboard'
import { PhaseBar } from '../components/table/PhaseBar'
import type { TurnPhase } from '../hooks/useTableSocket'
import { useDeckImagePreload } from '../hooks/useDeckImagePreload'
import { useTableHotkeys } from '../hooks/useTableHotkeys'
import { isMuted, setMuted } from '../lib/tableSounds'
import { getTableSettings, updateTableSettings, useTableSettings } from '../lib/tableSettings'
import { prefetchOracle } from '../lib/oracleText'
import { setHoverPreview } from '../lib/hoverPreview'
import { RandomBottom, RandomTop, Tombstone } from '../lib/icons'
import { actionText, wonText } from '../components/table/logText'
import {
  actLabel,
  affectsOthers,
  findTokenImage,
  tokenDraft,
  needsAmount,
  needsTarget,
  targetsPlayer,
  type CardAct,
} from '../components/table/cardActs'
import { helperByName, loadHelperImages } from '../components/table/helpers'
import { tokenImage, useTokenArts } from '../lib/tokenArts'
import { findCustomToken } from '../lib/customTokens'
import type { CardSpec } from '../lib/cardRender'
import { useQueryClient } from '@tanstack/react-query'
import { dueTriggers, TriggerPanel, type TriggerWhen } from '../components/table/TriggerReminders'
import { CardMenu, IconButton, ZoneViewer } from '../components/table/TableKit'
import {
  TableCtx,
  type HoverTarget,
  type MenuTarget,
  type PickMode,
  pointer,
  TEAM_CHIP,
} from '../components/table/tableUtils'
import { useTableSocket, type TableCard, type TablePlayer, type TableState, type ZoneName } from '../hooks/useTableSocket'
import { takeTableDeck } from '../lib/newTable'
import { useTitle } from '../hooks/useTitle'
import { useI18n, useT } from '../lib/i18n'
import { lazyPart } from '../lib/lazyPage'
import { callAttention } from '../lib/attention'
import { readJSON, writeJSON } from '../lib/storage'
import { Board, PreviewHost } from '../components/table/Board'
import { HandBar, RevealedHands } from '../components/table/HandBar'
import { PlayerPanel, TurnClock } from '../components/table/PlayerPanel'
import { CloseBanner, ControlRequests, EndBanner, IdleWarning, ImageOutage, StartWait, TurnPrompt, UndoBanner } from '../components/table/TableBanners'
import { PileWindows } from '../components/table/FieldPiles'
import { setPileWindow } from '../lib/tablePiles'
import { RevealStrip } from '../components/table/RevealStrip'
import { ReactionLayer } from '../components/table/Reactions'
import { tableText } from '../lib/tableText'
import { LibraryPickDialog, LibraryRequestBanners, LibraryRequestDialog } from '../components/table/LibraryRequests'
import { TableLog } from '../components/table/TableLog'
import { NO_PLAYERS, VIEW_KEY, VIEW_MODES, opponentGrid, type ViewMode } from '../components/table/tableLook'
import RulingsDialog from '../components/RulingsDialog'
import { setCursorTable, trackCursor } from '../lib/tableCursors'
import { setInkSender, togglePen, usePen } from '../lib/tableInk'

/*
 * Mesa virtual — Fase 1 do roadmap: cartas de verdade.
 * O servidor guarda a partida e manda a cada jogador a própria visão (mão e grimório dos outros
 * só como quantidade). Arraste as suas cartas entre o campo, a mão e as zonas; botão direito
 * abre o menu da carta; dois cliques viram/desviram no campo.
 */

export default function TablePage() {
  const { code } = useParams()
  return code ? (
    <TableRoom code={code.toUpperCase()} />
  ) : (
    <Suspense fallback={null}>
      <TableLobby />
    </Suspense>
  )
}

// Carregam só quando precisam: a tela das mesas (sem código na URL) e as janelas que abrem pouco
const TableLobby = lazy(() => import('./TableLobby'))
const TableSettingsDialog = lazy(() => import('../components/table/TableSettings'))
const DeckPicker = lazy(() => import('../components/table/DeckPicker'))
const InviteFriends = lazy(() => import('../components/table/InviteFriends').then((m) => ({ default: m.InviteFriends })))
// Janelas que alguém abre (grimório, fichas, ações de carta, atalhos, encerrar, sair, histórico):
// fora do pacote da mesa, baixadas uns segundos depois de ela abrir (ou na hora, se abrirem antes)
const dialogs = () => import('../components/table/TableDialogs')
const LibraryViewer = lazyPart(() => dialogs().then((m) => m.LibraryViewer))
const TokenPicker = lazyPart(() => dialogs().then((m) => m.TokenPicker))
const QuantityDialog = lazyPart(() => dialogs().then((m) => m.QuantityDialog))
const ConfirmActionDialog = lazyPart(() => dialogs().then((m) => m.ConfirmActionDialog))
const SearchPickDialog = lazyPart(() => dialogs().then((m) => m.SearchPickDialog))
const GraveyardPickDialog = lazyPart(() => dialogs().then((m) => m.GraveyardPickDialog))
const HotkeyHelp = lazyPart(() => dialogs().then((m) => m.HotkeyHelp))
const EndGameDialog = lazyPart(() => dialogs().then((m) => m.EndGameDialog))
const LeaveDialog = lazyPart(() => dialogs().then((m) => m.LeaveDialog))
const AttractionDeckDialog = lazyPart(() => import('../components/table/AttractionDeck').then((m) => m.AttractionDeckDialog))
const ExtraDeckDialog = lazyPart(() => import('../components/table/ExtraDecks').then((m) => m.ExtraDeckDialog))
import { StackPanel } from '../components/table/StackPanel'
const ExtraDecksPanel = lazyPart(() => import('../components/table/ExtraDecks').then((m) => m.ExtraDecksPanel))
/** Registros que aparecem no meio da tela por uns segundos (carta revelada, Atração, plano, esquema) */
const REVEAL_KINDS = new Set(['reveal', 'visit', 'attraction_open', 'planes', 'planeswalk', 'planar_roll', 'scheme'])
const HistoryDialog = lazyPart(() => import('../components/table/HistoryDialog').then((m) => m.HistoryDialog))

/**
 * Segundos que faltam de um prazo que o servidor mandou em segundos (null: sem prazo). `source` é o
 * objeto que traz o prazo: uma versão nova dele (o prazo recomeçou) reinicia a contagem mesmo
 * quando os segundos são iguais aos da mensagem anterior.
 */
function useCountdown(seconds: number | null | undefined, source?: object | null) {
  const [end, setEnd] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setEnd(seconds == null ? null : Date.now() + seconds * 1000)
    setNow(Date.now())
  }, [seconds, source])
  useEffect(() => {
    if (end == null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [end])
  return end == null ? null : Math.max(0, Math.ceil((end - now) / 1000))
}

const ERRORS: Record<string, string> = {
  offline: 'Reconnecting to the table… Try again in a moment.',
  no_pilot_key: 'Create your AI first: My account → My AI.',
  not_supporter: 'My AI is for supporters: see the Support page.',
  ai_host_only: 'Only the person who opened the table can bring their AI.',
  ai_not_here: 'AIs can only sit at casual tables (not tournaments, online rooms, drafts or Two-Headed Giant).',
  ai_already: 'This table already has an AI.',
  table_full: 'No free seat for the AI.',
  library_empty: 'Your library is empty.',
  deck_not_found: 'Deck not found.',
  deck_too_big: 'This deck has too many cards for a table.',
  sealed_only: 'In a pre-release game you play the deck you built with your kit.',
  no_deck: 'Choose a deck first.',
  not_your_card: 'You can only move your own cards.',
  spectating: 'You are watching this table.',
  not_controller: 'Only the player who controls this card can do that. Ask for control in the card menu.',
  control_pending: 'Someone already asked for control of this card.',
  already_yours: 'You already control this card.',
  no_control_request: 'That control request is no longer open.',
  nothing_to_undo: 'Nothing of yours to undo.',
  undo_conflict: 'Can’t undo: someone changed those cards after your action.',
  undo_pending: 'There is already an undo request waiting for an answer.',
  // Regras da mesa (bracket, tutores, valor): o deck não serve
  rule_bracket: 'This deck’s bracket is above what this table allows.',
  rule_bracket_unknown: 'This table limits the bracket, and this deck’s bracket is not known yet. Try again in a moment.',
  rule_tutors: 'This deck has more tutors than this table allows.',
  rule_price: 'This deck is worth more than this table allows.',
  // Fim de partida com confirmação
  end_needs_player: 'Another player needs to be at the table to confirm the result.',
  end_pending: 'There is already a request to end the game waiting for an answer.',
  no_end_request: 'That request to end the game is no longer open.',
  // Mesa de torneio
  tournament_winner: 'A tournament match needs a winner.',
  bad_placings: 'Put every player at the table in finishing order.',
  teammate_vote: 'Your partner asked: a player from the other pair confirms.',
  start_wait: 'The match starts when the whole pod is seated, or 5 minutes after the second player sits down.',
  close_pending: 'There is already a request to close the table waiting for an answer.',
  no_close_request: 'That request to close the table is no longer open.',
  // Atalhos de carta
  not_on_battlefield: 'Put this card on the battlefield to use its shortcut.',
  not_in_hand: 'Use this spell’s shortcut from your hand, graveyard, exile or the battlefield.',
  bad_amount: 'Choose how many first.',
  bad_pick: 'Those cards don’t fit this search. Try again.',
  bad_target: 'That can’t be the target of this shortcut.',
  bad_token: 'Couldn’t find the token’s image. Create it from the Tokens window.',
  too_many_tokens: 'Too many tokens on the table.',
  bad_action: 'This card no longer has that shortcut. Reload the deck to update it.',
  card_missing: 'That card is no longer there.',
  // Cemitério e exílio, mão aleatória e Atrações
  not_in_pile: 'Counters and notes go on cards in your graveyard or exile.',
  bad_counter: 'Counter names use up to 16 letters or numbers.',
  hand_empty: 'Your hand is empty.',
  no_attractions: 'Your Attraction deck is empty.',
  bad_attractions: 'Couldn’t load those Attractions. Pick them again in the Attraction deck window.',
  no_planes: 'There is no planar deck on this table.',
  bad_planes: 'Couldn’t load those planes. Pick them again in the planar deck window.',
  no_schemes: 'Your scheme deck is empty.',
  bad_schemes: 'Couldn’t load those schemes. Pick them again in the scheme deck window.',
  not_on_stack: 'That is no longer on the stack.',
  stack_empty: 'The stack is empty: nothing to counter.',
  stack_full: 'The stack is full. Resolve something first.',
  bad_ability: 'Pick a card or write what the ability does.',
  // Pagar, ordenar, revelar até achar, grimório de outro jogador e caixas
  cant_pay: 'Your untapped lands and open mana don’t pay that cost.',
  bad_sort: 'Choose how to sort your hand.',
  nothing_revealed: 'No cards revealed.',
  too_many_revealed: 'That’s a lot of revealed cards: put the rest on the bottom first.',
  bad_player: 'That player isn’t at the table.',
  library_pending: 'There is already a request for that library. Wait for the answer.',
  no_library_request: 'That request is over.',
  too_many_boxes: 'Up to 6 boxes on your battlefield.',
  no_box: 'That box is gone.',
  no_pile: 'That pile is gone.',
  pile_private: 'Only its owner can use that pile.',
  pile_empty: 'That pile is empty.',
  bad_pile_card: 'Commanders, tokens and Attractions can’t go into a pile.',
  too_many_piles: 'Up to 6 piles on your battlefield.',
  bad_label: 'Box names use up to 24 characters.',
}

function TableRoom({ code }: { code: string }) {
  const { t, locale } = useI18n()
  // A mesa usa o laranja de antes no lugar do dourado do site (index.css: html.table-orange)
  useEffect(() => {
    document.documentElement.classList.add('table-orange')
    return () => document.documentElement.classList.remove('table-orange')
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => void dialogs(), 4000)
    return () => clearTimeout(timer)
  }, [])
  // Veio da lista de mesas abertas pelo "Assistir" (mesa cheia): já entra assistindo
  const [params, setParams] = useSearchParams()
  const [watchFirst] = useState(() => params.has('watch'))
  // Tira o "?watch" do endereço: recarregar a página depois de sentar não volta a assistir
  useEffect(() => {
    if (params.has('watch')) setParams({}, { replace: true })
  }, [params, setParams])
  const {
    table,
    status,
    error,
    send,
    sendInk,
    sendCursor,
    listenCursors,
    cursorsOff,
    outdated,
    peek,
    closePeek,
    actionPick,
    closeActionPick,
    libraryPick,
    closeLibraryPick,
    sendReaction,
    sendTyping,
    logStart,
    turnStart,
    closesAt,
    closed,
    spectating,
    canWatch,
    watch,
    play,
  } = useTableSocket(code, watchFirst)
  const chat = useCallback((text: string) => send({ type: 'chat', text }), [send])
  const whisper = useCallback((to: number, text: string) => send({ type: 'whisper', to, text }), [send])
  const navigate = useNavigate()
  // Abandonou a mesa: o servidor confirmou e fechou a conexão. "Assistir em vez de jogar" também
  // libera o lugar, mas em vez de sair volta à mesa como espectador
  const toWatch = useRef(false)
  useEffect(() => {
    if (status !== 'left') return
    if (toWatch.current) {
      toWatch.current = false
      watch()
    } else navigate('/')
  }, [status, navigate, watch])
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(leaveTimer.current), [])
  const [confirmClose, setConfirmClose] = useState(false)
  const [confirmConcede, setConfirmConcede] = useState(false)
  const pen = usePen()
  const [copied, setCopied] = useState(false)
  // Teclado no chat (o brilho sai do seu campo e vai para o chat)
  const [typing, setTyping] = useState(false)
  const [view, setViewState] = useState<ViewMode>(() =>
    VIEW_MODES.find((m) => m === readJSON<string>(VIEW_KEY, 'split')) ?? 'split',
  )
  // Oponente em foco no modo split e jogador cujas zonas aparecem ao lado da mão
  // Escolha manual do oponente em foco: vale só no turno em que foi feita
  const [focusPick, setFocusPick] = useState<{ seat: number; turn: number } | null>(null)
  const [zonesSeat, setZonesSeat] = useState<number | null>(null)
  const [menu, setMenu] = useState<MenuTarget | null>(null)
  const [viewer, setViewer] = useState<{ seat: number; zone: ZoneName } | null>(null)
  const [picking, setPicking] = useState(false)
  // Mesa casual com IA: o seletor de deck escolhe o deck dela, não o seu
  const [pickForAi, setPickForAi] = useState(false)
  const [tokens, setTokens] = useState<'tokens' | 'helpers' | null>(null)
  const [attractionDeck, setAttractionDeck] = useState(false)
  const [extraDeck, setExtraDeck] = useState<'planes' | 'schemes' | null>(null)
  const [help, setHelp] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  // Pedir carta do grimório de um oponente: a janela de pedir
  const [textCopied, setTextCopied] = useState(false)
  const [askLibrary, setAskLibrary] = useState<'take' | 'play' | null>(null)
  // Assistindo: o jogador que você está seguindo (o campo dele fica grande, embaixo)
  const [follow, setFollow] = useState<number | null>(null)
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [ending, setEnding] = useState(false)
  // Tela de fim de partida fechada por você (vale só para aquele resultado)
  const [resultSeen, setResultSeen] = useState('')
  const [muted, setMutedState] = useState(isMuted)
  const hovered = useRef<HoverTarget | null>(null)
  // Alvo dos atalhos numa janela de cartas: estável, para a janela só limpar ao fechar
  const hoverKeys = useCallback((hover: HoverTarget | null) => {
    hovered.current = hover
  }, [])
  // Carta revelada e dado/moeda: mostram a última novidade que chegou depois de abrir a mesa
  const [revealSeen, setRevealSeen] = useState(0)
  // Cartas sacudidas há pouco (id da carta → registro do log); somem 1,3 s depois da última
  const [shakeSeen, setShakeSeen] = useState(0)
  const [rollSeen, setRollSeen] = useState(0)
  const [randomSeen, setRandomSeen] = useState(0)
  const [startSeen, setStartSeen] = useState(0)
  const [signalSeen, setSignalSeen] = useState(0)
  // Erro do servidor aparece por 3 s (dismissed = hora do último erro já escondido)
  const [dismissed, setDismissed] = useState(0)
  useTitle(t('Table {code}', { code }))

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setDismissed(error.at), 3000)
    return () => clearTimeout(timer)
  }, [error])
  // Aviso curto da tecla que liga e desliga os cursores
  const [cursorNote, setCursorNote] = useState('')
  useEffect(() => {
    if (!cursorNote) return
    const timer = setTimeout(() => setCursorNote(''), 2000)
    return () => clearTimeout(timer)
  }, [cursorNote])
  const toast =
    error && error.at > dismissed && error.code !== 'too_fast'
      ? t(ERRORS[error.code] ?? 'That action is not allowed.')
      : null

  // Com a janela do grimório aberta, cada mudança na mesa atualiza as cartas (sem novo registro no log)
  const peekRef = useRef(peek)
  useEffect(() => {
    peekRef.current = peek
  }, [peek])
  useEffect(() => {
    const p = peekRef.current
    if (p) send({ type: 'peek', n: p.mode === 'top' ? p.ids.length : null, quiet: true })
  }, [table, send])

  const log = table?.log ?? []
  // Revelar, abrir uma Atração e rolar para visitar: a carta (ou as Atrações visitadas) no meio da tela
  const lastReveal = log.findLast((e) => REVEAL_KINDS.has(e.kind) && (e.kind !== 'planes' || !!e.image))
  const shakeFrom = Math.max(logStart ?? Infinity, shakeSeen)
  const shakeKey = log
    .filter((e) => e.kind === 'shake' && e.ref && (e.id ?? 0) > shakeFrom)
    .map((e) => `${e.ref}:${e.id}`)
    .join(',')
  const shaking = useMemo(
    () => new Map(shakeKey ? shakeKey.split(',').map((p) => [p.split(':')[0], Number(p.split(':')[1])]) : []),
    [shakeKey],
  )
  const lastShake = shaking.size ? Math.max(...shaking.values()) : 0
  useEffect(() => {
    if (!lastShake) return
    const timer = setTimeout(() => setShakeSeen(lastShake), 1300)
    return () => clearTimeout(timer)
  }, [lastShake])
  const showReveal = lastReveal && (lastReveal.id ?? 0) > Math.max(logStart ?? Infinity, revealSeen) ? lastReveal : null
  const doneReveal = useCallback(() => setRevealSeen(lastReveal?.id ?? 0), [lastReveal?.id])
  const lastRandom = log.findLast((e) => e.kind === 'random_hand')
  const showRandom =
    lastRandom && (lastRandom.id ?? 0) > Math.max(logStart ?? Infinity, randomSeen) ? lastRandom : null
  const doneRandom = useCallback(() => setRandomSeen(lastRandom?.id ?? 0), [lastRandom?.id])
  const lastRoll = log.findLast((e) => e.kind === 'roll')
  const showRoll = lastRoll && (lastRoll.id ?? 0) > Math.max(logStart ?? Infinity, rollSeen) ? lastRoll : null
  const doneRoll = useCallback(() => setRollSeen(lastRoll?.id ?? 0), [lastRoll?.id])
  const lastStart = log.findLast((e) => e.kind === 'roll_start')
  const showStart = lastStart && (lastStart.id ?? 0) > Math.max(logStart ?? Infinity, startSeen) ? lastStart : null
  const doneStart = useCallback(() => setStartSeen(lastStart?.id ?? 0), [lastStart?.id])
  const lastSignal = log.findLast((e) => e.kind === 'signal')
  const showSignal =
    lastSignal && (lastSignal.id ?? 0) > Math.max(logStart ?? Infinity, signalSeen) ? lastSignal : null
  const doneSignal = useCallback(() => setSignalSeen(lastSignal?.id ?? 0), [lastSignal?.id])

  const me = table?.players.find((p) => p.id === table.you) ?? null
  // Só assiste quem não tem lugar: quem já está sentado entra como jogador mesmo vindo do "Assistir"
  const watching = spectating && !me
  const turnNumber = table?.turn.number ?? 0
  // Veio de "Jogar com este deck": assim que você tem lugar e ainda está sem deck, ele é carregado
  const seatedNoDeck = status === 'open' && !!me && !me.deck
  useEffect(() => {
    if (!seatedNoDeck) return
    const chosen = takeTableDeck(code)
    if (chosen) send({ type: 'load_deck', kind: chosen.kind, ref: chosen.ref })
  }, [seatedNoDeck, code, send])
  useDeckImagePreload(
    me?.deck?.kind === 'hidden' ? null : me?.deck,
    (table?.players ?? []).flatMap((p) => (p.id !== table?.you && p.deck && p.deck.kind !== 'hidden' ? [p.deck] : [])),
  )
  // Texto oficial das cartas que estão à vista no campo de todos (a carta ampliada mostra na hora)
  const fieldNames = [
    ...new Set((table?.players ?? []).flatMap((p) => p.battlefield.filter((c) => c.name && !c.token && !c.helper).map((c) => c.name))),
  ]
    .sort()
    .join('\n')
  useEffect(() => {
    if (fieldNames && getTableSettings().previewText) prefetchOracle(fieldNames.split('\n'))
  }, [fieldNames])
  const activePlayer = table?.players.find((p) => p.id === table.turn.player) ?? null
  // Two-Headed Giant: a dupla inteira está com a vez (desvira, compra e passa o turno junto)
  const teamTurn = table?.options.teams && activePlayer ? (table.turn.team ?? activePlayer.team ?? null) : null
  const isActive = useCallback(
    (p: TablePlayer | null | undefined) =>
      !!p && !!activePlayer && (p.id === activePlayer.id || (teamTurn != null && p.team === teamTurn && p.out == null)),
    [activePlayer, teamTurn],
  )
  const myTurn = isActive(me)
  // Caneta: os traços vão por esta conexão; quem assiste vê, mas não desenha
  const inkWho = me && status === 'open' ? `${me.id}:${me.seat}` : ''
  useEffect(() => {
    const [id, seat] = inkWho ? inkWho.split(':').map(Number) : []
    setInkSender(inkWho ? sendInk : null, inkWho ? { id, seat } : null)
    return () => setInkSender(null, null)
  }, [inkWho, sendInk])
  // Ao receber o turno: oferece desvirar tudo + comprar (ou faz sozinho, se marcado)
  const settings = useTableSettings()
  // Cursor ao vivo: pede o dos outros e manda o seu, só com alguém do outro lado para ver
  const { showCursors, shareCursor } = settings
  useEffect(() => {
    if (status === 'open') listenCursors(showCursors)
  }, [status, showCursors, listenCursors])
  useEffect(() => setCursorTable(table?.players ?? []), [table?.players])
  const seen =
    !!me && !!table && (table.spectators.length > 0 || table.players.some((p) => p.id !== me.id && p.online && !p.ai_of))
  const tracking = status === 'open' && shareCursor && !cursorsOff && seen
  useEffect(() => (tracking ? trackCursor(sendCursor) : undefined), [tracking, sendCursor])
  const chatLeft = settings.chatSide === 'left'
  // Avisos fixos no canto de baixo à esquerda abrem espaço para o chat (classe lida em HandBar e LibraryRequests)
  useEffect(() => {
    document.documentElement.classList.toggle('chat-left', chatLeft)
    return () => document.documentElement.classList.remove('chat-left')
  }, [chatLeft])
  const autoUntap = settings.autoUntap
  const [promptDone, setPromptDone] = useState(0)
  const freshTurn = myTurn && !!me?.deck && turnNumber > Math.max(turnStart ?? Infinity, promptDone)
  const autoDone = useRef(0)
  useEffect(() => {
    if (freshTurn && autoUntap && autoDone.current < turnNumber) {
      autoDone.current = turnNumber
      send({ type: 'untap_all' })
      send({ type: 'draw', n: 1 })
    }
  }, [freshTurn, autoUntap, turnNumber, send])
  const showTurnPrompt = freshTurn && !autoUntap
  // Chegou a sua vez com a mesa em outra aba: título piscando, som e notificação (no treino, não)
  const alerted = useRef(0)
  useEffect(() => {
    if (!myTurn || !settings.turnAlert || table?.options.practice || alerted.current >= turnNumber) return
    alerted.current = turnNumber
    callAttention(t('Your turn!'), { title: t('Your turn at table {code}', { code }), tag: `turn-${code}` })
  }, [myTurn, turnNumber, settings.turnAlert, table?.options.practice, code, t])
  // Lembretes de gatilho: quando o turno começa, no botão Combate e antes de passar a vez
  const [reminder, setReminder] = useState<'turn' | 'combat' | 'end' | null>(null)
  const remindersOn = settings.triggerReminders && !!me?.deck
  const reminded = useRef<number | null>(null)
  const turnTriggers: TriggerWhen[] = myTurn ? ['upkeep'] : ['upkeep', 'combat', 'end']
  useEffect(() => {
    if (!table) return
    // Ao abrir (ou recarregar) a mesa no meio de um turno, não lembra de novo
    if (reminded.current === null || reminded.current === turnNumber) {
      reminded.current = turnNumber
      return
    }
    reminded.current = turnNumber
    const due = !!activePlayer && remindersOn && dueTriggers(table.players, table.you, myTurn, turnTriggers).length > 0
    setReminder(due ? 'turn' : null)
    // Só quando o turno muda: o resto é lido na hora em que o painel abre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnNumber, !!table])
  const reminderItems =
    reminder && table
      ? dueTriggers(table.players, table.you, myTurn, reminder === 'turn' ? turnTriggers : [reminder])
      : []
  const combatTriggers = myTurn && remindersOn && table ? dueTriggers(table.players, table.you, true, ['combat']).length : 0
  // Mesa de liga de torneio: o 1º turno espera o pod completo ou 5 minutos depois do 2º sentar
  const startLeft = useCountdown(table?.start_lock?.left, table?.start_lock)
  const startLocked = !!table?.start_lock && (table.start_lock.left == null || (startLeft ?? 0) > 0)
  // Passar a vez: com gatilho de etapa final, mostra antes; passar de novo (botão ou E) confirma
  const passTurn = () => {
    if (!activePlayer && startLocked) return
    if (myTurn && remindersOn && reminder !== 'end' && table && dueTriggers(table.players, table.you, true, ['end']).length) {
      setReminder('end')
      return
    }
    setReminder(null)
    send({ type: 'pass_turn' })
  }
  // Barra de fases: só quem está com o turno muda; combate e etapa final abrem os lembretes daquela fase
  const endTriggers = myTurn && remindersOn && table ? dueTriggers(table.players, table.you, true, ['end']).length : 0
  const pickPhase = (phase: TurnPhase) => {
    send({ type: 'phase', phase })
    if (phase === 'combat' && combatTriggers) setReminder('combat')
    else if (phase === 'end' && endTriggers) setReminder('end')
    else if (reminder === 'combat' || reminder === 'end') setReminder(null)
  }
  // Sorteio de quem começa: antes do 1º turno, com 2 ou mais sentados
  const canRollStart = !!me && !activePlayer && !startLocked && (table?.players.length ?? 0) >= 2
  // "Mirar…" e "Prender em…": o próximo clique numa carta do campo (ou num jogador, ao mirar) escolhe.
  // Atalho com alvo ("act"): a carta do campo, ou o jogador que leva o dano
  const [choosing, setChoosing] = useState<{
    mode: PickMode
    card: string
    name: string
    /** Mirar com várias cartas selecionadas */
    cards?: string[]
    kind?: TableCard['attach']
    act?: { index: number; n?: number; player: boolean; label: string }
  } | null>(null)
  const choosingRef = useRef(choosing)
  // Mirando com Shift: depois de um alvo, continua escolhendo outros
  const shiftDown = useRef(false)
  useEffect(() => {
    choosingRef.current = choosing
  })
  useEffect(() => {
    if (!choosing) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setChoosing(null)
    const down = (e: PointerEvent) => (shiftDown.current = e.shiftKey)
    window.addEventListener('keydown', esc)
    window.addEventListener('pointerdown', down, true)
    return () => {
      window.removeEventListener('keydown', esc)
      window.removeEventListener('pointerdown', down, true)
    }
  }, [choosing])
  const startPick = useCallback(
    (mode: PickMode, card: TableCard) => {
      setMenu(null)
      // A carta é uma das selecionadas: mira com todas de uma vez
      const group = mode === 'target' ? [...selectedRef.current] : []
      const cards = group.length > 1 && group.includes(card.id) ? group : undefined
      setChoosing({ mode, card: card.id, name: card.name, kind: card.attach, cards })
    },
    [setChoosing],
  )
  const pickCard = useCallback(
    (id: string, zone: ZoneName) => {
      const c = choosingRef.current
      if (!c) return false
      if (c.mode === 'act' && c.act) {
        // A própria carta também pode ser o alvo ("desvire a permanente alvo")
        if (zone === 'battlefield' && !c.act.player)
          send({ type: 'card_action', card: c.card, index: c.act.index, n: c.act.n, target: id })
      } else if (zone === 'battlefield' && (c.cards || id !== c.card)) {
        send(
          c.mode === 'target'
            ? { type: 'target', ...(c.cards ? { cards: c.cards } : { card: c.card }), to_card: id }
            : { type: 'attach', card: c.card, to: id },
        )
      }
      if (c.mode !== 'target' || !shiftDown.current) setChoosing(null)
      return true
    },
    [send, setChoosing],
  )
  // Várias cartas selecionadas (Ctrl/Shift + clique, ou arrastar um retângulo no campo vazio)
  const [selection, setSelection] = useState<Set<string>>(() => new Set())
  // Campos memorizados (Board é memo): as ações de cada cadeira são sempre as mesmas funções e chamam
  // a versão mais nova de selectPlayer (que depende do estado), guardada em `latest`
  const latest = useRef<{ selectPlayer: (seat: number) => void }>({ selectPlayer: () => undefined })
  const seatHandlers = useMemo(() => {
    const made = new Map<number, { onSelect: () => void; onOpenZone: (zone: ZoneName) => void }>()
    return (seat: number) => {
      let h = made.get(seat)
      if (!h) {
        h = { onSelect: () => latest.current.selectPlayer(seat), onOpenZone: (zone) => setViewer({ seat, zone }) }
        made.set(seat, h)
      }
      return h
    }
  }, [])
  const openDeckPicker = useCallback(() => setPicking(true), [])
  const onMarquee = useCallback(
    (ids: string[], add: boolean) => setSelection((prev) => new Set(add ? [...prev, ...ids] : ids)),
    [],
  )
  const fieldKey = (table?.players ?? []).flatMap((p) => p.battlefield.map((c) => c.id)).join(',')
  // Só valem as que ainda estão no campo
  // Mesmo conteúdo, mesmo objeto: assim os campos (memo) não redesenham só porque uma carta mudou de lugar
  const selectedCache = useRef<Set<string>>(new Set())
  const selected = useMemo(() => {
    const onField = new Set(fieldKey.split(','))
    const next = new Set([...selection].filter((id) => onField.has(id)))
    const prev = selectedCache.current
    if (prev.size === next.size && [...next].every((id) => prev.has(id))) return prev
    selectedCache.current = next
    return next
  }, [selection, fieldKey])
  const selectedRef = useRef(selected)
  useEffect(() => {
    selectedRef.current = selected
  })
  const toggleSelect = useCallback(
    (id: string) =>
      setSelection((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    [setSelection],
  )
  const clearSelection = useCallback(() => setSelection((prev) => (prev.size ? new Set() : prev)), [setSelection])
  // Todas as cartas do seu campo (Ctrl+A ou o botão no campo)
  const selectAll = useCallback(() => {
    const ids = (me?.battlefield ?? []).map((c) => c.id)
    if (ids.length) setSelection(new Set(ids))
  }, [me, setSelection])
  const selectionTapped = () => {
    const field = (table?.players ?? []).flatMap((p) => p.battlefield).filter((c) => selected.has(c.id))
    return field.length > 0 && field.every((c) => c.tapped)
  }
  const sendSelection = (action: 'tap' | ZoneName, position?: 'top' | 'bottom', random?: boolean) => {
    const cards = [...selected]
    if (!cards.length) return
    if (action === 'tap') send({ type: 'tap_many', cards, tapped: !selectionTapped() })
    else {
      send({ type: 'move_many', cards, to: action, position, random: random && cards.length > 1 })
      clearSelection()
    }
  }

  const targetSelection = () => {
    const ids = [...selected]
    const first = (table?.players ?? []).flatMap((p) => p.battlefield).find((c) => c.id === ids[0])
    if (first) startPick('target', first)
  }

  useTableHotkeys({
    send,
    me,
    selection: () => [...selectedRef.current],
    onSelection: (action, position, random) => sendSelection(action, position, random),
    clearSelection,
    targetSelection,
    selectAll,
    openNote: (card) => setMenu({ card, zone: 'battlefield', x: pointer.x, y: pointer.y, sub: 'note' }),
    hovered: () => hovered.current,
    clearHover: () => {
      hovered.current = null
      setHoverPreview(null)
    },
    openTokens: () => setTokens('tokens'),
    openHelp: () => setHelp(true),
    peek: (n) => send({ type: 'peek', n }),
    startPick,
    passTurn,
    cursorChanged: (which, on) =>
      setCursorNote(
        which === 'theirs'
          ? on
            ? t('You see the other players’ cursors')
            : t('The other players’ cursors are hidden')
          : on
            ? t('The others see your cursor')
            : t('The others no longer see your cursor'),
      ),
  })

  // Treino: Tab troca o lugar com que você joga (fora de campos de texto e janelas abertas)
  const practice = !!table?.options.practice && !!me
  const piloted = practice && !!table?.options.pilot
  useEffect(() => {
    if (!practice || piloted) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      send({ type: 'practice_switch' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [practice, piloted, send])

  // Atalhos de carta: quantidade (X) e confirmação antes; a ficha procura a própria imagem no Scryfall
  const [flow, setFlow] = useState<{ card: TableCard; index: number; act: CardAct; stage: 'qty' | 'confirm' } | null>(
    null,
  )
  const [tokenQuery, setTokenQuery] = useState<{ query: string; draft: Partial<CardSpec> } | null>(null)
  const tokenArts = useTokenArts()
  const queryClient = useQueryClient()
  const runAction = useCallback(
    async (card: TableCard, index: number, n?: number) => {
      const act = card.acts?.[index]
      if (!act) return
      if (needsAmount(act) && !n) {
        setFlow({ card, index, act, stage: 'qty' })
        return
      }
      // A quantidade só vai quando o atalho perguntou (X, "for each...")
      const amount = needsAmount(act) ? n : undefined
      if (needsTarget(act)) {
        // O próximo clique escolhe: uma carta do campo, ou um jogador (dano, perder vida)
        setMenu(null)
        setChoosing({
          mode: 'act',
          card: card.id,
          name: card.name,
          act: { index, n: amount, player: targetsPlayer(act), label: actLabel(t, act) },
        })
        return
      }
      if (act.k === 'tokens') {
        const found = await findTokenImage(act)
        // Com a arte que o jogador escolheu para essa ficha, se tiver; o Scryfall não tem a ficha
        // (a Jellyfish da Cynette nunca foi impressa): uma ficha personalizada sua com o mesmo nome
        const image = found ? tokenImage(tokenArts, found.image, found.oracleId) : (await findCustomToken(queryClient, act.name))?.url
        if (image) send({ type: 'card_action', card: card.id, index, n: amount, image })
        // Não achou nenhuma: abre a janela de fichas já buscando pelo nome (e com o que o atalho
        // sabe dela, se o jogador for montar a sua)
        else setTokenQuery({ query: act.name, draft: tokenDraft(act) })
        return
      }
      if (act.k === 'helper') {
        // Monarca ou Iniciativa: a mesma carta de ajuda da janela de fichas (sem a imagem, o
        // servidor recusa e o aviso manda criar pela janela)
        const h = helperByName(act.name)
        const img = h ? (await loadHelperImages())[h.key] : undefined
        send({ type: 'card_action', card: card.id, index, image: img?.image, back: img?.back || undefined })
        return
      }
      send({ type: 'card_action', card: card.id, index, n: amount })
    },
    [send, setFlow, setTokenQuery, tokenArts, queryClient, setChoosing, t],
  )
  const cardAction = useCallback(
    (card: TableCard, index: number) => {
      const act = card.acts?.[index]
      if (!act) return
      if (affectsOthers(act)) setFlow({ card, index, act, stage: 'confirm' })
      else void runAction(card, index)
    },
    [runAction, setFlow],
  )
  // Busca de um atalho: a carta que pediu (na mão, no cemitério, no exílio ou em qualquer campo:
  // a carta de um oponente que você controla fica no campo dele)
  const pickSource = actionPick
    ? [
        ...(me?.hand ?? []),
        ...(me?.graveyard ?? []),
        ...(me?.exile ?? []),
        ...(table?.players.flatMap((p) => p.battlefield) ?? []),
      ].find((c) => c.id === actionPick.card)
    : undefined

  const closeMenu = useCallback(() => setMenu(null), [])
  // Lista estável (só muda quando alguém senta): o contexto não redesenha todas as cartas a cada ação
  const playersKey = (table?.players ?? []).map((p) => `${p.id}\t${p.seat}\t${p.name}\t${p.sleeve ?? ''}\t${p.sleeve_image ?? ''}\t${p.foil ? 1 : ''}`).join('\n')
  const playerList = useMemo(
    () =>
      playersKey
        ? playersKey.split('\n').map((line) => {
            const [id, seat, name, sleeve, sleeve_image, foil] = line.split('\t')
            return { id: Number(id), seat: Number(seat), name, sleeve, sleeve_image, foil: !!foil }
          })
        : [],
    [playersKey],
  )
  const ctx = useMemo(
    () => ({
      send,
      you: table?.you ?? 0,
      players: playerList,
      hoverKeys,
      preview: (card: TableCard | null, x = 0, hover?: HoverTarget) => {
        hovered.current = card ? (hover ?? null) : null
        clearTimeout(previewTimer.current)
        const next = card ? { card, side: (x > window.innerWidth / 2 ? 'left' : 'right') as 'left' | 'right' } : null
        const delay = getTableSettings().previewDelay
        // Com espera configurada, a carta só amplia se o mouse ficar em cima dela
        if (next && delay > 0) previewTimer.current = setTimeout(() => setHoverPreview(next), delay)
        else setHoverPreview(next)
      },
      openMenu: setMenu,
      startPick,
      pickCard,
      toggleSelect,
      cardAction,
      selected: () => [...selectedRef.current],
      react: sendReaction,
    }),
    [send, table?.you, playerList, startPick, pickCard, toggleSelect, cardAction, hoverKeys, sendReaction],
  )

  // Partida confirmada: a mesa fecha no servidor, mas a última imagem dela continua na tela (só
  // para olhar), com o resumo para compartilhar
  const finalView = status === 'closed' && closed?.reason === 'finished' && !!table
  if (status === 'closed' && !finalView) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        {closed?.reason === 'finished' ? (
          <>
            <p className="text-5xl" aria-hidden>
              🏆
            </p>
            <p className="font-display mt-2 text-4xl text-gold">
              {closed.by ? wonText(t, closed.by) : t('No winner')}
            </p>
            <p className="mt-3 text-parchment/70">
              {closed.by
                ? t('Game over, confirmed by the table. The win counts in the ranking.')
                : t('Game over, confirmed by the table.')}
            </p>
          </>
        ) : (
          <>
            <p className="font-display text-3xl">{t('Table closed')}</p>
            <p className="mt-3 text-parchment/70">
              {closed?.reason === 'closed' && closed.by
                ? t('{name} closed the table.', { name: closed.by })
                : t('The table was closed after {n} minutes without changes.', {
                    n: Math.round((table?.idle_close ?? 600) / 60),
                  })}
            </p>
          </>
        )}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            to="/"
            className="rounded-md border border-parchment/30 px-4 py-2 font-semibold transition hover:bg-parchment/10"
          >
            {t('Back to tables')}
          </Link>
          {table?.options.tournament ? (
            <Link
              to={`/tournaments/${table.options.tournament.id}`}
              className="rounded-md btn-ember px-4 py-2 font-semibold text-ink transition hover:brightness-110"
            >
              {t('Back to the tournament')}
            </Link>
          ) : (
            <button
              onClick={() => navigate('/?nova=1')}
              className="rounded-md btn-ember px-4 py-2 font-semibold text-ink transition hover:brightness-110"
            >
              {t('Open a new table')}
            </button>
          )}
        </div>
      </div>
    )
  }

  if (
    status === 'full' ||
    status === 'unauthorized' ||
    status === 'invalid' ||
    status === 'blocked' ||
    status === 'limit' ||
    status === 'busy' ||
    status === 'no_watch' ||
    status === 'friends_only' ||
    status === 'started' ||
    status === 'not_in_match'
  ) {
    const message = {
      full: t('This table is full (4 players).'),
      unauthorized: t('Your session expired. Sign in again to join the table.'),
      invalid: t('Invalid table code.'),
      blocked: t('Too many actions or open tabs on this table. Close the other tabs and try again.'),
      limit: t(
        'You already have the maximum number of open tables. Join one of them, or wait for one to close (10 minutes without moves).',
      ),
      busy: t('The server is full right now. Try again in a few minutes.'),
      no_watch: t('This table does not allow spectators.'),
      friends_only: canWatch
        ? t('Only friends of whoever opened this table can sit down. As a friend of a player, you can watch.')
        : t('This table is for friends of whoever opened it.'),
      started: t('The game already started: new players can no longer sit down.'),
      not_in_match: t('This is a tournament match: only its players can sit down. You can watch.'),
    }[status]
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="text-lg text-parchment/80">{message}</p>
        {(status === 'blocked' || status === 'busy') && (
          <button
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex items-center gap-2 rounded-md btn-ember px-5 py-2.5 font-semibold text-ink transition hover:brightness-110"
          >
            {t('Try again')}
          </button>
        )}
        {(status === 'full' || status === 'started' || status === 'friends_only' || status === 'not_in_match') && canWatch && (
          <button
            onClick={watch}
            className="mt-6 inline-flex items-center gap-2 rounded-md btn-ember px-5 py-2.5 font-semibold text-ink transition hover:brightness-110"
          >
            <Eye className="h-4 w-4" aria-hidden />
            {t('Watch the game')}
          </button>
        )}
        <div>
          <Link to="/" className="mt-6 inline-block text-gold underline">
            {t('Back to tables')}
          </Link>
        </div>
      </div>
    )
  }

  const maxSeats = table?.max_seats ?? 4
  const bySeat = new Map(table?.players.map((p) => [p.seat, p]))
  // Assistindo: quem você segue (clique num jogador), ou o primeiro sentado
  const followSeat = follow !== null && bySeat.has(follow) ? follow : bySeat.size ? Math.min(...bySeat.keys()) : 1
  // Oponentes na ordem do turno, começando por quem senta depois de você (ou de quem você segue)
  const mySeat = me?.seat ?? (watching ? followSeat : 1)
  const order = Array.from({ length: maxSeats - 1 }, (_, i) => ((mySeat + i) % maxSeats) + 1)
  // Só os lugares ocupados ganham campo (num 1 contra 1 o oponente ocupa a faixa toda);
  // mesa sem oponentes mostra um lugar livre, para lembrar de mandar o convite
  const taken = order.filter((s) => bySeat.has(s))
  const others = taken.length ? taken : order.slice(0, 1)
  // No split, o campo grande é o de quem está jogando (ou o que você escolheu neste turno)
  const activeSeat = table?.players.find((p) => p.id === table.turn.player)?.seat
  const focus =
    focusPick && focusPick.turn === turnNumber && others.includes(focusPick.seat)
      ? focusPick.seat
      : activeSeat && others.includes(activeSeat)
        ? activeSeat
        : others[0]
  const rest = others.filter((s) => s !== focus)
  const zones = zonesSeat ?? mySeat

  const setView = (v: ViewMode) => {
    setViewState(v)
    writeJSON(VIEW_KEY, v)
  }
  // Clicar num jogador mostra as zonas dele ao lado da mão (e, no split, traz o campo dele para o foco)
  const selectPlayer = (seat: number) => {
    const c = choosingRef.current
    if (c) {
      // Mirando: clicar num jogador (foto ou campo vazio) mira nele
      const target = bySeat.get(seat)
      if (c.mode === 'target' && target) 
        send({ type: 'target', ...(c.cards ? { cards: c.cards } : { card: c.card }), to_player: target.id })
      if (c.mode === 'act' && c.act?.player && target)
        send({ type: 'card_action', card: c.card, index: c.act.index, n: c.act.n, player: target.id })
      if (c.mode !== 'target' || !shiftDown.current) setChoosing(null)
      return
    }
    if (watching) {
      // Assistindo: passa a seguir esse jogador (o campo dele vai para baixo, com as zonas)
      if (bySeat.has(seat)) setFollow(seat)
      setZonesSeat(null)
      return
    }
    setZonesSeat(seat === mySeat ? null : seat)
    if (seat !== mySeat) setFocusPick({ seat, turn: turnNumber })
  }
  latest.current.selectPlayer = selectPlayer
  const copy = async () => {
    await navigator.clipboard?.writeText(window.location.href)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const board = (seat: number, size: 'large' | 'small') => (
    <Board
      key={seat}
      seat={seat}
      player={bySeat.get(seat) ?? null}
      size={size}
      mine={seat === mySeat && !!me}
      facing={seat === mySeat}
      selected={zones === seat}
      active={isActive(bySeat.get(seat))}
      onSelect={seatHandlers(seat).onSelect}
      onPickDeck={openDeckPicker}
      onOpenZone={seatHandlers(seat).onOpenZone}
      choosing={!!choosing}
      shaking={shaking}
      selection={selected}
      onMarquee={onMarquee}
      onClearSelection={clearSelection}
      onSelectAll={selectAll}
    />
  )
  const viewerPlayer = viewer ? bySeat.get(viewer.seat) : undefined
  // Prévia com o estado mais novo da carta (ex.: nota escrita enquanto o mouse está em cima)

  return (
    <TableCtx.Provider value={ctx}>
      <RulingsDialog />
      {finalView && (
        <div className="fixed inset-x-0 top-2 z-30 mx-auto flex w-fit max-w-[95vw] flex-wrap items-center justify-center gap-2 rounded-xl border border-gold/50 bg-ink/95 px-4 py-2 text-sm shadow-2xl shadow-black">
          <span className="font-semibold text-gold">
            🏆 {closed?.by ? wonText(t, closed.by) : t('No winner')}
          </span>
          <span className="text-parchment/60">{t('Game over: you are looking at the final table.')}</span>
          {table?.result?.summary && (
            <button
              onClick={() => setResultSeen('')}
              className="rounded-md border border-gold/60 px-3 py-1 text-gold hover:bg-gold/10"
            >
              {t('Share summary')}
            </button>
          )}
          {table?.options.tournament ? (
            <Link
              to={`/tournaments/${table.options.tournament.id}`}
              className="rounded-md btn-ember px-3 py-1 font-semibold text-ink hover:brightness-110"
            >
              {t('Back to the tournament')}
            </Link>
          ) : (
            <button
              onClick={() => navigate('/?nova=1')}
              className="rounded-md btn-ember px-3 py-1 font-semibold text-ink hover:brightness-110"
            >
              {t('Open a new table')}
            </button>
          )}
          <Link to="/" className="rounded-md border border-parchment/30 px-3 py-1 hover:bg-parchment/10">
            {t('Back to tables')}
          </Link>
        </div>
      )}
      <div className="flex flex-col lg:h-dvh lg:min-h-[40rem] lg:flex-row lg:overflow-clip">
        {/* Barra lateral da mesa (em telas pequenas, uma faixa em cima): sair, convite e opções */}
        <nav
          aria-label={t('Table menu')}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-ink px-2 py-1.5 lg:w-12 lg:flex-col lg:overflow-visible lg:border-r lg:border-b-0 lg:px-0 lg:py-2"
        >
          <IconButton
            icon={LogOut}
            label={me ? t('Leave the table') : t('Stop watching')}
            tipSide="right"
            onClick={() => (me ? setLeaving(true) : navigate('/'))}
          />
          <IconButton
            icon={Share2}
            label={copied ? t('Link copied') : t('Copy invite link')}
            active={copied}
            tipSide="right"
            onClick={copy}
          />
          {me && (
            <IconButton icon={UserPlus} label={t('Invite friends')} tipSide="right" onClick={() => setInviting(true)} />
          )}
          <span className="mx-1 h-6 w-px bg-line lg:mx-0 lg:my-1 lg:h-px lg:w-6" aria-hidden />
          <IconButton
            icon={Undo2}
            label={
              table?.undo.last ? t('Undo: {action}', { action: actionText(t, table.undo.last) }) : t('Nothing to undo')
            }
            hotkey="Ctrl+Z"
            tipSide="right"
            disabled={!me || !table?.undo.count || !!table?.undo.request}
            onClick={() => send({ type: 'undo' })}
          />
          {/* Visão dos oponentes: destaque → todos iguais → 1 contra 1 → destaque (o botão diz a próxima) */}
          <IconButton
            icon={view === 'split' ? RectangleHorizontal : view === 'full' ? Swords : LayoutPanelLeft}
            label={
              view === 'split'
                ? t('Show all opponents the same size')
                : view === 'full'
                  ? t('Show one opponent at a time, like 1 vs 1 (click a player on the right to switch)')
                  : t('Focus one opponent (the others smaller)')
            }
            tipSide="right"
            onClick={() => setView(VIEW_MODES[(VIEW_MODES.indexOf(view) + 1) % VIEW_MODES.length])}
          />
          <IconButton
            icon={Settings}
            label={t('Table settings')}
            tipSide="right"
            onClick={() => setShowSettings(true)}
          />
          <IconButton icon={Keyboard} label={t('Hotkeys')} hotkey="?" tipSide="right" onClick={() => setHelp(true)} />
          <IconButton
            icon={muted ? VolumeX : Volume2}
            label={muted ? t('Sound off') : t('Sound on')}
            tipSide="right"
            onClick={() => {
              setMuted(!muted)
              setMutedState(!muted)
            }}
          />
          <IconButton
            icon={PenLine}
            active={pen}
            label={pen ? t('Put the pen away') : t('Pen: draw on the battlefield')}
            hotkey="Shift + O"
            tipSide="right"
            disabled={!me}
            onClick={togglePen}
          />
          <IconButton
            icon={textCopied ? Check : ClipboardList}
            active={textCopied}
            label={textCopied ? t('Copied') : t('Copy the table as text, to paste into any AI and ask for advice')}
            tipSide="right"
            disabled={!table?.players.length}
            onClick={() => {
              if (!table) return
              void navigator.clipboard?.writeText(tableText(t, table)).then(() => {
                setTextCopied(true)
                setTimeout(() => setTextCopied(false), 1500)
              })
            }}
          />
          <span className="ml-auto lg:mt-auto lg:ml-0" />
          <IconButton
            icon={Flag}
            tone="danger"
            active={confirmConcede}
            label={
              confirmConcede
                ? table?.options.teams
                  ? t('Click again to concede (your team leaves the game)')
                  : t('Click again to concede (you leave the game)')
                : t('Concede')
            }
            tipSide="right"
            disabled={!me || !me.deck || me.out != null || !table?.turn.number || !!table?.result}
            onClick={() => {
              if (!confirmConcede) {
                setConfirmConcede(true)
                setTimeout(() => setConfirmConcede(false), 3000)
                return
              }
              setConfirmConcede(false)
              send({ type: 'concede' })
            }}
          />
          <IconButton
            icon={Trophy}
            label={t('End game')}
            tipSide="right"
            disabled={!me || !!table?.end_request}
            onClick={() => setEnding(true)}
          />
          <IconButton
            icon={Power}
            tone="danger"
            active={confirmClose}
            label={
              confirmClose
                ? t('Click again to close the table (another player confirms)')
                : t('Close table')
            }
            tipSide="right"
            disabled={!me}
            onClick={() => {
              if (!confirmClose) {
                setConfirmClose(true)
                setTimeout(() => setConfirmClose(false), 3000)
                return
              }
              send({ type: 'close_table' })
            }}
          />
        </nav>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {outdated && (
            <p role="alert" className="border-b border-gold/40 bg-gold/10 px-4 py-2 text-sm text-gold">
              {t(
                'The server is still running an older version of the table. Wait for the backend deploy to finish and reload.',
              )}
            </p>
          )}
          {closesAt && status === 'open' && (
            <IdleWarning closesAt={closesAt} onKeep={() => send({ type: 'keep_alive' })} />
          )}
          <ImageOutage connected={status === 'open'} />
          <div className={`grid min-h-0 flex-1 ${chatLeft ? 'lg:grid-cols-[17rem_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_17rem]'}`}>
            <section className="relative flex min-h-0 flex-col">
              {/* Pilha: no canto de cima à direita do campo (longe da zona do comandante, à esquerda) */}
              {!!table?.stack?.length && <StackPanel stack={table.stack} players={table.players} canAct={!!me} />}
              {/* Oponentes */}
              {view === 'duel' ? (
                <div className="relative flex min-h-[13rem] border-b border-line lg:min-h-0 lg:flex-1">
                  {board(focus, 'large')}
                </div>
              ) : view === 'split' && rest.length > 0 ? (
                <div className="grid min-h-[13rem] grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] border-b border-line lg:min-h-0 lg:flex-1">
                  <div className="flex min-h-0 flex-col border-r border-line">{rest.map((s) => board(s, 'small'))}</div>
                  {board(focus, 'large')}
                </div>
              ) : (
                <div
                  className={`grid border-b border-line lg:min-h-0 lg:flex-1 [&>*+*]:border-l [&>*+*]:border-line ${opponentGrid(
                    others.length,
                  )}`}
                >
                  {others.map((s) => board(s, others.length === 1 ? 'large' : 'small'))}
                </div>
              )}

              {/* Seu campo (ou o de quem você segue, assistindo): a mesma altura dos oponentes, para o
                  campo deles não ficar espremido (as cartas se amontoavam) */}
              <div className="relative flex min-h-[18rem] lg:min-h-0 lg:flex-1">
                {board(mySeat, 'large')}
                {/* Brilho no seu campo enquanto o teclado está com a mesa (atalhos valem); some ao
                    digitar no chat, que passa a brilhar no lugar */}
                {me && (
                  <div
                    aria-hidden
                    className={`pointer-events-none absolute inset-0 z-10 shadow-[inset_0_0_18px_2px_rgb(var(--gold-rgb)/0.3)] ring-1 ring-gold/40 ring-inset transition-opacity duration-200 ${
                      typing ? 'opacity-0' : 'opacity-100'
                    }`}
                  />
                )}
              </div>

              <HandBar
                seat={zones}
                player={bySeat.get(zones) ?? null}
                me={me}
                spectating={watching}
                onShowMine={() => setZonesSeat(null)}
                onOpenZone={(zone) => setViewer({ seat: zones, zone })}
                onPickDeck={() => setPicking(true)}
                onPeek={(n) => send({ type: 'peek', n })}
                onTokens={() => setTokens('tokens')}
                onHelpers={() => setTokens('helpers')}
                onHistory={() => setShowHistory(true)}
                onAttractions={() => setAttractionDeck(true)}
                onExtraDeck={setExtraDeck}
                landsPlayed={activePlayer && table && me ? (table.turn.lands?.[String(me.id)] ?? 0) : null}
                onAskLibrary={
                  me && table && table.players.some((p) => p.id !== me.id && !p.out) ? setAskLibrary : undefined
                }
                phaseBar={
                  activePlayer && table ? (
                    <PhaseBar
                      phase={table.turn.phase ?? 'upkeep'}
                      canChange={myTurn}
                      onPick={pickPhase}
                      counts={myTurn ? { combat: combatTriggers, end: endTriggers } : undefined}
                    />
                  ) : null
                }
              />
            </section>

            {/* Jogadores e log */}
            <aside className={`order-first flex min-h-0 flex-col gap-2 border-line p-3 ${chatLeft ? 'lg:border-r' : 'lg:order-none lg:border-l'}`}>
              {/* Mesa, conexão e turno */}
              <div className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-display truncate text-lg leading-tight" title={table?.options.title || undefined}>
                    {table?.options.title || t('Table {code}', { code })}
                  </span>
                  <span
                    role="status"
                    title={
                      status === 'open'
                        ? t('Connected')
                        : status === 'reconnecting'
                          ? t('Reconnecting…')
                          : finalView
                            ? t('Table closed')
                            : t('Connecting…')
                    }
                    className="ml-auto flex items-center gap-1.5 text-[0.7rem] text-parchment/50"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${status === 'open' ? 'bg-emerald-400' : 'animate-pulse bg-gold'}`}
                    />
                    {status === 'open'
                      ? t('Connected')
                      : status === 'reconnecting'
                        ? t('Reconnecting…')
                        : finalView
                          ? t('Table closed')
                          : t('Connecting…')}
                  </span>
                </div>
                {table && (table.options.style || table.options.friends_only || table.options.hide_decks || table.options.rated === false || table.options.practice || table.options.title || table.options.tournament || hasRules(table.options.rules)) && (
                  <p className="mt-1 truncate text-[0.7rem] text-parchment/50">
                    {[
                      table.options.title ? t('Table {code}', { code }) : '',
                      table.options.style ? playstyleLabel(t, table.options.style) : '',
                      table.options.friends_only ? t('Friends only') : '',
                      table.options.hide_decks ? t('Hidden decks') : '',
                      table.options.rated === false && !table.options.practice ? t('No rating') : '',
                      table.options.practice ? t('Practice') : '',
                      table.options.tournament ? t('Tournament · round {n}', { n: table.options.tournament.round }) : '',
                      table.max_seats === 2 && !table.options.practice ? t('1 vs 1') : '',
                      table.max_seats === 5 ? t('5 players') : '',
                      table.options.teams ? 'Two-Headed Giant' : '',
                      ...ruleChips(t, table.options.rules, locale),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                <div className="mt-1.5 flex items-center gap-2 text-xs">
                  {activePlayer ? (
                    <span className={`min-w-0 truncate ${myTurn ? 'font-semibold text-gold' : 'text-parchment/70'}`}>
                      {t('Turn {n}', { n: turnNumber })} ·{' '}
                      {teamTurn != null
                        ? myTurn
                          ? t("Your team's turn")
                          : t("Team {n}'s turn", { n: teamTurn })
                        : myTurn
                          ? t('Your turn')
                          : t("{name}'s turn", { name: activePlayer.name })}
                    </span>
                  ) : (
                    <span className="text-parchment/50">{t('No turns yet')}</span>
                  )}
                  {activePlayer && table?.turn.started_at ? <TurnClock since={table.turn.started_at} /> : null}
                  {combatTriggers > 0 && (
                    <button
                      onClick={() => setReminder(reminder === 'combat' ? null : 'combat')}
                      title={t('Beginning of combat triggers')}
                      className="ml-auto shrink-0 rounded-full border border-gold/50 px-2.5 py-0.5 font-semibold text-gold transition hover:bg-gold/10"
                    >
                      {t('Combat ({n})', { n: combatTriggers })}
                    </button>
                  )}
                  <button
                    onClick={passTurn}
                    disabled={
                      !me || (!!activePlayer && !myTurn && activePlayer.online && !activePlayer.afk) || (!activePlayer && startLocked)
                    }
                    title={t('Hotkey: E')}
                    className={`${combatTriggers > 0 ? '' : 'ml-auto'} shrink-0 rounded-full bg-gold px-2.5 py-0.5 font-semibold text-ink transition hover:brightness-110 disabled:bg-parchment/10 disabled:text-parchment/40`}
                  >
                    {activePlayer ? t('Pass turn') : t('Start: I go first')}
                  </button>
                </div>
                {table?.options.teams && me && !turnNumber && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-parchment/55">{t('Two-Headed Giant: your team')}</span>
                    {([1, 2] as const).map((n) => {
                      const full = (table.players.filter((p) => p.team === n).length ?? 0) >= 2
                      return (
                        <button
                          key={n}
                          onClick={() => send({ type: 'team', team: n })}
                          disabled={me.team === n || full}
                          className={`rounded-full border px-2.5 py-0.5 font-semibold transition disabled:cursor-default ${
                            me.team === n
                              ? `border-transparent ${TEAM_CHIP[n - 1]}`
                              : 'border-line text-parchment/80 hover:border-gold hover:text-gold disabled:opacity-40'
                          }`}
                        >
                          {t('Team {n}', { n })}
                        </button>
                      )
                    })}
                  </div>
                )}
                {canRollStart && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-parchment/55">{t('Draw with a d20:')}</span>
                    <button
                      onClick={() => send({ type: 'roll_start', seats: false })}
                      className="rounded-full border border-gold/50 px-2.5 py-0.5 font-semibold text-gold transition hover:bg-gold/10"
                    >
                      {t('Who goes first')}
                    </button>
                    <button
                      onClick={() => send({ type: 'roll_start', seats: true })}
                      className="rounded-full border border-line px-2.5 py-0.5 text-parchment/80 transition hover:border-gold hover:text-gold"
                    >
                      {t('Seats and who goes first')}
                    </button>
                  </div>
                )}
                {table?.options.practice && me && !table.options.pilot && (
                  <PracticeSwitch
                    players={table.players}
                    you={me.id}
                    onSwitch={() => send({ type: 'practice_switch' })}
                  />
                )}
                {table?.options.practice && me && (
                  <PilotSwitch pilot={table.options.pilot ?? null} onToggle={(on) => send({ type: 'pilot', on })} />
                )}
                {table && me && !practice && (
                  <AiSeat
                    pilot={table.options.pilot ?? null}
                    aiGame={!!table.options.ai_game}
                    canAdd={
                      table.options.host === me.id &&
                      !table.started &&
                      !table.options.tournament &&
                      !table.options.teams &&
                      !table.dealt?.length &&
                      table.players.length < table.max_seats
                    }
                    mine={table.options.pilot?.owner === me.id}
                    started={!!table.started}
                    deck={table.players.find((p) => p.id === table.options.pilot?.seat)?.deck?.name ?? null}
                    onToggle={(on) => send({ type: 'pilot', on })}
                    onPickDeck={() => {
                      setPickForAi(true)
                      setPicking(true)
                    }}
                  />
                )}
                {!activePlayer && table?.start_lock && startLocked && (
                  <StartWait lock={table.start_lock} left={startLeft} />
                )}
                {me &&
                  !table?.started &&
                  !practice &&
                  !table?.options.tournament &&
                  table?.options.allow_watch !== false &&
                  (table?.players.length ?? 0) > 1 && (
                    <button
                      onClick={() => {
                        toWatch.current = true
                        send({ type: 'abandon' })
                      }}
                      className="mt-2 flex w-full items-center gap-2 rounded-md border border-sky-400/40 px-2 py-1 text-xs text-sky-300 transition hover:bg-sky-400/10"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {t('Watch instead of playing')}
                    </button>
                  )}
                {watching && (
                  <div className="mt-2 flex items-center gap-2 rounded-md bg-sky-400/10 px-2 py-1 text-xs text-sky-300">
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {t('You are watching')}
                    {(table?.players.length ?? 0) < maxSeats && !table?.started && (
                      <button onClick={play} className="ml-auto font-semibold underline hover:text-gold">
                        {t('Take the free seat')}
                      </button>
                    )}
                  </div>
                )}
                {!!table?.spectators.length && (
                  <p className="mt-1.5 truncate text-[0.7rem] text-parchment/50" title={table.spectators.join(', ')}>
                    {t('Watching: {names}', { names: table.spectators.join(', ') })}
                  </p>
                )}
              </div>
              {table && (table.planechase || table.players.some((p) => p.ongoing?.length)) && (
                <ExtraDecksPanel players={table.players} me={me} planechase={table.planechase ?? null} />
              )}
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
                {/* Partida começada: só os lugares ocupados (ninguém mais senta) */}
                {Array.from({ length: maxSeats }, (_, i) => i + 1)
                  .filter((seat) => !table?.started || bySeat.has(seat))
                  .map((seat) => {
                  const p = bySeat.get(seat) ?? null
                  return (
                    <PlayerPanel
                      key={seat}
                      seat={seat}
                      player={p}
                      mine={!!p && p.id === table?.you}
                      selected={zones === seat}
                      onSelect={() => selectPlayer(seat)}
                      others={(table?.players ?? []).filter((o) => o.id !== p?.id)}
                      active={isActive(p)}
                    />
                  )
                })}
              </div>
              <TableLog
                log={log}
                players={table?.players ?? NO_PLAYERS}
                onChat={chat}
                onTyping={setTyping}
                // Cochicho e "digitando": só quem está sentado (quem assiste conversa só com todos)
                whispers={table?.whispers}
                you={watching ? undefined : table?.you}
                onWhisper={watching ? undefined : whisper}
                onTypingSignal={watching ? undefined : sendTyping}
              />
            </aside>
          </div>
        </div>
      </div>

      <PreviewHost players={table?.players} />
      {menu && <CardMenu target={liveMenu(menu, table)} onClose={closeMenu} selection={[...selected]} />}
      {peek && (
        <LibraryViewer
          mode={peek.mode}
          cards={peek.mode === 'top' ? peek.cards.filter((c) => peek.ids.includes(c.id)) : peek.cards}
          onClose={closePeek}
        />
      )}
      {tokens && <TokenPicker tab={tokens} onClose={() => setTokens(null)} />}
      {extraDeck && (
        <ExtraDeckDialog
          mode={extraDeck}
          loaded={extraDeck === 'planes' ? !!table?.planechase : !!me?.schemes || !!me?.ongoing?.length}
          onClose={() => setExtraDeck(null)}
        />
      )}
      {attractionDeck && (
        <AttractionDeckDialog loaded={me?.attraction_total ?? 0} onClose={() => setAttractionDeck(false)} />
      )}
      {tokenQuery !== null && (
        <TokenPicker query={tokenQuery.query} draft={tokenQuery.draft} onClose={() => setTokenQuery(null)} />
      )}
      {flow?.stage === 'qty' && (
        <QuantityDialog
          title={`${flow.card.name}: ${actLabel(t, flow.act)}`}
          onClose={() => setFlow(null)}
          onConfirm={(n) => {
            setFlow(null)
            void runAction(flow.card, flow.index, n)
          }}
        />
      )}
      {flow?.stage === 'confirm' && (
        <ConfirmActionDialog
          source={flow.card.name}
          label={actLabel(t, flow.act)}
          onClose={() => setFlow(null)}
          onConfirm={() => {
            setFlow(null)
            void runAction(flow.card, flow.index)
          }}
        />
      )}
      {actionPick && pickSource?.acts?.[actionPick.index]?.k === 'search' && (
        <SearchPickDialog
          act={pickSource.acts[actionPick.index] as Extract<CardAct, { k: 'search' }>}
          source={pickSource.name}
          cards={actionPick.cards}
          onClose={closeActionPick}
          onConfirm={(ids) => {
            send({ type: 'card_action', card: actionPick.card, index: actionPick.index, pick: ids })
            closeActionPick()
          }}
        />
      )}
      {actionPick && pickSource?.acts?.[actionPick.index]?.k === 'regrow' && (
        <GraveyardPickDialog
          act={pickSource.acts[actionPick.index] as Extract<CardAct, { k: 'regrow' }>}
          source={pickSource.name}
          cards={actionPick.cards}
          onClose={closeActionPick}
          onConfirm={(ids) => {
            send({ type: 'card_action', card: actionPick.card, index: actionPick.index, pick: ids })
            closeActionPick()
          }}
        />
      )}
      {showReveal && <RevealOverlay entry={showReveal} onDone={doneReveal} />}
      {showRandom && !showReveal && <RandomPickOverlay key={showRandom.id} entry={showRandom} onDone={doneRandom} />}
      {showRoll && !showReveal && !showStart && <RollOverlay key={showRoll.id} entry={showRoll} onDone={doneRoll} />}
      {showStart && <StartRollOverlay key={showStart.id} entry={showStart} onDone={doneStart} />}
      {showSignal && <SignalBanner entry={showSignal} onDone={doneSignal} />}
      {inviting && table && (
        <Suspense fallback={null}>
          <InviteFriends code={code} seated={table.players.map((p) => p.name)} onClose={() => setInviting(false)} />
        </Suspense>
      )}
      {help && <HotkeyHelp onClose={() => setHelp(false)} />}
      {ending && table && (
        <EndGameDialog
          players={table.players.map((p) => ({ id: p.id, name: p.name }))}
          tournament={table.options.tournament ?? null}
          onClose={() => setEnding(false)}
          onConfirm={(winner, placings) => {
            send({ type: 'end_game', winner, ...(placings ? { placings } : {}) })
            setEnding(false)
          }}
        />
      )}
      {table?.result && resultSeen !== JSON.stringify(table.result) && (
        <GameOverOverlay
          winner={table.result.winner_name}
          fromDraw={table.dealt.length > 0}
          summary={table.result.summary}
          onNewGame={finalView ? undefined : () => send({ type: 'new_game' })}
          onClose={() => setResultSeen(JSON.stringify(table.result))}
        />
      )}
      {reminder && reminderItems.length > 0 && (
        <TriggerPanel
          title={
            reminder === 'end'
              ? t('Before passing: end step triggers')
              : reminder === 'combat'
                ? t('Beginning of combat triggers')
                : myTurn
                  ? t('Upkeep triggers')
                  : t('Your triggers on {name}’s turn', { name: activePlayer?.name ?? '' })
          }
          items={reminderItems}
          onHover={(card) => setHoverPreview(card ? { card, side: 'left' } : null)}
          onClose={() => setReminder(null)}
          footer={
            reminder === 'end' ? (
              <>
                <button
                  onClick={() => setReminder(null)}
                  className="rounded-md border border-line px-3 py-1 text-sm hover:border-parchment/40"
                >
                  {t('Back')}
                </button>
                <button
                  onClick={passTurn}
                  title={t('Hotkey: E')}
                  className="rounded-md btn-ember px-3 py-1 text-sm font-semibold text-ink hover:brightness-110"
                >
                  {t('Pass turn')}
                </button>
              </>
            ) : undefined
          }
        />
      )}
      {showTurnPrompt && (
        <TurnPrompt
          turn={turnNumber}
          onAction={(untap, draw) => {
            if (untap) send({ type: 'untap_all' })
            if (draw) send({ type: 'draw', n: 1 })
            setPromptDone(turnNumber)
          }}
          onAuto={() => updateTableSettings({ autoUntap: true })}
        />
      )}
      <LogSounds log={log} start={logStart} />
      <SoundboardPlayer log={log} start={logStart} />
      {showHistory && table && (
        <HistoryDialog
          log={table.log}
          checkpoints={table.undo.checkpoints}
          pending={!!table.undo.request}
          onRewind={(to) => {
            send({ type: 'rewind', to })
            setShowHistory(false)
          }}
          onClose={() => setShowHistory(false)}
        />
      )}
      {/* Assistindo: sem o painel; a mão aparece só na faixa de baixo, de quem você está seguindo */}
      {table && me && <RevealedHands players={table.players} you={me.id} />}
      {leaving && (
        <LeaveDialog
          onClose={() => setLeaving(false)}
          onKeepSeat={() => navigate('/')}
          onAbandon={() => {
            send({ type: 'abandon' })
            // Se a confirmação do servidor não chegar, sai assim mesmo
            leaveTimer.current = setTimeout(() => navigate('/'), 4000)
          }}
        />
      )}
      {table && <PileWindows players={table.players} you={table.you} />}
      {table && <RevealStrip players={table.players} you={table.you} />}
      {table && <ReactionLayer names={new Map(table.players.map((p) => [p.id, p.name]))} />}
      {askLibrary && table && me && (
        <LibraryRequestDialog
          opponents={table.players.filter((p) => p.id !== me.id && !p.out).map((p) => ({ id: p.id, name: p.name }))}
          play={askLibrary === 'play'}
          onClose={() => setAskLibrary(null)}
          onSend={(player, to, n) => {
            send({ type: 'request_library', player, to, n })
            setAskLibrary(null)
          }}
        />
      )}
      {table && me && table.library_requests.length > 0 && (
        <LibraryRequestBanners
          requests={table.library_requests}
          you={me.id}
          onAnswer={(from, accept) => send({ type: 'answer_library', from, accept })}
          onChoose={() => send({ type: 'library_cards' })}
        />
      )}
      {libraryPick && table && (
        <LibraryPickDialog
          cards={libraryPick.cards}
          owner={table.players.find((p) => p.id === libraryPick.owner)?.name ?? ''}
          dest={table.library_requests.find((r) => r.from === table.you)?.dest ?? null}
          onClose={closeLibraryPick}
          onPick={(card) => {
            send({ type: 'take_library', card })
            closeLibraryPick()
          }}
        />
      )}
      {table && me && table.control.length > 0 && (
        <ControlRequests
          requests={table.control}
          you={me.id}
          onAnswer={(card, accept) => send({ type: 'answer_control', card, accept })}
        />
      )}
      {table?.end_request && (
        <EndBanner
          request={table.end_request}
          you={me?.id ?? 0}
          seated={!!me}
          onVote={(approve) => send({ type: 'end_vote', approve })}
        />
      )}
      {table?.close_request && (
        <CloseBanner
          request={table.close_request}
          you={me?.id ?? 0}
          seated={!!me}
          onVote={(approve) => send({ type: 'close_vote', approve })}
        />
      )}
      {table?.undo.request && me && (
        <UndoBanner
          request={table.undo.request}
          you={me.id}
          onVote={(approve) => send({ type: 'undo_vote', approve })}
        />
      )}
      {showSettings && (
        <Suspense fallback={null}>
          <TableSettingsDialog
            sample={me?.battlefield.find((c) => c.commander && c.image) ?? me?.battlefield.find((c) => c.image) ?? null}
            muted={muted}
            onMuted={(m) => {
              setMuted(m)
              setMutedState(m)
            }}
            onClose={() => setShowSettings(false)}
          />
        </Suspense>
      )}
      <TargetArrows log={log} start={logStart} />
      {selected.size > 0 && (
        <div
          role="toolbar"
          aria-label={t('Selected cards')}
          className="fixed bottom-40 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-sky-400/60 bg-ink/95 py-1 pr-1 pl-4 text-sm shadow-2xl shadow-black"
        >
          <span className="mr-2 whitespace-nowrap text-sky-300">{t('{n} selected', { n: selected.size })}</span>
          <IconButton
            size="sm"
            icon={selectionTapped() ? RotateCcw : RotateCw}
            label={selectionTapped() ? t('Untap selected') : t('Tap selected')}
            hotkey={t('Space')}
            onClick={() => sendSelection('tap')}
          />
          <IconButton
            size="sm"
            icon={Crosshair}
            label={selected.size > 1 ? t('Target with {n} cards…', { n: selected.size }) : t('Target…')}
            hotkey="O"
            onClick={targetSelection}
          />
          <IconButton
            size="sm"
            icon={Hand}
            label={t('Return to hand')}
            hotkey="R"
            onClick={() => sendSelection('hand')}
          />
          <IconButton
            size="sm"
            icon={Tombstone}
            label={t('Send to graveyard')}
            hotkey="D"
            onClick={() => sendSelection('graveyard')}
          />
          <IconButton
            size="sm"
            icon={Ban}
            label={t('Send to exile')}
            hotkey="S"
            onClick={() => sendSelection('exile')}
          />
          <IconButton
            size="sm"
            icon={ArrowUpFromLine}
            label={t('Put on top of library')}
            hotkey="T"
            onClick={() => sendSelection('library', 'top')}
          />
          <IconButton
            size="sm"
            icon={ArrowDownFromLine}
            label={t('Put on bottom of library')}
            hotkey="Y"
            onClick={() => sendSelection('library', 'bottom')}
          />
          {selected.size > 1 && (
            <>
              <IconButton
                size="sm"
                icon={RandomTop}
                label={t('Top of library (random order)')}
                onClick={() => sendSelection('library', 'top', true)}
              />
              <IconButton
                size="sm"
                icon={RandomBottom}
                label={t('Bottom of library (random order)')}
                hotkey="⇧Y"
                onClick={() => sendSelection('library', 'bottom', true)}
              />
            </>
          )}
          <IconButton
            size="sm"
            icon={Layers}
            label={t('Make a pile with them')}
            onClick={() => {
              setPileWindow({ mode: 'new', cards: [...selected] })
              clearSelection()
            }}
          />
          <IconButton size="sm" icon={X} label={t('Clear selection')} hotkey="Esc" onClick={clearSelection} />
        </div>
      )}
      {choosing && (
        <div
          role="status"
          className="fixed top-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-gold/60 bg-ink/95 px-4 py-2 text-sm shadow-2xl shadow-black"
        >
          <span className="text-gold">
            {choosing.mode === 'act' && choosing.act
              ? choosing.act.player
                ? t('{card}: choose the player ({action})', { card: choosing.name, action: choosing.act.label })
                : t('{card}: choose the target on the battlefield ({action})', {
                    card: choosing.name,
                    action: choosing.act.label,
                  })
              : choosing.mode === 'target'
              ? choosing.cards
                ? t('Choose a card or a player for the {n} cards to target', { n: choosing.cards.length })
                : t('Choose a card or a player for {card} to target', { card: choosing.name || t('a card') })
              : choosing.kind === 'equipment'
                ? t('Choose the card to equip {card} to', { card: choosing.name || t('a card') })
                : choosing.kind === 'aura'
                  ? t('Choose the card to enchant with {card}', { card: choosing.name || t('a card') })
                  : t('Choose the card to attach {card} to', { card: choosing.name || t('a card') })}
            {choosing.mode === 'target' && (
              <span className="ml-2 text-xs text-parchment/50">{t('Hold Shift for several targets')}</span>
            )}
            {choosing.mode === 'attach' && (
              <span className="ml-2 text-xs text-parchment/50">{t('Esc leaves it unattached')}</span>
            )}
          </span>
          <button
            onClick={() => setChoosing(null)}
            className="rounded-full border border-line px-2 py-0.5 text-xs text-parchment/70 hover:text-parchment"
          >
            {t('Cancel')} (Esc)
          </button>
        </div>
      )}
      {viewer && viewerPlayer && (
        <ZoneViewer
          player={viewerPlayer}
          zone={viewer.zone}
          mine={viewerPlayer.id === table?.you}
          onClose={() => setViewer(null)}
        />
      )}
      {picking && (
        <Suspense fallback={null}>
          <DeckPicker
            dealt={pickForAi ? [] : (table?.dealt ?? [])}
            title={pickForAi ? t('Choose the deck for {name}', { name: table?.options.pilot?.name ?? '' }) : undefined}
            rules={table?.options.rules}
            taken={(table?.players ?? [])
              .filter((p) => p.id !== (pickForAi ? table?.options.pilot?.seat : table?.you) && p.deck?.kind === 'precon')
              .map((p) => p.deck!.ref)}
            onClose={() => {
              setPicking(false)
              setPickForAi(false)
            }}
            onPick={(d) => {
              send({ type: 'load_deck', kind: d.kind, ref: d.ref, ...(pickForAi ? { for_ai: true } : {}) })
              setPicking(false)
              setPickForAi(false)
            }}
          />
        </Suspense>
      )}
      {cursorNote && !toast && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-line bg-surface px-4 py-2 text-sm shadow-xl"
        >
          {cursorNote}
        </div>
      )}
      {toast && (
        <div
          role="alert"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-gold/50 bg-surface px-4 py-2 text-sm shadow-xl"
        >
          {toast}
        </div>
      )}
    </TableCtx.Provider>
  )
}

/**
 * O menu aberto mostra a carta como ela está agora (marcadores, virada...), não como estava ao
 * abrir: assim o número muda na hora ao clicar em + / − com o menu aberto.
 */
function liveMenu(menu: MenuTarget, table: TableState | null): MenuTarget {
  if (!table) return menu
  if (menu.zone === 'graveyard' || menu.zone === 'exile') {
    // Cemitério e exílio: os marcadores e a nota mudam com o menu aberto
    for (const p of table.players) {
      const card = p[menu.zone].find((c) => c.id === menu.card.id)
      if (card) return card === menu.card ? menu : { ...menu, card }
    }
    return menu
  }
  if (menu.zone !== 'battlefield') return menu
  for (const p of table.players) {
    const card = p.battlefield.find((c) => c.id === menu.card.id)
    if (card) return card === menu.card ? menu : { ...menu, card, tapped: card.tapped }
  }
  return menu
}

/**
 * Mesa de treino: com qual dos seus dois lugares você está jogando agora e o botão para trocar. O
 * lugar de que você está jogando fica embaixo, com a mão; passar o turno troca sozinho.
 */
/** Treino: entregar o segundo lugar à sua IA (Minha conta → Minha IA) ou pegar de volta */
function PilotSwitch({
  pilot,
  onToggle,
}: {
  pilot: { name: string; online: boolean; hold: boolean } | null
  onToggle: (on: boolean) => void
}) {
  const t = useT()
  if (!pilot)
    return (
      <div className="mt-1.5 flex items-center gap-2 px-2 text-xs text-parchment/60">
        <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <button onClick={() => onToggle(true)} className="text-left text-sky-300 hover:underline">
          {t('Hand this seat to my AI')}
        </button>
        <Link to="/account" className="ml-auto shrink-0 text-parchment/45 hover:text-gold" title={t('My AI')}>
          {t('Set up')}
        </Link>
      </div>
    )
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md bg-sky-400/10 px-2 py-1 text-xs text-sky-200">
      <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="block truncate" title={pilot.name}>
          {t('{name} plays the other seat', { name: pilot.name })}
        </span>
        <span className={`block text-[11px] ${pilot.hold ? 'text-amber-300' : pilot.online ? 'text-emerald-300' : 'text-parchment/50'}`}>
          {pilot.hold ? t('waiting for you') : pilot.online ? t('connected') : t('not connected')}
        </span>
      </span>
      <button
        onClick={() => onToggle(false)}
        className="ml-auto shrink-0 rounded-full border border-sky-300/50 px-2.5 py-0.5 font-semibold hover:bg-sky-300/15"
      >
        {t('Take it back')}
      </button>
    </div>
  )
}

/**
 * Mesa casual: quem abriu põe a própria IA num lugar vazio (antes do primeiro turno), escolhe o
 * deck dela e pode tirá-la. Para todos, o aviso de que a mesa com IA não conta para nada.
 */
function AiSeat({
  pilot,
  aiGame,
  canAdd,
  mine,
  started,
  deck,
  onToggle,
  onPickDeck,
}: {
  pilot: { name: string; online: boolean; hold: boolean } | null
  aiGame: boolean
  canAdd: boolean
  mine: boolean
  started: boolean
  deck: string | null
  onToggle: (on: boolean) => void
  onPickDeck: () => void
}) {
  const t = useT()
  if (!pilot) {
    if (canAdd)
      return (
        <div className="mt-1.5 flex items-center gap-2 px-2 text-xs text-parchment/60">
          <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <button
            onClick={() => onToggle(true)}
            title={t('The game will not count for anything: ranking, rating, achievements or replay.')}
            className="text-left text-sky-300 hover:underline"
          >
            {t('Bring my AI to a free seat')}
          </button>
          <Link to="/account" className="ml-auto shrink-0 text-parchment/45 hover:text-gold" title={t('My AI')}>
            {t('Set up')}
          </Link>
        </div>
      )
    return aiGame ? (
      <p className="mt-1.5 px-2 text-xs text-sky-300/80">{t('An AI played at this table: the game does not count.')}</p>
    ) : null
  }
  return (
    <div className="mt-2 space-y-1.5 rounded-md bg-sky-400/10 px-2 py-1.5 text-xs text-sky-200">
      <div className="flex items-start gap-2">
        <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="block font-semibold break-words">{t('{name} (AI) is playing', { name: pilot.name })}</span>
          <span
            className={`block text-[11px] ${pilot.hold ? 'text-amber-300' : pilot.online ? 'text-emerald-300' : 'text-parchment/50'}`}
          >
            {pilot.hold ? t('waiting (Alert)') : pilot.online ? t('connected') : t('not connected')}
            {mine && !started && ` · ${deck ?? t('no deck yet')}`}
          </span>
        </span>
      </div>
      {mine && (
        <div className="flex flex-wrap gap-1.5 pl-5.5">
          {!started && (
            <button
              onClick={onPickDeck}
              className="rounded-full border border-sky-300/50 px-2.5 py-0.5 font-semibold hover:bg-sky-300/15"
            >
              {t('Its deck')}
            </button>
          )}
          <button
            onClick={() => onToggle(false)}
            className="rounded-full border border-sky-300/50 px-2.5 py-0.5 font-semibold hover:bg-sky-300/15"
          >
            {t('Remove')}
          </button>
        </div>
      )}
      <p className="pl-5.5 text-[11px] text-sky-200/60">{t('With an AI at the table, the game does not count for anything.')}</p>
    </div>
  )
}

function PracticeSwitch({
  players,
  you,
  onSwitch,
}: {
  players: { id: number; name: string }[]
  you: number
  onSwitch: () => void
}) {
  const t = useT()
  const other = players.find((p) => p.id !== you)
  const current = players.find((p) => p.id === you)
  if (!other || !current) return null
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md bg-violet-400/10 px-2 py-1 text-xs text-violet-200">
      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{t('Practice · playing as {name}', { name: current.name })}</span>
      <button
        onClick={onSwitch}
        title={t('Hotkey: Tab')}
        className="ml-auto shrink-0 rounded-full border border-violet-300/50 px-2.5 py-0.5 font-semibold hover:bg-violet-300/15"
      >
        {t('Play as {name}', { name: other.name })}
      </button>
    </div>
  )
}
