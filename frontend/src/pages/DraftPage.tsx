/*
 * Um draft de cubo (/cube-draft/:code), ao vivo pelo WebSocket (/ws/drafts/:code/):
 * - sala de espera: o link para os amigos, quem já entrou e o botão de começar (de quem abriu);
 * - escolhas: o pacote da vez, as suas escolhas e quem está esperando pacote;
 * - montagem: escolhas → deck (e reserva), terrenos básicos, comandante, e o link da mesa.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, Crown, LogOut, Minus, Play, Plus, Swords, UserMinus, Wand2 } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useTitle } from '../hooks/useTitle'
import { getAuthToken, wsUrl } from '../lib/api'
import { useT } from '../lib/i18n'
import { COLOR_ORDER, colorGroup, draftMessage, type DraftCard, type DraftView } from '../lib/cubes'
import { CardGrid, CardPic } from './CubesPage'

const small =
  'inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-sm transition hover:border-gold hover:text-gold disabled:opacity-50'
const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-md btn-ember px-4 py-2 font-semibold text-ink transition hover:brightness-110 disabled:opacity-50'

type Msg = { type: string; [key: string]: unknown }

/** Conexão do draft: a visão mais recente, o último erro e como mandar ações */
function useDraftSocket(code: string) {
  const [view, setView] = useState<DraftView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState<number | null>(null)
  const sock = useRef<WebSocket | null>(null)
  useEffect(() => {
    let stop = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let wait = 1000
    const open = () => {
      const ws = new WebSocket(wsUrl(`/ws/drafts/${code}/`))
      sock.current = ws
      ws.onopen = () => {
        wait = 1000
        ws.send(JSON.stringify({ type: 'auth', token: getAuthToken() }))
      }
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data) as Msg
        if (msg.type === 'state') {
          const { type: _type, ...rest } = msg
          setView(rest as unknown as DraftView)
          setClosed(null)
        } else if (msg.type === 'error') setError(String(msg.code))
        else if (msg.type === 'bye') {
          stop = true
          setClosed(Number(msg.code))
        }
      }
      ws.onclose = () => {
        if (sock.current === ws) sock.current = null
        if (stop) return
        // Caiu (internet, servidor reiniciando): tenta de novo, cada vez esperando mais
        retry = setTimeout(open, wait)
        wait = Math.min(wait * 2, 15000)
      }
    }
    open()
    const back = () => {
      if (!sock.current && !stop) {
        clearTimeout(retry)
        open()
      }
    }
    window.addEventListener('online', back)
    return () => {
      stop = true
      clearTimeout(retry)
      window.removeEventListener('online', back)
      sock.current?.close()
    }
  }, [code])
  const send = useCallback((msg: Msg) => {
    setError(null)
    if (sock.current?.readyState === WebSocket.OPEN) sock.current.send(JSON.stringify(msg))
  }, [])
  return { view, error, closed, send, setError }
}

export default function DraftPage() {
  const t = useT()
  const { code = '' } = useParams()
  const upper = code.toUpperCase()
  const { view, error, closed, send } = useDraftSocket(upper)
  useTitle(view ? `${view.cube.name} · ${t('Cube draft')}` : t('Cube draft'))

  if (closed !== null && (!view || closed === 4429))
    return (
      <section className="mx-auto max-w-md space-y-3 text-center">
        <p className="text-red-300">{closed === 4404 ? t('Draft not found. It may have been deleted.') : t('Could not open the draft.')}</p>
        <Link to="/cubes" className="text-gold underline">
          {t('Cube draft')}
        </Link>
      </section>
    )
  if (!view) return <div className="mx-auto h-64 max-w-5xl animate-pulse rounded-xl border border-line bg-surface" />
  const host = view.host === view.you

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <Link to="/cubes" className="text-sm text-parchment/50 hover:text-gold">
          ← {t('Cube draft')}
        </Link>
        <h1 className="font-epic font-semibold text-3xl sm:text-4xl">{view.cube.name}</h1>
        <p className="text-sm text-parchment/60">
          {view.cube.kind === 'commander' ? 'Commander' : t('Classic')} ·{' '}
          {t('{packs} packs of {size} cards', { packs: view.options.packs, size: view.options.size })}
          {view.options.commanders > 0 && ` · ${t('{n} commanders per pack', { n: view.options.commanders })}`}
        </p>
      </div>
      <Players view={view} host={host} send={send} />
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {draftMessage(t, error)}
        </p>
      )}
      {view.status === 'lobby' && <Lobby view={view} host={host} send={send} />}
      {view.status === 'drafting' && <Picking key={view.round} view={view} send={send} />}
      {view.status === 'building' && view.seated && <Building view={view} send={send} />}
      {view.status !== 'lobby' && !view.seated && (
        <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/60">
          {t('The draft has already started: you are watching.')}
        </p>
      )}
    </section>
  )
}

