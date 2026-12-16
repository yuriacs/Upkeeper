import { memo, useEffect, useRef, useState } from 'react'
import { Eye, Lock } from 'lucide-react'
import { ChatText, LogText } from './CardLink'
import { useCardLookup } from './cardLookup'
import { isNotice, logText } from './logText'
import { type LogItem, type TablePlayer, type Whisper } from '../../hooks/useTableSocket'
import { useAuth } from '../../lib/auth'
import { useT } from '../../lib/i18n'
import { QUOTE_EVENT, stopTyping, TYPING_EVERY_MS, useTyping, type QuoteDetail } from '../../lib/tableTyping'
import { SEAT_DOT } from './tableLook'

/** Mensagem de chat (de jogador ou de quem assiste) */
const isChat = (e: LogItem) => e.kind === 'chat' || e.kind === 'spectator_chat'
const NO_WHISPERS: Whisper[] = []

/** Uma linha do chat: registro da mesa ou cochicho (encaixado logo depois do registro em que foi mandado) */
type Line = { log: LogItem; whisper?: undefined } | { whisper: Whisper; log?: undefined }

// memo: a mesa re-renderiza a cada clique, arraste e menu; o log só muda quando chega uma ação
export const TableLog = memo(function TableLog({
  log,
  players,
  onChat,
  onTyping,
  whispers = NO_WHISPERS,
  you,
  onWhisper,
  onTypingSignal,
}: {
  log: LogItem[]
  /** Para ligar os nomes de carta à carta na mesa (prévia e destaque) */
  players: TablePlayer[]
  /** Sem: só leitura. Quem assiste também conversa (a mensagem vai marcada como de espectador) */
  onChat?: (text: string) => void
  /** Avisa quando o campo de mensagem ganha ou perde o foco (a mesa troca o brilho de lugar) */
  onTyping?: (typing: boolean) => void
  /** Cochichos que você mandou ou recebeu */
  whispers?: Whisper[]
  /** Seu id (sentado à mesa); sem ele, nada de cochicho nem de "digitando" */
  you?: number
  /** Manda um cochicho (só para essa pessoa) */
  onWhisper?: (to: number, text: string) => void
  /** Avisa a mesa que você está digitando (to: só para quem vai receber o cochicho) */
  onTypingSignal?: (to: number | null) => void
}) {
  const t = useT()
  const lookup = useCardLookup(players)
  const [tab, setTab] = useState<'all' | 'chat' | 'actions'>('all')
  const [text, setText] = useState('')
  // Para quem vai a mensagem: null = a mesa toda; um id = cochicho só para essa pessoa
  const [to, setTo] = useState<number | null>(null)
  const others = players.filter((p) => p.id !== you && !p.ai_of)
  const target = to === null ? null : (others.find((p) => p.id === to) ?? null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastSignal = useRef(0)
  const signal = (next: string) => {
    if (!onTypingSignal || !next.trim()) return
    const now = Date.now()
    if (now - lastSignal.current < TYPING_EVERY_MS) return
    lastSignal.current = now
    onTypingSignal(target ? target.id : null)
  }
  // Alt+clique numa carta à vista: cita aquela cópia ([[Nome#id]] mostra só o nome, e o link acende a carta)
  useEffect(() => {
    const quote = (ev: Event) => {
      const { id, name } = (ev as CustomEvent<QuoteDetail>).detail
      setText((cur) => {
        const piece = `[[${name}#${id}]]`
        const joined = cur && !cur.endsWith(' ') ? `${cur} ${piece} ` : `${cur}${piece} `
        return joined.length > 300 ? cur : joined
      })
      setTab((cur) => (cur === 'actions' ? 'all' : cur))
      requestAnimationFrame(() => {
        const el = inputRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      })
    }
    window.addEventListener(QUOTE_EVENT, quote)
    return () => window.removeEventListener(QUOTE_EVENT, quote)
  }, [])
  // Quem está digitando (o aviso de cochicho só chega para quem vai receber)
  const typing = useTyping()
  const typers = typing
    .map((x) => ({ ...x, player: players.find((p) => p.id === x.by) }))
    .filter((x) => x.player && x.by !== you)
  // A mensagem de quem estava digitando chegou: o aviso some na hora
  const lastChat = log.findLast(isChat)
  const lastChatSeat = lastChat?.kind === 'chat' ? lastChat.seat : null
  const lastWhisper = whispers.at(-1)
  useEffect(() => {
    const p = players.find((x) => x.seat === lastChatSeat)
    if (p) stopTyping(p.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando chega mensagem nova
  }, [lastChat?.id])
  useEffect(() => {
    if (lastWhisper) stopTyping(lastWhisper.from)
  }, [lastWhisper])
  // Mensagens novas de outras pessoas desde a última vez que a aba Chat foi aberta (as que já
  // estavam no log ao abrir a mesa não contam)
  const { user } = useAuth()
  const lastChatId = log.findLast(isChat)?.id ?? 0
  const [chatSeen, setChatSeen] = useState<number | null>(null)
  if (chatSeen === null && log.length > 0) setChatSeen(lastChatId)
  if (tab === 'chat' && chatSeen !== null && chatSeen < lastChatId) setChatSeen(lastChatId)
  // Cochichos recebidos também contam como mensagem nova (pelo número deles, à parte do log)
  const lastWhisperIn = whispers.findLast((w) => w.from !== you)?.id ?? 0
  const [whisperSeen, setWhisperSeen] = useState<number | null>(null)
  if (whisperSeen === null && log.length > 0) setWhisperSeen(lastWhisperIn)
  if (tab === 'chat' && whisperSeen !== null && whisperSeen < lastWhisperIn) setWhisperSeen(lastWhisperIn)
  const unread =
    (chatSeen === null ? 0 : log.filter((e) => isChat(e) && (e.id ?? 0) > chatSeen && e.who !== user?.username).length) +
    (whisperSeen === null ? 0 : whispers.filter((w) => w.from !== you && w.id > whisperSeen).length)
  const lines: Line[] = []
  let wi = 0
  for (const e of log) {
    lines.push({ log: e })
    while (wi < whispers.length && whispers[wi].after <= (e.id ?? 0)) lines.push({ whisper: whispers[wi++] })
  }
  while (wi < whispers.length) lines.push({ whisper: whispers[wi++] })
  const items = lines
    .reverse()
    // Conversa de quem assiste só aparece na aba Chat (o "Tudo" fica com o jogo e o chat dos jogadores)
    .filter(({ log: e }) =>
      !e ? tab !== 'actions' : tab === 'all' ? e.kind !== 'spectator_chat' : tab === 'chat' ? isChat(e) : !isChat(e),
    )
  const tabs: [typeof tab, string][] = [
    ['all', t('All')],
    ['chat', t('Chat')],
    ['actions', t('Actions')],
  ]
  return (
    // Brilho dourado enquanto se digita: o teclado está no chat, não na mesa
    <div className="flex max-h-64 min-h-32 flex-1 flex-col rounded-lg border border-line bg-surface/60 transition-shadow focus-within:border-gold/60 focus-within:shadow-[0_0_14px_2px_rgb(var(--gold-rgb)/0.35)] lg:max-h-none lg:min-h-40">
      <div className="flex gap-4 border-b border-line px-3 pt-2 text-xs font-semibold tracking-wide uppercase">
        {tabs.map(([key, label]) => {
          const fresh = key === 'chat' && unread > 0
          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              aria-label={fresh ? t('{label} ({n} new messages)', { label, n: unread }) : undefined}
              className={`inline-flex items-center gap-1.5 pb-1.5 ${
                tab === key
                  ? 'border-b-2 border-gold'
                  : fresh
                    ? 'animate-pulse text-gold'
                    : 'text-parchment/45 hover:text-parchment'
              }`}
            >
              {label}
              {fresh && (
                <span className="rounded-full bg-gold px-1.5 text-[0.6rem] leading-4 font-bold text-ink tabular-nums">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2 text-xs text-parchment/70">
        {items.length === 0 && <li className="text-parchment/35">{t('Nothing happened yet.')}</li>}
        {items.map(({ log: e, whisper: w }, i) =>
          w ? (
            // Cochicho: só você e a outra pessoa veem
            <li key={`w${w.id}`} className="rounded bg-violet-400/10 px-1 text-violet-100">
              <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${SEAT_DOT[w.seat - 1] ?? 'bg-parchment/35'}`} />
              <Lock className="mr-0.5 inline h-2.5 w-2.5 align-[-1px] text-violet-300" aria-hidden />
              <span className="font-semibold">
                {w.from === you ? t('You → {name}', { name: w.to_name }) : t('{name} → you', { name: w.from_name })}
              </span>
              <span className="sr-only"> ({t('whisper')})</span>: <ChatText text={w.text} lookup={lookup} />
            </li>
          ) : (
          <li key={e.id ?? log.length - i} className={isChat(e) ? 'text-parchment' : isNotice(e) ? 'text-sky-300' : ''}>
            <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${SEAT_DOT[e.seat - 1] ?? 'bg-parchment/35'}`} />
            {e.kind === 'spectator_chat' ? (
              <>
                <span className="font-semibold text-parchment/75">{e.who}</span>{' '}
                <span className="mr-0.5 inline-flex items-center gap-0.5 rounded bg-sky-400/15 px-1 align-[1px] text-[0.6rem] font-semibold tracking-wide text-sky-300 uppercase">
                  <Eye className="h-2.5 w-2.5" aria-hidden />
                  {t('spectator')}
                </span>
                : <ChatText text={e.text ?? ''} lookup={lookup} />
              </>
            ) : e.kind === 'chat' ? (
              <>
                <span className="font-semibold">{e.who}:</span> <ChatText text={e.text ?? ''} lookup={lookup} />
              </>
            ) : (
              <LogText text={logText(t, e)} e={e} lookup={lookup} />
            )}
          </li>
          ),
        )}
      </ol>
      {typers.length > 0 && (
        <p aria-live="polite" className="truncate px-3 pb-1 text-[0.7rem] text-parchment/50 italic">
          {typers.length > 2
            ? t('Several people are typing…')
            : typers
                .map((x) =>
                  x.to === null
                    ? t('{name} is typing…', { name: x.player!.name })
                    : t('{name} is whispering to you…', { name: x.player!.name }),
                )
                .join(' · ')}
        </p>
      )}
      {onChat && (
        <form
          className="flex gap-1.5 border-t border-line p-2"
          onSubmit={(e) => {
            e.preventDefault()
            // Enter envia e continua no chat. Enter vazio (ou Esc) devolve o teclado para a mesa
            if (!text.trim()) {
              ;(document.activeElement as HTMLElement | null)?.blur()
              return
            }
            if (target && onWhisper) onWhisper(target.id, text.trim().slice(0, 300))
            else onChat(text.trim().slice(0, 300))
            setText('')
            lastSignal.current = 0
          }}
        >
          {/* Para quem: a mesa toda ou um cochicho só para um jogador */}
          {onWhisper && others.length > 0 && (
            <select
              value={target ? String(target.id) : ''}
              onChange={(e) => setTo(e.target.value ? Number(e.target.value) : null)}
              aria-label={t('Send to')}
              title={t('Whisper: only this player sees the message')}
              className={`max-w-24 shrink-0 rounded-md border bg-ink px-1 text-xs focus:border-gold focus:outline-none ${
                target ? 'border-violet-400/60 text-violet-200' : 'border-line text-parchment/70'
              }`}
            >
              <option value="">{t('Everyone')}</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  🔒 {p.name}
                </option>
              ))}
            </select>
          )}
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              signal(e.target.value)
            }}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
            onFocus={() => onTyping?.(true)}
            onBlur={() => onTyping?.(false)}
            maxLength={300}
            placeholder={
              target ? t('Whisper to {name}…', { name: target.name }) : t('Message… ([[card]] makes a link)')
            }
            title={t(
              'Card names on the table become links. To link any card, write it as [[Card name]]. Alt+click a card on the table to quote that exact copy.',
            )}
            id="table-chat"
            aria-label={t('Chat message')}
            className="min-w-0 flex-1 rounded-md border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none"
          />
          {/* Sem roubar o foco do campo: depois de enviar, segue digitando */}
          <button onMouseDown={(e) => e.preventDefault()} className="rounded-md bg-gold px-2.5 text-xs font-semibold text-ink">{t('Send')}</button>
        </form>
      )}
    </div>
  )
})
