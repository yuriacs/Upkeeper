import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { LogItem } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { logSound, playSound } from '../../lib/tableSounds'
import { Coins, Dices, Globe2, ImageDown, Megaphone, ThumbsUp } from 'lucide-react'
import { CardImg } from './CardImg'
import { PlaneImage } from './ExtraDecks'
import type { GameSummary } from '../../hooks/useTableSocket'
import { ToolbarMenu } from './ToolbarMenu'
import { wonText } from './logText'
import { useTable } from './tableUtils'
import { CardBack } from './TableKit'

/*
 * O que aparece sozinho durante a partida: carta revelada, dados, setas de alvo, sinais e o fim da
 * partida. As janelas que alguém abre ficam em TableDialogs (carregadas sob demanda).
 */

const PLANE_KINDS = new Set(['planes', 'planeswalk', 'planar_roll'])

/** Carta revelada: aparece para todos por alguns segundos (vem do log, então chega a todo mundo). */
export function RevealOverlay({ entry, onDone }: { entry: LogItem; onDone: () => void }) {
  const t = useT()
  useEffect(() => {
    const timer = setTimeout(onDone, entry.cards && entry.cards.length > 1 ? 7000 : 4500)
    return () => clearTimeout(timer)
  }, [entry, onDone])
  return (
    <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-black/40">
      <div className="animate-[flip-in_0.35s_ease-out] text-center">
        <p className="mb-3 text-sm font-semibold text-parchment/80">
          {entry.kind === 'visit'
            ? entry.cards?.length
              ? t('{who} rolled {n}: visiting', { who: entry.who, n: entry.n ?? 0 })
              : t('{who} rolled {n}: no Attraction lit', { who: entry.who, n: entry.n ?? 0 })
            : entry.kind === 'attraction_open'
              ? t('{who} opened an Attraction', { who: entry.who })
              : entry.kind === 'planar_roll'
                ? entry.what === 'walk'
                  ? t('{who} rolled the planar die: planeswalk!', { who: entry.who })
                  : entry.what === 'chaos'
                    ? t('{who} rolled the planar die: chaos!', { who: entry.who })
                    : t('{who} rolled the planar die: blank', { who: entry.who })
                : entry.kind === 'planes'
                  ? t('{who} set up the planar deck. First plane:', { who: entry.who })
                  : entry.kind === 'planeswalk'
                  ? t('{who} planeswalked to {card}', { who: entry.who, card: entry.card ?? '' })
                  : entry.kind === 'scheme'
                    ? entry.what === 'ongoing'
                      ? t('{who} set an ongoing scheme in motion', { who: entry.who })
                      : t('{who} set a scheme in motion', { who: entry.who })
                    : entry.cards && entry.cards.length > 1
            ? t('{who} revealed the top {n} cards of their library', { who: entry.who, n: entry.cards.length })
            : entry.frm === 'library'
              ? t('{who} revealed the top card of their library', { who: entry.who })
              : t('{who} revealed', { who: entry.who })}
        </p>
        {entry.kind === 'planar_roll' && (
          <span className="mx-auto mb-3 grid h-14 w-14 animate-[roll-pop_0.45s_cubic-bezier(0.2,1.6,0.4,1)_both] place-items-center rounded-xl border-2 border-gold bg-ink text-3xl font-bold text-gold shadow-lg shadow-black">
            {entry.what === 'walk' ? <Globe2 className="h-8 w-8" aria-hidden /> : entry.what === 'chaos' ? '✺' : ''}
          </span>
        )}
        {entry.kind === 'visit' && (
          <span className="mx-auto mb-3 grid h-14 w-14 animate-[roll-pop_0.45s_cubic-bezier(0.2,1.6,0.4,1)_both] place-items-center rounded-xl border-2 border-gold bg-ink text-3xl font-bold text-gold shadow-lg shadow-black">
            {entry.n}
          </span>
        )}
        {entry.cards && (entry.cards.length > 1 || entry.kind === 'visit') ? (
          <div className="flex max-w-[90vw] flex-wrap justify-center gap-3">
            {entry.cards.map((c, i) => (
              <figure key={i} className="relative">
                <CardImg
                  src={c.image}
                  alt={c.name}
                  className={`${entry.cards!.length > 5 ? 'w-36' : 'w-48'} rounded-[4.5%] shadow-2xl shadow-black`}
                />
                {c.midway && (
                  <figcaption className="absolute inset-x-2 bottom-2 rounded bg-amber-200/95 px-1.5 py-1 text-[0.7rem] leading-tight font-semibold text-ink">
                    {t('Midway counter: copy the card exiled with it (you may cast the copy for free)')}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        ) : PLANE_KINDS.has(entry.kind) ? (
          (entry.kind !== 'planar_roll' || entry.what === 'walk') &&
          entry.image && <PlaneImage card={{ name: entry.card ?? '', image: entry.image }} className="w-[min(90vw,34rem)] shadow-2xl shadow-black" />
        ) : (
          entry.image && (
            <CardImg src={entry.image} alt={entry.card ?? ''} className="w-72 rounded-[4.5%] shadow-2xl shadow-black" />
          )
        )}
      </div>
    </div>
  )
}

/**
 * Carta aleatória da mão (revelar, descartar, exilar): o servidor já sorteou; aqui todos veem um
 * "sorteio" passando pelos versos das cartas da mão, desacelerando até parar numa, que vira e mostra
 * a carta. A posição onde para é só da animação (a mão é escondida), igual para todos (vem do id).
 */
export function RandomPickOverlay({ entry, onDone }: { entry: LogItem; onDone: () => void }) {
  const t = useT()
  const { players } = useTable()
  const owner = players.find((p) => p.seat === entry.seat) ?? null
  const k = Math.max(1, Math.min(entry.n ?? 1, 9))
  const final = (entry.id ?? 0) % k
  // Duas voltas pelas cartas e para na escolhida; cada passo um pouco mais lento
  const delays = useMemo(() => {
    const total = k > 1 ? k * 2 + final : 0
    return Array.from({ length: total }, (_, i) => 55 + 300 * (i / Math.max(1, total - 1)) ** 2.2)
  }, [k, final])
  const [step, setStep] = useState(0)
  const [shown, setShown] = useState(k === 1)
  useEffect(() => {
    if (step < delays.length) {
      const timer = setTimeout(() => setStep((n) => n + 1), delays[step])
      return () => clearTimeout(timer)
    }
    const timer = setTimeout(() => setShown(true), k > 1 ? 550 : 250)
    return () => clearTimeout(timer)
  }, [step, delays, k])
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(onDone, 3600)
    return () => clearTimeout(timer)
  }, [shown, onDone])
  const active = k > 1 ? step % k : 0
  const settled = step >= delays.length
  const caption =
    entry.to === 'graveyard'
      ? t('{who} discards at random', { who: entry.who })
      : entry.to === 'exile'
        ? t('{who} exiles at random from their hand', { who: entry.who })
        : t('{who} picks a random card from their hand', { who: entry.who })
  const result =
    entry.to === 'graveyard'
      ? t('Discarded: {card}', { card: entry.card ?? '' })
      : entry.to === 'exile'
        ? t('Exiled: {card}', { card: entry.card ?? '' })
        : t('Revealed: {card}', { card: entry.card ?? '' })
  return (
    <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-black/55">
      <div className="text-center">
        <p className="mb-4 flex items-center justify-center gap-2 text-sm font-semibold text-parchment/85">
          <Dices className="h-4 w-4 text-gold" aria-hidden />
          {caption}
          {(entry.n ?? 0) > 1 && <span className="text-parchment/50">· {t('{n} cards in hand', { n: entry.n ?? 0 })}</span>}
        </p>
        {!shown ? (
          <div className="flex items-end justify-center px-6 pt-6">
            {Array.from({ length: k }, (_, i) => {
              const on = i === active
              const tilt = (i - (k - 1) / 2) * 5
              return (
                <div
                  key={i}
                  style={{
                    transform: `rotate(${tilt}deg)${on ? ' translateY(-22px) scale(1.08)' : ''}`,
                    marginLeft: i ? -28 : 0,
                    zIndex: on ? 20 : i,
                  }}
                  className={`relative origin-bottom transition-all duration-100 ${
                    on ? (settled ? 'lottery-picked' : '') : 'opacity-60 brightness-75'
                  }`}
                >
                  <CardBack
                    width={96}
                    sleeve={owner}
                    className={on ? 'shadow-[0_0_0_3px_#e8c76a,0_0_26px_rgba(232,199,106,0.8)]' : 'shadow-lg shadow-black'}
                  />
                </div>
              )
            })}
          </div>
        ) : (
          <div className="relative inline-block">
            {Array.from({ length: 14 }, (_, i) => {
              const a = (i / 14) * Math.PI * 2
              return (
                <span
                  key={i}
                  className="roll-spark text-gold"
                  style={{ '--dx': `${Math.cos(a) * 190}px`, '--dy': `${Math.sin(a) * 240}px` } as CSSProperties}
                />
              )
            })}
            {entry.image ? (
              <CardImg
                src={entry.image}
                alt={entry.card ?? ''}
                className="flip-in w-72 rounded-[4.5%] shadow-[0_0_0_3px_#e8c76a,0_0_40px_rgba(232,199,106,0.55)]"
              />
            ) : (
              <CardBack width={288} sleeve={owner} className="flip-in" />
            )}
            <p className="mt-3 text-base font-semibold text-gold">{result}</p>
          </div>
        )}
      </div>
    </div>
  )
}

/** Dados e moeda: o resultado sai do servidor e aparece no log para todos. */
export function DiceMenu() {
  const t = useT()
  const { send } = useTable()
  // Dado personalizado ("d?"): o jogador escolhe quantos lados (2 a 1000)
  const [sides, setSides] = useState('100')
  const n = Math.round(Number(sides))
  const valid = Number.isFinite(n) && n >= 2 && n <= 1000
  return (
    <ToolbarMenu
      icon={Dices}
      label={t('Dice')}
      rows={[
        { icon: Coins, label: t('Flip a coin'), hotkey: 'Shift+C', onClick: () => send({ type: 'roll', sides: 2 }) },
        { text: 'd6', label: t('Roll a d{sides}', { sides: 6 }), hotkey: '`', onClick: () => send({ type: 'roll', sides: 6 }) },
        {
          text: 'd20',
          label: t('Roll a d{sides}', { sides: 20 }),
          hotkey: 'Shift+`',
          onClick: () => send({ type: 'roll', sides: 20 }),
        },
      ]}
      extra={(close) => (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return
            send({ type: 'roll', sides: n })
            close()
          }}
          className="flex items-center gap-2 border-t border-line px-3 pt-1.5 pb-1 text-xs text-parchment/60"
        >
          {t('Custom die')}
          <span className="ml-auto">d</span>
          <input
            type="number"
            min={2}
            max={1000}
            value={sides}
            onChange={(e) => setSides(e.target.value)}
            aria-label={t('Number of sides')}
            className="w-14 rounded border border-line bg-transparent px-1 py-0.5 text-center"
          />
          <button
            disabled={!valid}
            className="rounded border border-line px-2 py-0.5 transition enabled:hover:border-gold enabled:hover:text-gold disabled:opacity-40"
          >
            {t('Roll')}
          </button>
        </form>
      )}
    />
  )
}


/**
 * Setas de alvo ("Mirar…"): da carta até a carta ou o jogador mirado, por alguns segundos, na
 * tela de todos. As posições vêm da própria página (data-card-id e data-seat-avatar), então a
 * seta acompanha a carta se o campo mudar de tamanho.
 */
export function TargetArrows({ log, start }: { log: LogItem[]; start: number | null }) {
  const [seen, setSeen] = useState(0)
  const [, setFrame] = useState(0)
  const active = log.filter((e) => e.kind === 'target' && (e.ref || e.refs) && (e.id ?? 0) > Math.max(start ?? Infinity, seen))
  const lastId = active.at(-1)?.id ?? 0
  useEffect(() => {
    if (!lastId) return
    let raf = 0
    const loop = () => {
      setFrame((f) => (f + 1) % 1000)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    playSound('target')
    const timer = setTimeout(() => setSeen(lastId), 5000)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [lastId])
  if (!active.length) return null
  const center = (selector: string) => {
    const el = document.querySelector(selector)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
  }
  const arrows = active.flatMap((e) => {
    const to = e.to_ref ? center(`[data-card-id="${e.to_ref}"]`) : center(`[data-seat-avatar="${e.to_seat}"]`)
    if (!to) return []
    return (e.refs ?? [e.ref]).flatMap((ref) => {
      const from = center(`[data-card-id="${ref}"]`)
      if (!from) return []
      // Para um pouco antes do centro do alvo, para a ponta não ficar escondida
      const dx = to.x - from.x
      const dy = to.y - from.y
      const len = Math.max(1, Math.hypot(dx, dy))
      const end = { x: to.x - (dx / len) * 18, y: to.y - (dy / len) * 18 }
      return [{ id: `${e.id}-${ref}`, from, to: end, target: to }]
    })
  })
  return (
    <svg className="pointer-events-none fixed inset-0 z-[35] h-full w-full" aria-hidden>
      <defs>
        <marker id="target-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-gold)" />
        </marker>
      </defs>
      {arrows.map((a) => (
        <g key={a.id}>
          <line
            x1={a.from.x}
            y1={a.from.y}
            x2={a.to.x}
            y2={a.to.y}
            stroke="#000"
            strokeOpacity={0.6}
            strokeWidth={8}
            strokeLinecap="round"
          />
          <line
            x1={a.from.x}
            y1={a.from.y}
            x2={a.to.x}
            y2={a.to.y}
            stroke="var(--color-gold)"
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray="10 6"
            markerEnd="url(#target-head)"
            className="animate-[dash_0.8s_linear_infinite]"
          />
          <circle cx={a.from.x} cy={a.from.y} r={7} fill="var(--color-gold)" stroke="#000" strokeWidth={2} />
          <circle cx={a.target.x} cy={a.target.y} r={22} fill="none" stroke="var(--color-gold)" strokeWidth={3} />
        </g>
      ))}
    </svg>
  )
}

/**
 * Aviso rápido de um jogador (Alerta ou Sem resposta), no alto da mesa por um instante, para todos.
 * Não bloqueia nada: a mesa continua clicável por baixo.
 */
export function SignalBanner({ entry, onDone }: { entry: LogItem; onDone: () => void }) {
  const t = useT()
  useEffect(() => {
    const timer = setTimeout(onDone, 2500)
    return () => clearTimeout(timer)
  }, [entry, onDone])
  const alert = entry.what === 'alert'
  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-40 flex justify-center px-4">
      <div
        role="status"
        className={`flex animate-[flip-in_0.3s_ease-out] items-center gap-3 rounded-xl border px-6 py-3 shadow-2xl shadow-black ${
          alert ? 'border-red-400/70 bg-red-950/95 text-red-100' : 'border-emerald-400/60 bg-emerald-950/95 text-emerald-100'
        }`}
      >
        {alert ? <Megaphone className="h-6 w-6 text-red-300" aria-hidden /> : <ThumbsUp className="h-6 w-6 text-emerald-300" aria-hidden />}
        <p className="text-lg">
          <span className="font-semibold">{entry.who}</span>
          {': '}
          {alert ? t('Alert! I have a response') : t('No response')}
        </p>
      </div>
    </div>
  )
}

/** Toca os sons das novidades do log (dados, moeda, embaralhar, revelar, chat, entrada). */
export function LogSounds({ log, start }: { log: LogItem[]; start: number | null }) {
  const last = useRef<number | null>(null)
  useEffect(() => {
    if (start === null) return
    last.current ??= start
    for (const e of log) {
      if ((e.id ?? 0) <= last.current) continue
      const sound = logSound(e)
      if (sound) playSound(sound)
    }
    last.current = Math.max(last.current, log.at(-1)?.id ?? 0)
  }, [log, start])
  return null
}

const GameSummaryShare = lazy(() => import('./GameSummaryShare'))

/** Fim de partida: aparece para todos, com a opção de jogar de novo com os mesmos decks e o resumo para compartilhar. */
export function GameOverOverlay({
  winner,
  fromDraw,
  summary,
  onNewGame,
  onClose,
}: {
  winner: string | null
  fromDraw: boolean
  summary?: GameSummary
  /** Sem: a mesa já fechou (partida confirmada), não dá para jogar de novo nela */
  onNewGame?: () => void
  onClose: () => void
}) {
  const t = useT()
  const [sharing, setSharing] = useState(false)
  if (sharing && summary)
    return (
      <Suspense fallback={null}>
        <GameSummaryShare summary={summary} winner={winner} onClose={() => setSharing(false)} />
      </Suspense>
    )
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-label={t('Game over')}
        className="w-full max-w-md animate-[flip-in_0.4s_ease-out] rounded-2xl border border-gold/60 bg-ink p-6 text-center shadow-2xl shadow-black"
      >
        <p className="text-5xl" aria-hidden>
          🏆
        </p>
        <p className="mt-2 text-sm tracking-wide text-parchment/60 uppercase">{t('Game over')}</p>
        <p className="font-display mt-1 text-4xl text-gold">
          {winner ? wonText(t, winner) : t('No winner')}
        </p>
        {fromDraw && winner && (
          <p className="mt-2 text-xs text-parchment/50">{t('Result saved to the deal and the ranking.')}</p>
        )}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {onNewGame && (
            <button
              onClick={onNewGame}
              className="rounded-md btn-ember px-4 py-2 text-sm font-semibold text-ink hover:brightness-110"
            >
              {t('Play again (same decks)')}
            </button>
          )}
          {summary && (
            <button
              onClick={() => setSharing(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-gold/60 px-4 py-2 text-sm text-gold hover:bg-gold/10"
            >
              <ImageDown className="h-4 w-4" aria-hidden />
              {t('Share summary')}
            </button>
          )}
          <button
            onClick={onClose}
            className="rounded-md border border-line px-4 py-2 text-sm hover:border-parchment/40"
          >
            {t('Look at the table')}
          </button>
        </div>
      </div>
    </div>
  )
}
