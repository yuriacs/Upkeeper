/*
 * Abrir boosters por diversão: escolha uma edição e quantos pacotes, rasgue cada um e vire as cartas
 * uma a uma. Tudo no navegador (cartas do Scryfall); nada é salvo e nada mexe na coleção.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, FastForward, Package, RotateCcw, Search, Sparkles, Volume2, VolumeX } from 'lucide-react'
import { LogoMark } from '../components/Logo'
import { useTitle } from '../hooks/useTitle'
import { useAuth } from '../lib/auth'
import { useI18n, useT } from '../lib/i18n'
import { money } from '../lib/money'
import {
  buildPack,
  defaultKind,
  fetchPool,
  fetchSets,
  hype,
  isHit,
  preload,
  reducedMotion,
  type PackCard,
  type PackKind,
  type PackSet,
} from '../lib/packs'
import { playPack, setSoundOn, soundOn } from '../lib/packSounds'
import { sleeveLook, type SleeveOwner } from '../lib/sleeves'
import './packOpening.css'

export type Session = {
  set: PackSet
  kind: PackKind
  packs: PackCard[][]
  /** Nome escrito em cada pacote (ex.: o da promo do pré-release); sem nome, o tipo de booster */
  labels?: (string | null)[]
}

const COUNTS = [1, 3, 6, 12, 24, 36]
const MAX_PACKS = 36

/** Cor (r g b) do brilho da carta, pela raridade e pelo que ela tem de especial */
function ray(c: PackCard): string {
  if (c.rarity === 'mythic') return '255 120 40'
  if (c.rarity === 'rare') return '236 185 63'
  if (c.special) return '190 130 255'
  if (c.foil) return '150 200 255'
  if (c.back) return '120 230 200'
  if (c.rarity === 'uncommon') return '175 205 225'
  return '200 200 200'
}

/** Matiz do pacote a partir do código da edição (cada edição com a sua cor) */
function hueOf(code: string) {
  let h = 0
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * O verso das cartas é o sleeve de quem está abrindo, com a mesma regra da mesa
 * (accounts/supporter.py, cosmetics): cor do apoiador ativo; imagem própria e foil só com as
 * vantagens de Fundador. Sem conta ou sem apoio: o verso padrão do site.
 */
function useSleeve(): SleeveOwner | null {
  const info = useAuth().user?.supporter
  if (!info?.active) return null
  const perks = info.founder_perks
  return { sleeve: info.sleeve, sleeve_image: perks ? info.sleeve_image : null, foil: perks && info.foil }
}

function CardBack({ standalone = false }: { standalone?: boolean }) {
  const look = sleeveLook(useSleeve())
  return (
    <div className={`pk-back ${standalone ? 'pk-back-standalone' : ''} ${look.className}`} style={look.style}>
      {look.logo && <LogoMark className="h-1/4 w-1/4 opacity-70" />}
    </div>
  )
}

export default function PackOpeningPage() {
  const t = useT()
  useTitle(t('Open boosters'))
  const [session, setSession] = useState<Session | null>(null)
  const [summary, setSummary] = useState<PackCard[] | null>(null)
  // Cada etapa (escolha, abertura, resumo) começa do topo
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [session, summary])
  const soundButton = <SoundToggle />

  if (session && summary)
    return (
      <Summary
        session={session}
        cards={summary}
        sound={soundButton}
        onAgain={(packs) => {
          setSummary(null)
          setSession({ ...session, packs })
        }}
        onBack={() => {
          setSummary(null)
          setSession(null)
        }}
      />
    )
  if (session)
    return (
      <Opener
        key={session.packs[0]?.[0]?.uid}
        session={session}
        sound={soundButton}
        onDone={setSummary}
        onExit={() => setSession(null)}
      />
    )
  return <Setup sound={soundButton} onStart={setSession} />
}

