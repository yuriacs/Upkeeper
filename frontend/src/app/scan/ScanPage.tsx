/*
 * Scanner: a câmera em tela cheia com o guia da carta. Com uma carta parada no guia, o OCR lê o
 * nome (e a edição no rodapé); reconhecida, ela entra na lista com um bipe e o scanner espera a
 * carta sair (ou trocar) para ler a próxima. Leituras incertas só entram se a seguinte confirmar.
 */
import { Camera, Flashlight, FlashlightOff, Layers, List, Pause, Play, Search, Settings, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { detail, difference, grabCard, guideInVideo, thumbnail } from '../../lib/scan/frame'
import { loadNames } from '../../lib/scan/names'
import { loadOcr } from '../../lib/scan/ocr'
import { identify, readCard, rememberPick, type Identified } from '../../lib/scan/recognize'
import { copies, scanList, useScanList } from '../../lib/scan/scanList'
import { copyPrice } from '../../lib/scan/scryfall'
import PrintingPicker from '../components/PrintingPicker'
import { FoilBadge, LangBadge, QtyStepper, Usd } from '../components/bits'
import { useScanPrefs } from '../scanPrefs'
import { useCamera } from '../useCamera'
import { beep, buzz, unlockAudio } from './feedback'
import ManualAddSheet from './ManualAddSheet'
import ScanListSheet from './ScanListSheet'
import ScanSettingsSheet from './ScanSettingsSheet'

type Phase = 'aim' | 'steady' | 'reading' | 'confirm' | 'hit' | 'fail' | 'offline'
type SheetName = 'list' | 'manual' | 'settings' | 'printing' | null

const CARD_RATIO = 88 / 63
/** Diferença média entre quadros (0–255) abaixo da qual a imagem conta como parada */
const MOTION = 9

export default function ScanPage() {
  const t = useT()
  const [params] = useSearchParams()
  const deckId = params.get('deck')
  const [prefs, setPrefs] = useScanPrefs()
  const { video: videoRef, ...camera } = useCamera(prefs.camera)
  const areaRef = useRef<HTMLDivElement>(null)
  const guideRef = useRef<HTMLDivElement>(null)
  const list = useScanList()
  const [engine, setEngine] = useState<'loading' | 'ready' | 'error'>('loading')
  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState<Phase>('aim')
  const [lastKey, setLastKey] = useState<string | null>(null)
  const [pulse, setPulse] = useState(0)
  const [suggestion, setSuggestion] = useState<Identified | null>(null)
  const [paused, setPaused] = useState(false)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [guide, setGuide] = useState({ w: 0, h: 0 })
  const deck = useQuery({
    queryKey: ['me', 'decks'],
    queryFn: api.myDecks,
    enabled: !!deckId && deckId !== 'new',
    staleTime: 60_000,
  })
  const deckName = deckId === 'new' ? t('New deck') : deck.data?.find((d) => d.slug === deckId)?.name

  // Leitor (OCR) e catálogo de nomes: baixam na 1ª vez e ficam guardados no navegador
  const [engineTry, setEngineTry] = useState(0)
  useEffect(() => {
    let alive = true
    Promise.all([loadOcr((p) => alive && setProgress(p)), loadNames()])
      .then(() => alive && setEngine('ready'))
      .catch(() => alive && setEngine('error'))
    return () => {
      alive = false
    }
  }, [engineTry])

  // Tamanho do guia: o maior que cabe na área livre, com a proporção da carta
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    const fit = () => {
      const w = Math.min(el.clientWidth * 0.84, (el.clientHeight * 0.96) / CARD_RATIO)
      setGuide({ w: Math.round(w), h: Math.round(w * CARD_RATIO) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // O laço de leitura lê estes valores sem reiniciar
  const live = useRef({ prefs, paused, sheet })
  useLayoutEffect(() => {
    live.current = { prefs, paused, sheet }
  })

  const accept = useCallback((found: Identified) => {
    const { prefs: p } = live.current
    const item = scanList.add(found.card, p.foil)
    setLastKey(item.key)
    setPulse((n) => n + 1)
    setSuggestion(null)
    setPhase('hit')
    if (p.sound) beep()
    if (p.vibrate) buzz()
  }, [])

  useEffect(() => {
    if (camera.status !== 'live' || engine !== 'ready') return
    let stopped = false
    let timer = 0
    let prev: Float32Array | null = null
    let still = 0
    let armed = true
    let lastHit: Float32Array | null = null
    let candidate: { id: string; name: string; code: boolean } | null = null
    let fails = 0
    let empty = 0
    const schedule = (ms: number) => {
      if (!stopped) timer = window.setTimeout(() => void tick(), ms)
    }
    const tick = async () => {
      const video = videoRef.current
      const box = guideRef.current
      const { paused: isPaused, sheet: openSheet } = live.current
      if (!video || !box || isPaused || openSheet) return schedule(300)
      const vr = video.getBoundingClientRect()
      const gr = box.getBoundingClientRect()
      const area = guideInVideo(video, { x: gr.left - vr.left, y: gr.top - vr.top, w: gr.width, h: gr.height })
      if (!area || area.w < 60) return schedule(300)
      const thumb = thumbnail(video, area)
      const moved = prev ? difference(prev, thumb) : 99
      prev = thumb
      const present = detail(thumb) > 14
      empty = present ? 0 : empty + 1
      // Sem carta por ~1 s: a sugestão pendente some
      if (empty === 4) setSuggestion(null)
      if (!armed) {
        // Depois de uma carta lida, espera ela sair (ou trocar) para não contar duas vezes
        if (!present || (lastHit && difference(lastHit, thumb) > 20)) {
          armed = true
          still = 0
          setPhase('aim')
        }
        return schedule(220)
      }
      if (!present) {
        still = 0
        fails = 0
        setPhase('aim')
        return schedule(250)
      }
      still = moved < MOTION ? still + 1 : 0
      if (still < 2) {
        setPhase((p) => (p === 'fail' || p === 'confirm' ? p : 'steady'))
        return schedule(140)
      }
      setPhase('reading')
      let found: Identified | null = null
      try {
        const reading = await readCard(grabCard(video, area))
        if (stopped) return
        if (reading.level || reading.info.set) found = await identify(reading, live.current.prefs)
      } catch {
        if (!stopped) setPhase('offline')
        return schedule(1500)
      }
      if (stopped) return
      const confirms =
        !!found &&
        !!candidate &&
        (candidate.id === found.card.id || (!candidate.code && found.how !== 'code' && candidate.name === found.name))
      if (found && (found.sure || confirms)) {
        accept(found)
        armed = false
        lastHit = thumb
        candidate = null
        fails = 0
        return schedule(250)
      }
      if (found) {
        // Leitura incerta: só entra se a próxima disser o mesmo; enquanto isso, aparece como sugestão
        candidate = { id: found.card.id, name: found.name, code: found.how === 'code' }
        setSuggestion(found)
        setPhase('confirm')
        return schedule(60)
      }
      candidate = null
      fails += 1
      setPhase(fails >= 3 ? 'fail' : 'steady')
      // Carta que não sai do lugar e não é lida: tenta de novo, mas sem gastar a bateria à toa
      return schedule(fails >= 3 ? 600 : 150)
    }
    schedule(200)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [camera.status, engine, accept, videoRef])

  const last = list.find((i) => i.key === lastKey) ?? null
  const total = list.reduce((n, i) => n + (copyPrice(i.card, i.foil) ?? 0) * i.qty, 0)

  const status: Record<Phase, string> = {
    aim: t('Fit a card inside the frame'),
    steady: t('Hold still…'),
    reading: t('Reading…'),
    confirm: t('Almost there… hold it a moment'),
    hit: t('Got it! Show the next card'),
    fail: t('Can’t read it. More light, no glare, the name sharp. Or search by name.'),
    offline: t('No connection to Scryfall. Check your internet.'),
  }

  const blocked = camera.status !== 'live' && camera.status !== 'starting'

  return (
    // O som só toca depois de um toque na tela (regra dos navegadores): o primeiro toque libera
    <div className="fixed inset-0 overflow-hidden bg-black text-parchment" onClick={unlockAudio}>
      <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted autoPlay />

      <div className="absolute inset-0 flex flex-col">
        {/* Topo: deck de destino, foil, lanterna e ajustes */}
        <div className="relative z-10 flex items-center gap-2 bg-gradient-to-b from-black/80 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6">
          {deckId ? (
            <Link
              to={deckId === 'new' ? '/app/decks/new' : `/app/decks/${deckId}`}
              className="flex min-w-0 items-center gap-1.5 rounded-full border border-gold/50 bg-black/60 px-3 py-1.5 text-xs text-gold"
            >
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{t('Scanning for: {deck}', { deck: deckName ?? '…' })}</span>
            </Link>
          ) : (
            <span className="font-display text-xl tracking-wide text-parchment/90">{t('Scanner')}</span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setPrefs({ foil: !prefs.foil })}
            aria-pressed={prefs.foil}
            className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              prefs.foil ? 'border-transparent bg-gradient-to-r from-fuchsia-400 via-amber-200 to-sky-400 text-ink' : 'border-parchment/30 bg-black/50 text-parchment/80'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Foil
          </button>
          {camera.torch !== null && (
            <button
              type="button"
              onClick={() => camera.setTorch(!camera.torch)}
              aria-pressed={camera.torch}
              aria-label={camera.torch ? t('Turn off the flashlight') : t('Turn on the flashlight')}
              className={`grid h-9 w-9 place-items-center rounded-full border ${camera.torch ? 'border-gold bg-gold text-ink' : 'border-parchment/30 bg-black/50'}`}
            >
              {camera.torch ? <Flashlight className="h-4 w-4" aria-hidden /> : <FlashlightOff className="h-4 w-4" aria-hidden />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSheet('settings')}
            aria-label={t('Scanner settings')}
            className="relative grid h-9 w-9 place-items-center rounded-full border border-parchment/30 bg-black/50"
          >
            <Settings className="h-4 w-4" aria-hidden />
            {(prefs.setLock || prefs.lang !== 'auto') && <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-gold" />}
          </button>
        </div>

        {/* Guia da carta */}
        <div ref={areaRef} className="relative flex min-h-0 flex-1 items-center justify-center">
          {guide.w > 0 && (
            <div
              key={pulse}
              ref={guideRef}
              className={`scan-guide relative ${pulse ? 'is-hit' : ''}`}
              style={{ width: guide.w, height: guide.h }}
            >
              {(['top-0 left-0 border-t-4 border-l-4 rounded-tl-xl', 'top-0 right-0 border-t-4 border-r-4 rounded-tr-xl', 'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl', 'bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl'] as const).map((c) => (
                <span key={c} className={`absolute h-9 w-9 border-gold ${c}`} aria-hidden />
              ))}
              {/* Onde fica o nome: ajuda a encaixar a carta */}
              <span className="absolute inset-x-[4%] top-[2.5%] h-[9%] rounded border border-dashed border-gold/35" aria-hidden />
              {phase === 'reading' && <span className="scan-line absolute inset-x-2 h-0.5 bg-gold/80 shadow-[0_0_12px_rgb(var(--gold-rgb))]" aria-hidden />}
              {engine === 'loading' && camera.status === 'live' && (
                <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 space-y-2 rounded-xl bg-black/75 p-4 text-center text-sm">
                  <p>{t('Preparing the card reader…')}</p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-parchment/15">
                    <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  <p className="text-xs text-parchment/55">{t('Only the first time (about 5 MB).')}</p>
                </div>
              )}
            </div>
          )}
          {blocked && <CameraProblem status={camera.status} onRetry={camera.retry} onSearch={() => setSheet('manual')} />}
          {engine === 'error' && (
            <div className="absolute inset-x-6 top-1/2 z-10 -translate-y-1/2 space-y-3 rounded-xl border border-line bg-surface p-4 text-center text-sm">
              <p>{t('Could not load the card reader. Check your connection.')}</p>
              <button type="button" onClick={() => {
                  setEngine('loading')
                  setEngineTry((n) => n + 1)
                }} className="btn-ember rounded-full px-4 py-2 text-sm font-semibold">
                {t('Try again')}
              </button>
            </div>
          )}
        </div>

        {/* Situação da leitura */}
        <div className="relative z-10 flex min-h-12 items-center justify-center px-4 py-1">
          {camera.status === 'live' && engine === 'ready' && (
            <p
              role="status"
              className={`max-w-sm rounded-full px-4 py-1.5 text-center text-sm backdrop-blur ${
                phase === 'hit' ? 'bg-emerald-500/25 text-emerald-100' : phase === 'fail' || phase === 'offline' ? 'bg-black/70 text-amber-100' : 'bg-black/60 text-parchment/90'
              }`}
            >
              {paused ? t('Paused') : status[phase]}
            </p>
          )}
        </div>

        {/* Última carta lida (ou a sugestão incerta) */}
        <div className="relative z-10 px-3">
          {suggestion && phase !== 'hit' ? (
            <div className="scan-pop flex items-center gap-3 rounded-2xl border border-gold/40 bg-black/80 p-2 backdrop-blur">
              <img src={suggestion.card.small} alt="" className="h-16 w-[2.9rem] shrink-0 rounded-[6%] object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-[0.7rem] text-parchment/55">{t('Is it this one?')}</p>
                <p className="truncate font-semibold">{suggestion.card.printedName ?? suggestion.card.name}</p>
                <p className="text-xs text-parchment/55">
                  <span className="uppercase">{suggestion.card.set}</span> · {suggestion.card.number}
                </p>
              </div>
              <button type="button" onClick={() => accept(suggestion)} className="btn-ember shrink-0 rounded-full px-4 py-2 text-sm font-semibold">
                {t('Add')}
              </button>
            </div>
          ) : last ? (
            <div key={`${last.key}:${pulse}`} className="scan-pop flex items-center gap-3 rounded-2xl border border-line bg-black/75 p-2 backdrop-blur">
              <button type="button" onClick={() => setSheet('printing')} className="shrink-0" aria-label={t('Change the printing')}>
                <img src={last.card.small} alt="" className="h-16 w-[2.9rem] rounded-[6%] object-cover" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{last.card.printedName ?? last.card.name}</p>
                <button type="button" onClick={() => setSheet('printing')} className="flex max-w-full items-center gap-1 text-xs text-parchment/60 underline-offset-2 hover:underline">
                  <span className="truncate">{last.card.setName ?? last.card.set.toUpperCase()}</span>
                  <span className="shrink-0">· {last.card.number}</span>
                  <LangBadge lang={last.card.lang} />
                  {last.foil && <FoilBadge />}
                </button>
                <Usd value={copyPrice(last.card, last.foil)} className="text-xs" />
              </div>
              <QtyStepper value={last.qty} onChange={(n) => scanList.setQty(last.key, n)} />
            </div>
          ) : (
            <div className="flex h-[4.75rem] items-center justify-center rounded-2xl border border-dashed border-parchment/15 text-center text-xs text-parchment/45">
              {t('Scanned cards show up here.')}
            </div>
          )}
        </div>

        {/* Ações */}
        <div className="relative z-10 flex items-center gap-2 px-3 pt-2 pb-2">
          <button type="button" onClick={() => setSheet('manual')} className="flex items-center gap-1.5 rounded-full border border-parchment/25 bg-black/60 px-3.5 py-2.5 text-sm">
            <Search className="h-4 w-4" aria-hidden />
            {t('Search')}
          </button>
          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            aria-label={paused ? t('Resume') : t('Pause')}
            className="grid h-10 w-10 place-items-center rounded-full border border-parchment/25 bg-black/60"
          >
            {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
          </button>
          <button type="button" onClick={() => setSheet('list')} className="btn-ember ml-auto flex min-w-0 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold">
            <List className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{t('List')}</span>
            <span className="rounded-full bg-ink/80 px-2 py-0.5 text-xs text-gold tabular-nums">{copies(list)}</span>
            {total > 0 && <Usd value={total} className="text-xs !text-ink/80" />}
          </button>
        </div>
        {/* Espaço da barra de abas */}
        <div className="h-[calc(4rem+env(safe-area-inset-bottom))] shrink-0" />
      </div>

      {sheet === 'list' && <ScanListSheet deckId={deckId} deckName={deckName} onClose={() => setSheet(null)} />}
      {sheet === 'manual' && (
        <ManualAddSheet
          foil={prefs.foil}
          lang={prefs.lang}
          onAdded={(key) => {
            setLastKey(key)
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'settings' && <ScanSettingsSheet onClose={() => setSheet(null)} />}
      {sheet === 'printing' && last && (
        <PrintingPicker
          name={last.card.name}
          current={last.card}
          foil={last.foil}
          onPick={(card) => {
            rememberPick(card)
            setLastKey(scanList.change(last.key, card, last.foil))
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  )
}

function CameraProblem({ status, onRetry, onSearch }: { status: string; onRetry: () => void; onSearch: () => void }) {
  const t = useT()
  const text =
    status === 'denied'
      ? t('The camera is blocked. Allow camera access for this site in your browser settings, then try again.')
      : status === 'unsupported'
        ? t('This browser can’t open the camera here. Use Chrome or Safari, on the https:// address.')
        : status === 'missing'
          ? t('No camera found on this device.')
          : t('Could not open the camera.')
  return (
    <div className="absolute inset-x-5 top-1/2 z-10 -translate-y-1/2 space-y-4 rounded-2xl border border-line bg-surface p-5 text-center">
      <Camera className="mx-auto h-8 w-8 text-gold" aria-hidden />
      <p className="text-sm text-parchment/85">{text}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {status !== 'unsupported' && status !== 'missing' && (
          <button type="button" onClick={onRetry} className="btn-ember rounded-full px-4 py-2 text-sm font-semibold">
            {t('Try again')}
          </button>
        )}
        <button type="button" onClick={onSearch} className="rounded-full border border-parchment/30 px-4 py-2 text-sm">
          {t('Search by name')}
        </button>
      </div>
    </div>
  )
}