function Players({ view, host, send }: { view: DraftView; host: boolean; send: (m: Msg) => void }) {
  const t = useT()
  return (
    <ul className="flex flex-wrap gap-2">
      {view.players.map((p) => (
        <li
          key={p.uid}
          className={`flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${p.uid === view.you ? 'border-gold/60 bg-gold/5' : 'border-line'}`}
        >
          <span className={`h-2 w-2 rounded-full ${p.online ? 'bg-emerald-400' : 'bg-parchment/30'}`} aria-label={p.online ? t('Online') : t('Offline')} />
          {p.uid === view.host && <Crown className="h-3.5 w-3.5 text-gold" aria-label={t('Opened the draft')} />}
          <span className="max-w-32 truncate">{p.name}</span>
          {view.status === 'drafting' && (
            <span className="text-xs text-parchment/50" title={t('Picks · packs waiting')}>
              {p.picks} · {p.waiting > 0 ? t('{n} waiting', { n: p.waiting }) : t('no pack')}
            </span>
          )}
          {view.status === 'building' && p.deck && <Check className="h-3.5 w-3.5 text-emerald-400" aria-label={t('Deck ready')} />}
          {/* Quem abriu escolhe por quem sumiu, para a roda não parar */}
          {host && view.status === 'drafting' && p.uid !== view.you && p.waiting > 0 && (
            <button
              onClick={() => send({ type: 'auto_pick', user: p.uid })}
              className="text-parchment/50 hover:text-gold"
              title={t('Pick for {name} (the card of the colors they picked most)', { name: p.name })}
              aria-label={t('Pick for {name} (the card of the colors they picked most)', { name: p.name })}
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          {host && view.status === 'lobby' && p.uid !== view.you && (
            <button onClick={() => send({ type: 'kick', user: p.uid })} className="text-parchment/40 hover:text-red-300" aria-label={t('Remove {name}', { name: p.name })}>
              <UserMinus className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function Lobby({ view, host, send }: { view: DraftView; host: boolean; send: (m: Msg) => void }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const link = `${window.location.origin}/cube-draft/${view.code}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* o link está na tela para copiar à mão */
    }
  }
  const total = view.options.packs * view.options.size
  return (
    <div className="space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-parchment/60">{t('Invite:')}</span>
        <code className="min-w-0 flex-1 truncate text-gold">{link}</code>
        <button onClick={copy} className={small}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? t('Copied') : t('Copy link')}
        </button>
      </div>
      <p className="text-sm text-parchment/60">
        {t('Each player gets {n} cards. Everyone picks at their own pace: when you pick, the pack goes on to the next player.', { n: total })}
      </p>
      {!view.seated ? (
        <button onClick={() => send({ type: 'join' })} className={primary}>
          <Plus className="h-4 w-4" aria-hidden />
          {t('Join the draft')}
        </button>
      ) : host ? (
        <button onClick={() => send({ type: 'start' })} className={primary}>
          <Play className="h-4 w-4" aria-hidden />
          {t('Start the draft ({n} players)', { n: view.players.length })}
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-parchment/70">{t('Waiting for whoever opened the draft to start.')}</p>
          <button onClick={() => send({ type: 'leave' })} className={small}>
            <LogOut className="h-4 w-4" aria-hidden />
            {t('Leave')}
          </button>
        </div>
      )}
    </div>
  )
}

function Picking({ view, send }: { view: DraftView; send: (m: Msg) => void }) {
  const t = useT()
  const pack = view.pack
  // A escolha vale só para o pacote em que foi feita (chegou outro: começa sem escolha)
  const packKey = pack?.map((c) => c.idx).join(',') ?? ''
  const [choice, setChoice] = useState<{ pack: string; idx: number } | null>(null)
  const chosen = choice?.pack === packKey ? choice.idx : null
  const setChosen = (idx: number | null) => setChoice(idx === null ? null : { pack: packKey, idx })
  const me = view.players.findIndex((p) => p.uid === view.you)
  const from = view.players.length > 1 ? view.players[(me - view.direction + view.players.length) % view.players.length] : null
  const pick = (idx: number) => {
    send({ type: 'pick', card: idx })
    setChosen(null)
  }
  const Arrow = view.direction === 1 ? ArrowRight : ArrowLeft
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_16rem]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl">
            {t('Pack {n} of {total}', { n: view.round + 1, total: view.options.packs })}
          </h2>
          <span className="inline-flex items-center gap-1 text-xs text-parchment/60">
            <Arrow className="h-3.5 w-3.5" aria-hidden />
            {view.direction === 1 ? t('passing left') : t('passing right')}
          </span>
          {view.queue > 1 && <span className="text-xs text-gold">{t('{n} packs waiting for you', { n: view.queue })}</span>}
        </div>
        {!view.seated ? null : pack ? (
          <>
            <p className="text-sm text-parchment/60">{t('Click a card to choose it and confirm, or double-click to pick at once.')}</p>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
              {pack.map((c) => (
                <li key={c.idx}>
                  <button
                    type="button"
                    onClick={() => setChosen(c.idx)}
                    onDoubleClick={() => pick(c.idx)}
                    className={`block w-full overflow-hidden rounded-[4.5%] ring-2 transition hover:-translate-y-0.5 ${
                      chosen === c.idx ? 'ring-gold' : 'ring-transparent hover:ring-gold/50'
                    }`}
                  >
                    <CardPic card={c} />
                  </button>
                </li>
              ))}
            </ul>
            <button onClick={() => chosen !== null && pick(chosen)} disabled={chosen === null} className={primary}>
              <Check className="h-4 w-4" aria-hidden />
              {chosen === null ? t('Choose a card') : t('Pick {name}', { name: pack.find((c) => c.idx === chosen)?.name ?? '' })}
            </button>
          </>
        ) : (
          <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/60">
            {from ? t('Waiting for {name} to pass you the next pack…', { name: from.name }) : t('Waiting for the next pack…')}
          </p>
        )}
      </div>
      <Picks picks={view.picks} />
    </div>
  )
}

/** As suas escolhas, por cor (lista com o nome; a imagem aparece ao passar o mouse) */
function Picks({ picks }: { picks: DraftCard[] }) {
  const t = useT()
  const [hover, setHover] = useState<DraftCard | null>(null)
  return (
    <aside className="space-y-2">
      <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Your picks ({n})', { n: picks.length })}</h2>
      {hover && (
        <div className="hidden w-40 lg:block">
          <CardPic card={hover} />
        </div>
      )}
      <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto rounded-lg border border-line bg-surface p-2 text-sm">
        {COLOR_ORDER.flatMap((g) => picks.filter((c) => colorGroup(c) === g)).map((c) => (
          <li key={c.idx} onMouseEnter={() => setHover(c)} onMouseLeave={() => setHover(null)} className="flex gap-2 truncate">
            <span className={`w-2 shrink-0 rounded-sm ${COLOR_BG[colorGroup(c)]}`} aria-hidden />
            <span className="truncate">{c.name}</span>
          </li>
        ))}
        {picks.length === 0 && <li className="text-parchment/40">—</li>}
      </ul>
    </aside>
  )
}

const COLOR_BG: Record<string, string> = {
  W: 'bg-amber-100',
  U: 'bg-sky-500',
  B: 'bg-zinc-600',
  R: 'bg-red-500',
  G: 'bg-emerald-600',
  M: 'bg-gold',
  C: 'bg-parchment/30',
}
const BASIC_NAMES: Record<string, string> = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest', C: 'Wastes' }

function Building({ view, send }: { view: DraftView; send: (m: Msg) => void }) {
  const t = useT()
  const commander = view.cube.kind === 'commander'
  const saved = view.deck
  const [name, setName] = useState(saved?.name ?? view.cube.name)
  // Sem deck salvo: todas as escolhas começam no deck (tira-se o que não entra)
  const [main, setMain] = useState<Set<number>>(() => new Set(saved?.main ?? view.picks.map((c) => c.idx)))
  const [cmds, setCmds] = useState<number[]>(saved?.commanders ?? [])
  const [basics, setBasics] = useState<Record<string, number>>(saved?.basics ?? {})
  const [dirty, setDirty] = useState(!saved)
  const changed = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v)
    setDirty(true)
  }
  const inMain = useMemo(() => view.picks.filter((c) => main.has(c.idx)), [view.picks, main])
  const side = view.picks.filter((c) => !main.has(c.idx))
  const lands = Object.values(basics).reduce((a, b) => a + b, 0)
  const total = inMain.length + lands
  const goal = commander ? 100 : 40
  const toggle = changed((idx: number) => {
    setMain((m) => {
      const next = new Set(m)
      if (next.has(idx)) {
        next.delete(idx)
        setCmds((c) => c.filter((x) => x !== idx))
      } else next.add(idx)
      return next
    })
  })
  const toggleCmd = changed((idx: number) =>
    setCmds((c) => (c.includes(idx) ? c.filter((x) => x !== idx) : c.length >= 2 ? [c[1], idx] : [...c, idx])),
  )
  const step = changed(([color, d]: [string, number]) =>
    setBasics((b) => ({ ...b, [color]: Math.max(0, Math.min(40, (b[color] ?? 0) + d)) })),
  )
  const save = () => {
    send({ type: 'deck', deck: { name: name.trim(), main: [...main], commanders: cmds, basics } })
    setDirty(false)
  }
  const tables = Math.max(1, Math.min(9, Math.ceil(view.players.length / (commander ? 4 : 2))))
  const sortCards = (cards: DraftCard[]) =>
    COLOR_ORDER.flatMap((g) => cards.filter((c) => colorGroup(c) === g).sort((a, b) => a.cmc - b.cmc))

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-xl border border-gold/30 bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1 space-y-1 text-sm">
            <span className="text-parchment/60">{t('Deck name')}</span>
            <input
              value={name}
              onChange={(e) => changed(setName)(e.target.value)}
              maxLength={60}
              className="w-full rounded-md border border-line bg-ink px-3 py-2 focus:border-gold focus:outline-none"
            />
          </label>
          <p className={`text-sm ${total === goal ? 'text-emerald-300' : 'text-parchment/70'}`}>
            {t('{n} cards in the deck ({spells} picks + {lands} basic lands)', { n: total, spells: inMain.length, lands })} ·{' '}
            {commander ? t('Commander: 100 cards') : t('Usual: 40 cards')}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {Object.entries(BASIC_NAMES).map(([color, land]) => (
            <div key={color} className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-sm">
              <span className={`h-3 w-3 rounded-full ${COLOR_BG[color]}`} aria-hidden />
              <span className="w-20">{land}</span>
              <button onClick={() => step([color, -1])} className="text-parchment/60 hover:text-gold" aria-label={t('Remove one {land}', { land })}>
                <Minus className="h-4 w-4" aria-hidden />
              </button>
              <span className="w-6 text-center tabular-nums">{basics[color] ?? 0}</span>
              <button onClick={() => step([color, 1])} className="text-parchment/60 hover:text-gold" aria-label={t('Add one {land}', { land })}>
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
        {commander && (
          <p className="text-sm text-parchment/70">
            {cmds.length
              ? t('Commander: {names}', { names: cmds.map((i) => view.picks.find((c) => c.idx === i)?.name).join(' + ') })
              : t('Choose your commander: click the crown on a legendary creature in the deck.')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={save} disabled={!dirty || total === 0 || (commander && cmds.length === 0)} className={primary}>
            <Check className="h-4 w-4" aria-hidden />
            {dirty ? t('Save the deck') : t('Deck saved')}
          </button>
          {saved && !dirty && (
            <>
              <span className="text-sm text-parchment/60">{t('Play at the table:')}</span>
              {Array.from({ length: tables }, (_, i) => (
                <Link key={i} to={`/table/${view.code}${i + 1}`} className={small}>
                  <Swords className="h-4 w-4" aria-hidden />
                  {t('Table {n}', { n: i + 1 })}
                </Link>
              ))}
            </>
          )}
        </div>
        {saved && !dirty && (
          <p className="text-xs text-parchment/50">
            {t('Your deck is loaded when you sit at the table. Agree with your friends who goes to which table.')}
          </p>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
          {t('Deck ({n}) — click a card to move it to the sideboard', { n: inMain.length })}
        </h2>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
          {sortCards(inMain).map((c) => (
            <li key={c.idx} className="relative">
              <button type="button" onClick={() => toggle(c.idx)} className="block w-full transition hover:opacity-70" title={c.name}>
                <CardPic card={c} />
              </button>
              {commander && c.cmd && (
                <button
                  onClick={() => toggleCmd(c.idx)}
                  className={`absolute top-1 right-1 rounded-full p-1 shadow ${cmds.includes(c.idx) ? 'bg-gold text-ink' : 'bg-ink/80 text-parchment/70 hover:text-gold'}`}
                  aria-pressed={cmds.includes(c.idx)}
                  aria-label={t('Commander')}
                  title={t('Commander')}
                >
                  <Crown className="h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
          {t('Sideboard ({n}) — click to put it back in the deck', { n: side.length })}
        </h2>
        {side.length ? (
          <div className="opacity-80">
            <CardGrid cards={sortCards(side)} onPick={(i) => toggle(sortCards(side)[i].idx)} />
          </div>
        ) : (
          <p className="text-sm text-parchment/40">—</p>
        )}
      </section>
    </div>
  )
}