/** Liga e desliga os sons da abertura (a escolha fica no navegador) */
export function SoundToggle() {
  const t = useT()
  const [sound, setSound] = useState(soundOn)
  const toggle = () => {
    setSoundOn(!sound)
    setSound(!sound)
    if (!sound) playPack('coin')
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={sound}
      title={sound ? t('Sound on') : t('Sound off')}
      aria-label={sound ? t('Sound on') : t('Sound off')}
      className="grid h-9 w-9 place-items-center rounded-full border border-line text-parchment/75 transition hover:border-gold/60 hover:text-gold"
    >
      {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
    </button>
  )
}

// ---- escolha da edição -------------------------------------------------------------------------

function Setup({ sound, onStart }: { sound: ReactNode; onStart: (s: Session) => void }) {
  const { t, locale } = useI18n()
  const sets = useQuery({ queryKey: ['pack-sets'], queryFn: fetchSets, staleTime: Infinity })
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<PackSet | null>(null)
  const [kind, setKind] = useState<PackKind | null>(null)
  const [count, setCount] = useState(6)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const set = chosen ?? sets.data?.find((s) => s.type === 'expansion') ?? null
  const packKind = kind ?? (set ? defaultKind(set) : 'play')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = sets.data ?? []
    return q ? all.filter((s) => s.name.toLowerCase().includes(q) || s.code === q) : all
  }, [sets.data, query])

  const start = async () => {
    if (!set) return
    setLoading(true)
    setError('')
    try {
      const pool = await fetchPool(set.code)
      const packs = Array.from({ length: count }, () => buildPack(pool, packKind))
      onStart({ set, kind: packKind, packs })
    } catch {
      setError(t('Could not load the cards of this set from Scryfall. Try again in a moment.'))
      setLoading(false)
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 font-epic font-semibold text-3xl text-parchment sm:text-4xl">
            <Sparkles className="h-7 w-7 text-gold" aria-hidden />
            {t('Open boosters')}
          </h1>
          <p className="text-parchment/70">
            {t(
              'Pick a set and how many packs, tear them open and flip the cards one by one. Just for fun: nothing is saved and nothing goes into your collection.',
            )}
          </p>
        </div>
        {sound}
      </div>

      <div className="space-y-3">
        <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Set')}</h2>
        <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 focus-within:border-gold/60">
          <Search className="h-4 w-4 text-parchment/50" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search a set by name or code')}
            aria-label={t('Search a set by name or code')}
            className="w-full bg-transparent text-sm outline-none placeholder:text-parchment/40"
          />
        </label>
        {sets.isError ? (
          <p className="text-sm text-red-300">{t('Could not load the sets from Scryfall. Try again in a moment.')}</p>
        ) : !sets.data ? (
          <p className="text-sm text-parchment/50">{t('Loading…')}</p>
        ) : (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-surface" role="listbox" aria-label={t('Set')}>
            {list.length === 0 && <li className="px-4 py-3 text-sm text-parchment/50">{t('No set found.')}</li>}
            {list.slice(0, 300).map((s) => (
              <li key={s.code} role="option" aria-selected={set?.code === s.code}>
                <button
                  type="button"
                  onClick={() => {
                    setChosen(s)
                    setKind(null)
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition ${
                    set?.code === s.code ? 'bg-gold/10 text-gold' : 'text-parchment/85 hover:bg-parchment/5'
                  }`}
                >
                  <img src={s.icon} alt="" className="h-5 w-5 shrink-0 invert opacity-80" loading="lazy" />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="shrink-0 text-xs text-parchment/45 uppercase tabular-nums">
                    {s.code} · {s.released.slice(0, 4)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Booster type')}</h2>
          <div className="grid grid-cols-2 gap-2">
            {(['play', 'draft'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={packKind === k}
                className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                  packKind === k ? 'border-gold bg-gold/10 text-gold' : 'border-line text-parchment/75 hover:border-parchment/40'
                }`}
              >
                <span className="block font-semibold">{k === 'play' ? t('Play booster') : t('Draft booster')}</span>
                <span className="block text-xs opacity-70">
                  {k === 'play' ? t('14 cards, a foil in every pack') : t('15 cards, a foil in about 1 of 3 packs')}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('How many packs')}</h2>
          <div className="flex flex-wrap gap-2">
            {COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                aria-pressed={count === n}
                className={`min-w-11 rounded-lg border px-3 py-2 text-sm font-semibold tabular-nums transition ${
                  count === n ? 'border-gold bg-gold/10 text-gold' : 'border-line text-parchment/75 hover:border-parchment/40'
                }`}
              >
                {n}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={MAX_PACKS}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(MAX_PACKS, Math.round(Number(e.target.value) || 1))))}
              aria-label={t('How many packs')}
              className="w-20 rounded-lg border border-line bg-surface px-3 py-2 text-sm tabular-nums outline-none focus:border-gold/60"
            />
          </div>
          <p className="text-xs text-parchment/50">{t('36 packs are a whole booster box.')}</p>
        </div>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={!set || loading}
          onClick={start}
          className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 font-semibold text-ink shadow-lg shadow-gold/20 transition hover:brightness-110 disabled:opacity-50"
        >
          <Package className="h-5 w-5" aria-hidden />
          {loading ? t('Opening the box…') : count === 1 ? t('Open 1 pack') : t('Open {n} packs', { n: count })}
        </button>
        {set && (
          <span className="flex items-center gap-2 text-sm text-parchment/60">
            <img src={set.icon} alt="" className="h-5 w-5 invert opacity-70" />
            {set.name} · {new Date(`${set.released}T12:00:00`).toLocaleDateString(locale, { year: 'numeric', month: 'short' })}
          </span>
        )}
      </div>
      <p className="text-xs text-parchment/45">
        {t('Packs are an approximation of the real ones: the proportions of each rarity, foils and special arts follow the usual odds, not the exact print sheets. Prices are from Scryfall, in US dollars.')}
      </p>
    </section>
  )
}

// ---- abrindo os pacotes ------------------------------------------------------------------------

type Stage = 'sealed' | 'tearing' | 'cards'
type Step = 'charging' | 'shown'

export function Opener({
  session,
  sound,
  onDone,
  onExit,
  exitLabel,
  stopLabel,
  doneLabel,
}: {
  session: Session
  sound: ReactNode
  onDone: (cards: PackCard[]) => void
  onExit: () => void
  /** Textos do link de sair, do botão de parar antes do fim e do botão do último pacote */
  exitLabel?: string
  stopLabel?: string
  doneLabel?: string
}) {
  const { t, locale } = useI18n()
  const { set, packs } = session
  const [packIndex, setPackIndex] = useState(0)
  const [stage, setStage] = useState<Stage>('sealed')
  const [current, setCurrent] = useState(-1)
  const [step, setStep] = useState<Step>('shown')
  const [focus, setFocus] = useState<number | null>(null)
  const [fx, setFx] = useState(0)
  const [flash, setFlash] = useState(0)
  const [quake, setQuake] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const alive = useRef(true)
  const pack = packs[packIndex]
  const last = pack.length - 1
  const packDone = stage === 'cards' && current === last && step === 'shown'
  const hue = hueOf(set.code)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      window.clearTimeout(timer.current)
    }
  }, [])

  // Imagens do pacote baixando enquanto ele ainda está fechado; o pacote novo aparece no topo
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
    void preload(pack.map((c) => c.image), 20000)
  }, [pack])

  const opened = useMemo(() => {
    const before = packs.slice(0, packIndex).flat()
    const now = stage === 'cards' ? pack.slice(0, step === 'shown' ? current + 1 : current) : []
    return [...before, ...now]
  }, [packs, packIndex, pack, stage, current, step])
  const total = opened.reduce((s, c) => s + (c.usd ?? 0), 0)
  const packValue = pack.slice(0, stage === 'cards' ? current + (step === 'shown' ? 1 : 0) : 0).reduce((s, c) => s + (c.usd ?? 0), 0)
  const best = opened.reduce<PackCard | null>((b, c) => (!b || (c.usd ?? 0) > (b.usd ?? 0) ? c : b), null)

  const reveal = useCallback(
    (i: number) => {
      window.clearTimeout(timer.current)
      setStep('shown')
      const c = pack[i]
      setFx((n) => n + 1)
      const motion = !reducedMotion()
      if (c.rarity === 'mythic') {
        playPack('mythic')
        if (motion) {
          setFlash((n) => n + 1)
          setQuake(true)
          window.setTimeout(() => alive.current && setQuake(false), 600)
        }
      } else if (c.rarity === 'rare') playPack('rare')
      else if (c.special) playPack('special')
      else if (!c.foil) playPack('flip', i)
      if (c.foil) window.setTimeout(() => playPack('foil'), c.rarity === 'rare' || c.rarity === 'mythic' ? 350 : 0)
      if ((c.usd ?? 0) >= 1) window.setTimeout(() => playPack('coin'), 450)
    },
    [pack],
  )

  const show = useCallback(
    (i: number) => {
      setFocus(null)
      setCurrent(i)
      const c = pack[i]
      if (isHit(c) && !reducedMotion()) {
        setStep('charging')
        playPack('charge')
        const ms = c.rarity === 'mythic' ? 1350 : c.rarity === 'rare' ? 900 : 650
        timer.current = window.setTimeout(() => alive.current && reveal(i), ms)
      } else reveal(i)
    },
    [pack, reveal],
  )

  const tear = useCallback(async () => {
    setStage('tearing')
    playPack('tear')
    const motion = !reducedMotion()
    await Promise.all([preload(pack.map((c) => c.image)), sleep(motion ? 1150 : 150)])
    if (!alive.current) return
    setStage('cards')
    show(0)
  }, [pack, show])

  const nextPack = useCallback(() => {
    window.clearTimeout(timer.current)
    if (packIndex >= packs.length - 1) {
      playPack('done')
      onDone(packs.flat())
      return
    }
    setPackIndex(packIndex + 1)
    setStage('sealed')
    setCurrent(-1)
    setStep('shown')
    setFocus(null)
  }, [packIndex, packs, onDone])

  const revealAll = useCallback(() => {
    if (stage !== 'cards' || packDone) return
    window.clearTimeout(timer.current)
    setFocus(null)
    setCurrent(last)
    setStep('shown')
    if (isHit(pack[last])) setFx((n) => n + 1)
    playPack('done')
  }, [stage, packDone, last, pack])

  const advance = useCallback(() => {
    if (stage === 'sealed') void tear()
    else if (stage === 'cards') {
      if (step === 'charging') reveal(current)
      else if (current < last) show(current + 1)
      else nextPack()
    }
  }, [stage, step, current, last, tear, reveal, show, nextPack])

  // Espaço / Enter / → avança; A abre o resto do pacote
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        if (el?.tagName === 'BUTTON' && e.key !== 'ArrowRight') return
        e.preventDefault()
        advance()
      } else if (e.key === 'a' || e.key === 'A') revealAll()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [advance, revealAll])

  const finishNow = () => {
    window.clearTimeout(timer.current)
    playPack('done')
    onDone(opened)
  }

  const spotIndex = focus ?? current
  const spot = stage === 'cards' && spotIndex >= 0 ? pack[spotIndex] : null
  const tray = stage === 'cards' ? pack.slice(0, current) : []

  return (
    <section className={`mx-auto max-w-5xl space-y-6 overflow-x-clip ${quake ? 'pk-quake' : ''}`}>
      {flash > 0 && <div key={flash} className="pk-flash" aria-hidden />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1 text-sm text-parchment/60 hover:text-gold">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          {exitLabel ?? t('Choose another set')}
        </button>
        <div className="flex items-center gap-3">
          <img src={set.icon} alt="" className="h-6 w-6 invert opacity-80" />
          <span className="font-display text-xl">{set.name}</span>
        </div>
        <div className="flex items-center gap-2">
          {stage === 'cards' && !packDone && (
            <button
              type="button"
              onClick={revealAll}
              title={t('Reveal the rest of the pack (A)')}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-parchment/75 transition hover:border-gold/60 hover:text-gold"
            >
              <FastForward className="h-3.5 w-3.5" aria-hidden />
              {t('Reveal all')}
            </button>
          )}
          {sound}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label={t('Pack')} value={t('{i} of {n}', { i: packIndex + 1, n: packs.length })} />
        <Stat label={t('Value opened')} value={<Ticker value={total} locale={locale} />} accent />
        <Stat
          label={t('Best pull')}
          value={best && (best.usd ?? 0) > 0 ? `${best.name} · ${money(best.usd, 'USD', locale)}` : '—'}
        />
      </div>

      <div className="pk-stage relative flex min-h-[min(110vw,520px)] flex-col items-center justify-center">
        {stage !== 'cards' ? (
          <SealedPack
            set={set}
            label={session.labels?.[packIndex] ?? (session.kind === 'play' ? t('Play booster') : t('Draft booster'))}
            hue={hue}
            tearing={stage === 'tearing'}
            onOpen={advance}
          />
        ) : spot ? (
          <Spotlight
            key={`${spot.uid}-${focus === null ? step : 'focus'}`}
            card={spot}
            charging={focus === null && step === 'charging'}
            effects={focus === null}
            fx={fx}
            onClick={packDone ? () => undefined : advance}
          />
        ) : null}
      </div>

      {stage === 'cards' && (
        <div className="space-y-3 text-center">
          {packDone ? (
            <div className="pk-pop space-y-3">
              <p className="text-sm text-parchment/70">
                {t('Pack value')}: <span className="font-semibold text-emerald-300">{money(packValue, 'USD', locale)}</span>
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={nextPack}
                  className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-2.5 font-semibold text-ink shadow-lg shadow-gold/20 transition hover:brightness-110"
                >
                  <Package className="h-4 w-4" aria-hidden />
                  {packIndex < packs.length - 1 ? t('Next pack ({n} left)', { n: packs.length - packIndex - 1 }) : (doneLabel ?? t('See the summary'))}
                </button>
                {packIndex < packs.length - 1 && (
                  <button
                    type="button"
                    onClick={finishNow}
                    className="rounded-full border border-line px-4 py-2.5 text-sm text-parchment/70 transition hover:border-gold/60 hover:text-gold"
                  >
                    {stopLabel ?? t('Stop here')}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="pk-pack-hint text-xs text-parchment/50">{t('Click the card or press Space for the next one')}</p>
          )}
        </div>
      )}

      {(tray.length > 0 || packDone) && (
        <div className="flex flex-wrap justify-center gap-2">
          {(packDone ? pack : tray).map((c, i) => (
            <button
              key={c.uid}
              type="button"
              onClick={() => packDone && setFocus(i)}
              title={c.name}
              className={`pk-mini relative w-[clamp(52px,9vw,78px)] overflow-hidden rounded-[5px] transition ${
                isHit(c) ? 'pk-mini-hit' : ''
              } ${packDone ? 'hover:-translate-y-1' : 'cursor-default'} ${spotIndex === i && packDone ? 'ring-2 ring-gold' : ''}`}
              style={{ '--ray': ray(c) } as CSSProperties}
            >
              <img src={c.image} alt={c.name} className="block aspect-[488/680] w-full object-cover" loading="lazy" />
              {c.foil && <span className="pk-holo" aria-hidden />}
            </button>
          ))}
        </div>
      )}

      {packs.length > 1 && (
        <div className="flex flex-wrap items-end justify-center gap-1 pt-2" aria-label={t('Packs left')}>
          {packs.map((_, i) => (
            <span
              key={i}
              className={`pk-stack-pack h-8 w-5 rounded-sm transition ${i < packIndex ? 'opacity-15' : i === packIndex ? 'h-10 ring-1 ring-gold' : 'opacity-70'}`}
              style={{ '--hue': hue } as CSSProperties}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function Stat({ label, value, accent = false }: { label: string; value: ReactNode; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface/70 px-3 py-2 sm:px-4 sm:py-2.5">
      <div className="text-[0.65rem] font-semibold tracking-wide text-parchment/50 uppercase">{label}</div>
      <div className={`truncate text-sm font-semibold tabular-nums ${accent ? 'text-emerald-300' : 'text-parchment'}`}>{value}</div>
    </div>
  )
}

/** Valor que sobe contando até o número novo */
function Ticker({ value, locale }: { value: number; locale: string }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 700)
      const v = a + (value - a) * (1 - (1 - k) ** 3)
      setShown(v)
      from.current = v
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{money(shown, 'USD', locale)}</>
}

function SealedPack({
  set,
  label,
  hue,
  tearing,
  onOpen,
}: {
  set: PackSet
  label: string
  hue: number
  tearing: boolean
  onOpen: () => void
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  // Rasgo em zigue-zague a 13% da altura: a tira de cima e o corpo usam o mesmo recorte
  const zig = useMemo(() => {
    const pts: string[] = []
    for (let i = 0; i <= 20; i++) pts.push(`${i * 5}% ${i % 2 ? 11.5 : 14.5}%`)
    return pts
  }, [])
  const top = `polygon(0 0, 100% 0, ${[...zig].reverse().join(', ')})`
  const body = `polygon(${zig.join(', ')}, 100% 100%, 0 100%)`
  const tilt = (e: ReactPointerEvent) => {
    const el = ref.current
    if (!el || tearing) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 22}deg`)
    el.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - 0.5) * 18}deg`)
  }
  const face = (
    <>
      <div className="absolute inset-x-0 top-[17%] flex flex-col items-center gap-1 px-3 text-center">
        <span className="font-epic text-[0.95rem] leading-tight font-bold text-white drop-shadow-[0_2px_4px_rgb(0_0_0/0.7)]">
          {set.name}
        </span>
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <img src={set.icon} alt="" className="pk-pack-icon" />
      </div>
      <div className="absolute inset-x-0 bottom-[9%] text-center font-display text-sm font-bold tracking-[0.3em] text-white/85 uppercase">
        {label}
      </div>
      <span className="pk-pack-sheen" aria-hidden />
    </>
  )
  return (
    <div className={`pk-pack-wrap flex flex-col items-center gap-5 ${tearing ? 'pk-tearing' : ''}`}>
      <button
        type="button"
        onClick={onOpen}
        disabled={tearing}
        onPointerMove={tilt}
        onPointerLeave={() => {
          ref.current?.style.setProperty('--rx', '0deg')
          ref.current?.style.setProperty('--ry', '0deg')
        }}
        aria-label={t('Tear the pack open')}
        className="block"
      >
        <div ref={ref} className="pk-pack" style={{ '--hue': hue } as CSSProperties}>
          <div className="pk-pack-half pk-pack-body" style={{ clipPath: body }}>
            {face}
          </div>
          <div className="pk-pack-half pk-pack-top" style={{ clipPath: top }}>
            {face}
          </div>
          <span className="pk-tear-glow" aria-hidden />
          {tearing && <Burst color="255 230 160" count={18} star={false} />}
        </div>
      </button>
      <p className={`pk-pack-hint text-sm text-parchment/60 ${tearing ? 'invisible' : ''}`}>{t('Click the pack (or press Space) to tear it open')}</p>
    </div>
  )
}

const SPECIAL_LABEL: Record<NonNullable<PackCard['special']>, string> = {
  showcase: 'Showcase',
  borderless: 'Borderless',
  extended: 'Extended art',
  fullart: 'Full art',
}

function Spotlight({
  card,
  charging,
  effects,
  fx,
  onClick,
}: {
  card: PackCard
  charging: boolean
  effects: boolean
  fx: number
  onClick: () => void
}) {
  const { t, locale } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [turned, setTurned] = useState(false)
  const [turnKey, setTurnKey] = useState(0)
  const hit = isHit(card)
  const level = hype(card)
  const color = ray(card)
  const big = card.rarity === 'mythic' || card.rarity === 'rare'
  const chargeClass = card.rarity === 'mythic' ? 'pk-mythic' : card.rarity === 'rare' ? '' : card.special ? 'pk-special' : 'pk-foil'

  const tilt = (e: ReactPointerEvent) => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    el.style.setProperty('--ry', `${(x - 0.5) * 24}deg`)
    el.style.setProperty('--rx', `${-(y - 0.5) * 20}deg`)
    el.style.setProperty('--mx', `${x * 100}%`)
    el.style.setProperty('--my', `${y * 100}%`)
    el.style.setProperty('--hx', `${x * 100}%`)
    el.style.setProperty('--hy', `${y * 100}%`)
  }
  const untilt = () => {
    ref.current?.style.setProperty('--rx', '0deg')
    ref.current?.style.setProperty('--ry', '0deg')
  }

  const callout =
    card.rarity === 'mythic'
      ? t('Mythic rare!')
      : card.rarity === 'rare'
        ? t('Rare!')
        : card.special
          ? t(SPECIAL_LABEL[card.special])
          : card.foil
            ? t('Foil!')
            : card.back
              ? t('Double-faced')
              : null

  return (
    <div className="flex flex-col items-center gap-4" style={{ '--ray': color } as CSSProperties}>
      <div className="relative">
        {!charging && effects && hit && level >= 1 && (
          <>
            {big && <span className="pk-rays" aria-hidden />}
            <span className="pk-aura" aria-hidden />
          </>
        )}
        {!charging && hit && effects && (
          <Burst key={fx} color={color} count={card.rarity === 'mythic' ? 56 : big ? 34 : 22} star={card.foil || card.rarity === 'mythic'} />
        )}
        <button
          type="button"
          onClick={onClick}
          onPointerMove={tilt}
          onPointerLeave={untilt}
          aria-label={charging ? t('Reveal the card') : card.name}
          className="relative block"
        >
          <div ref={ref} className={`pk-card ${hit && !charging ? 'pk-hit' : ''}`}>
            {charging ? (
              <div className={`pk-charge absolute inset-0 ${chargeClass}`}>
                <CardBack standalone />
              </div>
            ) : (
              <div className="pk-card-flip">
                <div key={turnKey} className={`pk-face ${turnKey ? 'pk-turn' : ''}`}>
                  <img src={turned && card.back ? card.back : card.image} alt={card.name} draggable={false} />
                  {card.foil && <span className="pk-holo" aria-hidden />}
                </div>
                <CardBack />
              </div>
            )}
          </div>
        </button>
      </div>

      <div className="flex min-h-14 flex-col items-center gap-2">
        {!charging && callout && effects && (
          <span
            className={`pk-callout font-epic font-bold tracking-wider uppercase ${big ? 'text-2xl sm:text-3xl' : 'text-lg'}`}
            style={{ color: `rgb(${color})` }}
          >
            {callout}
          </span>
        )}
        {!charging && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
            <RarityChip card={card} />
            {card.foil && <Chip className="border-sky-300/50 text-sky-200">{t('Foil')}</Chip>}
            {card.special && <Chip className="border-violet-300/50 text-violet-200">{t(SPECIAL_LABEL[card.special])}</Chip>}
            {card.back && (
              <button
                type="button"
                onClick={() => {
                  setTurned((v) => !v)
                  setTurnKey((k) => k + 1)
                  playPack('flip', 4)
                }}
                className="inline-flex items-center gap-1 rounded-full border border-teal-300/50 px-2 py-0.5 text-teal-200 transition hover:bg-teal-300/10"
              >
                <RotateCcw className="h-3 w-3" aria-hidden />
                {t('Turn over')}
              </button>
            )}
            {card.usd !== null && (
              <Chip className={card.usd >= 5 ? 'border-emerald-300/60 text-emerald-200' : 'border-line text-parchment/60'}>
                {money(card.usd, 'USD', locale)}
              </Chip>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`rounded-full border px-2 py-0.5 ${className}`}>{children}</span>
}

function RarityChip({ card }: { card: PackCard }) {
  const t = useT()
  const label = { common: t('Common'), uncommon: t('Uncommon'), rare: t('Rare'), mythic: t('Mythic') }[card.rarity]
  const cls = {
    common: 'border-line text-parchment/60',
    uncommon: 'border-slate-300/50 text-slate-200',
    rare: 'border-gold/60 text-gold',
    mythic: 'border-orange-400/70 text-orange-300',
  }[card.rarity]
  return <Chip className={cls}>{label}</Chip>
}

/** Explosão de partículas a partir do centro */
function Burst({ color, count, star }: { color: string; count: number; star: boolean }) {
  const [sparks] = useState(() =>
    Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5
      const dist = 120 + Math.random() * 220
      return {
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist,
        s: 4 + Math.random() * 9,
        d: 0.7 + Math.random() * 0.8,
        delay: Math.random() * 0.15,
        star: star && i % 2 === 0,
        // Parte das faíscas em branco/dourado, para não ficar de uma cor só
        tint: i % 3 === 0 ? '255 250 230' : color,
      }
    }),
  )
  return (
    <span className="pointer-events-none absolute inset-0 z-10" aria-hidden>
      <span className="pk-ring" style={{ color: `rgb(${color})` }} />
      {sparks.map((p, i) => (
        <span
          key={i}
          className={`pk-spark ${p.star ? 'pk-star' : ''}`}
          style={
            {
              color: `rgb(${p.tint})`,
              '--dx': `${p.dx}px`,
              '--dy': `${p.dy}px`,
              '--s': `${p.s}px`,
              '--d': `${p.d}s`,
              '--delay': `${p.delay}s`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  )
}

// ---- resumo ------------------------------------------------------------------------------------

function Summary({
  session,
  cards,
  sound,
  onAgain,
  onBack,
}: {
  session: Session
  cards: PackCard[]
  sound: ReactNode
  onAgain: (packs: PackCard[][]) => void
  onBack: () => void
}) {
  const { t, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  const total = cards.reduce((s, c) => s + (c.usd ?? 0), 0)
  const packsOpened = Math.max(1, Math.round(cards.length / (session.packs[0]?.length || 1)))
  const count = (f: (c: PackCard) => boolean) => cards.filter(f).length
  const hits = [...cards.filter(isHit)].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || hype(b) - hype(a))
  const top = [...cards].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)).slice(0, 5)
  const best = top[0]

  const again = async () => {
    setBusy(true)
    try {
      const pool = await fetchPool(session.set.code)
      onAgain(Array.from({ length: session.packs.length }, () => buildPack(pool, session.kind)))
    } catch {
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 font-epic font-semibold text-3xl sm:text-4xl">
            <img src={session.set.icon} alt="" className="h-7 w-7 invert opacity-80" />
            {t('What you opened')}
          </h1>
          <p className="text-parchment/60">
            {session.set.name} · {packsOpened === 1 ? t('1 pack') : t('{n} packs', { n: packsOpened })} · {t('{n} cards', { n: cards.length })}
          </p>
        </div>
        {sound}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label={t('Total value')} value={money(total, 'USD', locale) ?? '—'} accent />
        <Stat label={t('Mythics')} value={count((c) => c.rarity === 'mythic')} />
        <Stat label={t('Rares')} value={count((c) => c.rarity === 'rare')} />
        <Stat label={t('Foils')} value={count((c) => c.foil)} />
        <Stat label={t('Special arts')} value={count((c) => !!c.special)} />
      </div>

      {best && (best.usd ?? 0) > 0 && (
        <div className="pk-pop flex flex-col items-center gap-4 rounded-xl border border-gold/30 bg-gradient-to-b from-gold/10 to-transparent p-6 sm:flex-row sm:items-center">
          <div className="relative w-40 shrink-0 overflow-hidden rounded-lg shadow-xl shadow-black/60" style={{ '--ray': ray(best) } as CSSProperties}>
            <img src={best.image} alt={best.name} className="block w-full" />
            {best.foil && <span className="pk-holo" aria-hidden />}
          </div>
          <div className="space-y-2 text-center sm:text-left">
            <div className="text-xs font-semibold tracking-wide text-gold uppercase">{t('Best pull')}</div>
            <div className="font-display text-2xl">{best.name}</div>
            <div className="flex flex-wrap justify-center gap-1.5 text-xs sm:justify-start">
              <RarityChip card={best} />
              {best.foil && <Chip className="border-sky-300/50 text-sky-200">{t('Foil')}</Chip>}
              {best.special && <Chip className="border-violet-300/50 text-violet-200">{t(SPECIAL_LABEL[best.special])}</Chip>}
            </div>
            <div className="text-3xl font-semibold text-emerald-300 tabular-nums">{money(best.usd, 'USD', locale)}</div>
          </div>
          {top.length > 1 && (
            <ol className="w-full space-y-1 text-sm sm:ml-auto sm:w-64">
              {top.slice(1).map((c, i) => (
                <li key={c.uid} className="flex justify-between gap-3 text-parchment/75">
                  <span className="truncate">
                    {i + 2}. {c.name}
                    {c.foil ? ' ✦' : ''}
                  </span>
                  <span className="shrink-0 tabular-nums text-emerald-300/80">{money(c.usd ?? 0, 'USD', locale)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <div className="space-y-3">
        <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
          {t('Highlights')} ({hits.length})
        </h2>
        {hits.length === 0 ? (
          <p className="text-sm text-parchment/50">{t('No rares this time. The next box will be better!')}</p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-6">
            {hits.map((c) => (
              <div key={c.uid} className="space-y-1">
                <div
                  className="pk-mini pk-mini-hit relative overflow-hidden rounded-md"
                  style={{ '--ray': ray(c) } as CSSProperties}
                  title={c.name}
                >
                  <img src={c.image} alt={c.name} className="block aspect-[488/680] w-full object-cover" loading="lazy" />
                  {c.foil && <span className="pk-holo" aria-hidden />}
                </div>
                <div className="truncate text-center text-[0.7rem] text-parchment/55 tabular-nums">
                  {c.usd !== null ? money(c.usd, 'USD', locale) : '—'}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-parchment/45">
          {t('{n} commons and uncommons are not shown.', { n: cards.length - hits.length })}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={again}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 font-semibold text-ink shadow-lg shadow-gold/20 transition hover:brightness-110 disabled:opacity-50"
        >
          <Package className="h-5 w-5" aria-hidden />
          {session.packs.length === 1 ? t('Open 1 more pack') : t('Open {n} more packs', { n: session.packs.length })}
        </button>
        <button
          type="button"
          onClick={onBack}
          className="rounded-full border border-line px-5 py-3 text-sm text-parchment/75 transition hover:border-gold/60 hover:text-gold"
        >
          {t('Choose another set')}
        </button>
      </div>
      <p className="text-xs text-parchment/45">{t('Nothing here is saved: leaving the page closes the box.')}</p>
    </section>
  )
}
