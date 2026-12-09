import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Play, Scissors, Square, WandSparkles, ZoomIn, ZoomOut } from 'lucide-react'
import {
  MAX_GAIN,
  MIN_CLIP_SECONDS,
  autoGain,
  envelopeAt,
  formatTime,
  parseTime,
  rangePeak,
  scheduleEnvelope,
  selectionPeak,
  trimSilence,
  type ClipOptions,
  type Peaks,
} from '../../lib/audioClip'
import { useT } from '../../lib/i18n'

/*
 * Editor de corte do soundboard (painel do admin): a onda do arquivo inteiro, o trecho escolhido em
 * dourado com as duas alças, zoom, prévia e volume. Clicar na onda toca dali; arrastar marca um
 * trecho novo (com Shift, move o trecho) e arrastar as alças ajusta as pontas (e toca o pedaço que
 * mudou). Espaço toca/para o corte; I e O marcam início e fim no ponto que está tocando.
 * A prévia usa as mesmas rampas de volume que o arquivo final (lib/audioClip.ts).
 */

type Sel = { start: number; end: number }
type View = { v0: number; v1: number }
type Drag = { kind: 'new' | 'move' | 'start' | 'end'; x0: number; t0: number; sel0: Sel; moved: boolean }
type Playback = { from: number; to: number; at: number; selection: boolean; src: AudioBufferSourceNode; gain: GainNode }

const WAVE_H = 112
const RULER_H = 18
const MINI_H = 28
const MIN_VIEW = 0.05
const NUDGE = 0.05
const RULER_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const ms = (t: number) => Math.round(t * 1000) / 1000

function themeColors(el: HTMLElement) {
  const css = getComputedStyle(el)
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  return {
    gold: read('--color-gold', '#ecb93f'),
    parchment: read('--color-parchment', '#f2f2f0'),
    line: read('--color-line', '#2a2a30'),
    clip: '#f87171',
  }
}

export default function SoundTrimmer({
  buffer,
  peaks,
  value,
  onChange,
}: {
  buffer: AudioBuffer
  peaks: Peaks
  value: ClipOptions
  onChange: (next: ClipOptions) => void
}) {
  const t = useT()
  const duration = buffer.duration
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const miniRef = useRef<HTMLCanvasElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [view, setViewState] = useState<View>({ v0: 0, v1: duration })
  const [cursor, setCursor] = useState<number | null>(null)
  const [playing, setPlaying] = useState<null | 'selection' | 'free'>(null)
  const [note, setNote] = useState<string | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const playRef = useRef<Playback | null>(null)
  const dragRef = useRef<Drag | null>(null)
  // Cópias para os ouvintes de evento e o requestAnimationFrame, que não veem o estado novo
  const viewRef = useRef(view)
  const valueRef = useRef(value)
  const widthRef = useRef(width)
  useLayoutEffect(() => {
    valueRef.current = value
    widthRef.current = width
  })

  const setView = useCallback(
    (v0: number, v1: number) => {
      const span = clamp(v1 - v0, Math.min(MIN_VIEW, duration), duration)
      const start = clamp(v0, 0, duration - span)
      const next = { v0: start, v1: start + span }
      viewRef.current = next
      setViewState(next)
    },
    [duration],
  )
  const zoomed = view.v1 - view.v0 < duration - 1e-6
  const change = useCallback(
    (patch: Partial<ClipOptions>) => {
      const next = { ...valueRef.current, ...patch }
      valueRef.current = next // vários movimentos do mouse antes de o React redesenhar
      onChange(next)
    },
    [onChange],
  )

  /* ---------- tamanho ---------- */

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  /* ---------- desenho ---------- */

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap || !width) return
    const colors = themeColors(wrap)
    const dpr = window.devicePixelRatio || 1
    const height = WAVE_H + RULER_H
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const g = canvas.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, height)
    const { v0, v1 } = view
    const span = v1 - v0
    const rate = buffer.sampleRate
    const mid = WAVE_H / 2
    // O pico do arquivo enche a altura: arquivos baixos também ficam legíveis
    const scale = (mid - 2) / Math.max(peaks.peak, 0.02)
    const xs = ((value.start - v0) / span) * width
    const xe = ((value.end - v0) / span) * width
    g.globalAlpha = 0.1
    g.fillStyle = colors.gold
    g.fillRect(xs, 0, xe - xs, WAVE_H)
    g.globalAlpha = 0.5
    g.fillStyle = colors.line
    g.fillRect(0, Math.round(mid), width, 1)
    for (let x = 0; x < width; x++) {
      const t0 = v0 + (x / width) * span
      const t1 = v0 + ((x + 1) / width) * span
      let [lo, hi] = rangePeak(buffer, peaks, t0 * rate, t1 * rate)
      const tm = (t0 + t1) / 2
      const inside = tm >= value.start && tm <= value.end
      let clipped = false
      if (inside) {
        // Dentro do trecho a onda já mostra o volume e a suavização
        const k = value.gain * envelopeAt(value, tm)
        lo *= k
        hi *= k
        clipped = Math.max(-lo, hi) > 1
      }
      const top = mid - Math.min(hi * scale, mid)
      const bottom = mid - Math.max(lo * scale, -mid)
      g.globalAlpha = inside ? 0.95 : 0.32
      g.fillStyle = clipped ? colors.clip : inside ? colors.gold : colors.parchment
      g.fillRect(x, top, 1, Math.max(1, bottom - top))
    }
    if (cursor !== null && cursor >= v0 && cursor <= v1) {
      g.globalAlpha = 0.6
      g.fillStyle = colors.parchment
      const x = Math.round(((cursor - v0) / span) * width)
      for (let y = 0; y < WAVE_H; y += 6) g.fillRect(x, y, 1, 3)
    }
    // Régua
    g.globalAlpha = 1
    g.fillStyle = colors.line
    g.fillRect(0, WAVE_H, width, 1)
    const step = RULER_STEPS.find((s) => (s / span) * width >= 70) ?? 600
    const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0
    g.fillStyle = colors.parchment
    g.globalAlpha = 0.45
    g.font = '10px ui-sans-serif, system-ui, sans-serif'
    g.textBaseline = 'top'
    for (let i = Math.ceil(v0 / step - 1e-9); i * step <= v1 + 1e-9; i++) {
      const x = Math.round(((i * step - v0) / span) * width)
      g.fillRect(x, WAVE_H, 1, 5)
      if (x < width - 30) g.fillText(formatTime(i * step, digits), x + 3, WAVE_H + 5)
    }
  }, [buffer, peaks, width, view, value, cursor])

  useEffect(() => {
    const canvas = miniRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap || !width || !zoomed) return
    const colors = themeColors(wrap)
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(MINI_H * dpr)
    const g = canvas.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, MINI_H)
    const rate = buffer.sampleRate
    const mid = MINI_H / 2
    const scale = (mid - 1) / Math.max(peaks.peak, 0.02)
    for (let x = 0; x < width; x++) {
      const t0 = (x / width) * duration
      const t1 = ((x + 1) / width) * duration
      const [lo, hi] = rangePeak(buffer, peaks, t0 * rate, t1 * rate)
      const tm = (t0 + t1) / 2
      const inside = tm >= value.start && tm <= value.end
      g.globalAlpha = inside ? 0.85 : 0.3
      g.fillStyle = inside ? colors.gold : colors.parchment
      const top = mid - Math.min(hi * scale, mid)
      g.fillRect(x, top, 1, Math.max(1, mid - Math.max(lo * scale, -mid) - top))
    }
    const x0 = (view.v0 / duration) * width
    const x1 = (view.v1 / duration) * width
    g.globalAlpha = 0.08
    g.fillStyle = colors.parchment
    g.fillRect(x0, 0, x1 - x0, MINI_H)
    g.globalAlpha = 0.8
    g.strokeStyle = colors.parchment
    g.lineWidth = 1
    g.strokeRect(x0 + 0.5, 0.5, Math.max(2, x1 - x0 - 1), MINI_H - 1)
  }, [buffer, peaks, width, view, value.start, value.end, zoomed, duration])

  /* ---------- prévia ---------- */

  const position = useCallback(() => {
    const p = playRef.current
    const ctx = ctxRef.current
    if (!p || !ctx) return null
    return Math.min(p.to, p.from + Math.max(0, ctx.currentTime - p.at))
  }, [])

  const stop = useCallback(() => {
    const p = playRef.current
    if (!p) return
    playRef.current = null
    p.src.onended = null
    try {
      p.src.stop()
    } catch {
      /* já tinha parado */
    }
    p.src.disconnect()
    p.gain.disconnect()
    setPlaying(null)
  }, [])

  /** Toca de `from` a `to`; no modo trecho, com o volume e a suavização do arquivo final */
  const play = useCallback(
    (from: number, to: number, selection: boolean) => {
      stop()
      if (to - from < 0.01) return
      const ctx = (ctxRef.current ??= new AudioContext())
      void ctx.resume()
      const src = ctx.createBufferSource()
      src.buffer = buffer
      const gain = ctx.createGain()
      src.connect(gain).connect(ctx.destination)
      const at = ctx.currentTime + 0.03
      if (selection) scheduleEnvelope(gain.gain, at, from, valueRef.current)
      else gain.gain.setValueAtTime(valueRef.current.gain, at)
      src.start(at, from, to - from)
      const p: Playback = { from, to, at, selection, src, gain }
      playRef.current = p
      src.onended = () => {
        if (playRef.current !== p) return
        playRef.current = null
        setPlaying(null)
      }
      setPlaying(selection ? 'selection' : 'free')
    },
    [buffer, stop],
  )

  const playSelection = useCallback((from?: number) => {
    const v = valueRef.current
    play(clamp(from ?? v.start, v.start, v.end), v.end, true)
  }, [play])

  // Volume e suavização mudando enquanto toca: refaz as rampas a partir de onde está
  useEffect(() => {
    const p = playRef.current
    const ctx = ctxRef.current
    if (!p || !ctx) return
    const now = ctx.currentTime
    const pos = position() ?? p.from
    if (p.selection) scheduleEnvelope(p.gain.gain, Math.max(now, p.at), Math.max(pos, value.start), value)
    else {
      p.gain.gain.cancelScheduledValues(now)
      p.gain.gain.setValueAtTime(value.gain, now)
    }
  }, [value, position])

  // A agulha anda sozinha (sem renderizar o React) e a vista acompanha página por página
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const head = headRef.current
    const tick = () => {
      const pos = position()
      if (pos !== null && head) {
        let { v0, v1 } = viewRef.current
        if (pos > v1 && v1 < duration) {
          const span = v1 - v0
          setView(pos - span * 0.05, pos + span * 0.95)
          ;({ v0, v1 } = viewRef.current)
        }
        const x = ((pos - v0) / (v1 - v0)) * widthRef.current
        head.style.display = x < 0 || x > widthRef.current ? 'none' : ''
        head.style.transform = `translateX(${x}px)`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      if (head) head.style.display = 'none'
    }
  }, [playing, position, setView, duration])

  useEffect(
    () => () => {
      stop()
      void ctxRef.current?.close()
      ctxRef.current = null
    },
    [stop],
  )

  /* ---------- trecho ---------- */

  const setStart = useCallback(
    (t: number) => {
      const v = valueRef.current
      change({ start: ms(clamp(t, 0, v.end - MIN_CLIP_SECONDS)) })
    },
    [change],
  )
  const setEnd = useCallback(
    (t: number) => {
      const v = valueRef.current
      change({ end: ms(clamp(t, v.start + MIN_CLIP_SECONDS, duration)) })
    },
    [change, duration],
  )

  /** I e O: marca no ponto que está tocando (ou no último clique), mantendo o tamanho se cruzar a outra ponta */
  const markStart = useCallback(() => {
    const at = position() ?? cursor
    if (at === null) return
    const v = valueRef.current
    if (at > v.end - MIN_CLIP_SECONDS) {
      const len = v.end - v.start
      change({ start: ms(clamp(at, 0, duration - MIN_CLIP_SECONDS)), end: ms(Math.min(duration, Math.max(at + len, at + MIN_CLIP_SECONDS))) })
    } else setStart(at)
  }, [position, cursor, change, duration, setStart])
  const markEnd = useCallback(() => {
    const at = position() ?? cursor
    if (at === null) return
    const v = valueRef.current
    if (at < v.start + MIN_CLIP_SECONDS) {
      const len = v.end - v.start
      change({ start: ms(Math.max(0, Math.min(at - len, at - MIN_CLIP_SECONDS))), end: ms(clamp(at, MIN_CLIP_SECONDS, duration)) })
    } else setEnd(at)
  }, [position, cursor, change, duration, setEnd])

  const togglePlay = useCallback(() => {
    if (playRef.current) stop()
    else playSelection()
  }, [stop, playSelection])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null
      if (e.ctrlKey || e.metaKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.code === 'Space') {
        if (el?.closest('button')) return // o botão focado responde ao espaço sozinho
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'i' || e.key === 'I') markStart()
      else if (e.key === 'o' || e.key === 'O') markEnd()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, markStart, markEnd])

  /* ---------- mouse e toque ---------- */

  const timeAt = (clientX: number) => {
    const el = wrapRef.current!
    const left = el.getBoundingClientRect().left + el.clientLeft
    const { v0, v1 } = viewRef.current
    return clamp(v0 + ((clientX - left) / Math.max(1, el.clientWidth)) * (v1 - v0), 0, duration)
  }

  const beginDrag = (e: ReactPointerEvent, kind: Drag['kind']) => {
    if (e.button !== 0) return
    wrapRef.current?.setPointerCapture(e.pointerId)
    dragRef.current = { kind, x0: e.clientX, t0: timeAt(e.clientX), sel0: { start: value.start, end: value.end }, moved: false }
  }

  // Arrastar marca um trecho novo; com Shift, dentro do trecho, leva o trecho inteiro (mesmo tamanho)
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const t0 = timeAt(e.clientX)
    beginDrag(e, e.shiftKey && t0 > value.start && t0 < value.end ? 'move' : 'new')
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return
    d.moved = true
    const t = timeAt(e.clientX)
    if (d.kind === 'new') {
      let start = Math.min(d.t0, t)
      let end = Math.max(d.t0, t)
      if (end - start < MIN_CLIP_SECONDS) {
        end = Math.min(duration, start + MIN_CLIP_SECONDS)
        start = end - MIN_CLIP_SECONDS
      }
      change({ start: ms(start), end: ms(end) })
    } else if (d.kind === 'move') {
      const len = d.sel0.end - d.sel0.start
      const start = clamp(d.sel0.start + (t - d.t0), 0, duration - len)
      change({ start: ms(start), end: ms(start + len) })
    } else if (d.kind === 'start') change({ start: ms(clamp(t, 0, d.sel0.end - MIN_CLIP_SECONDS)) })
    else change({ end: ms(clamp(t, d.sel0.start + MIN_CLIP_SECONDS, duration)) })
  }

  const onPointerUp = () => {
    const d = dragRef.current
    dragRef.current = null
    if (!d) return
    const v = valueRef.current
    if (!d.moved) {
      if (d.kind === 'start' || d.kind === 'end') return
      // Clique: toca dali (até o fim do trecho, se foi dentro dele; senão até o fim do arquivo)
      setCursor(d.t0)
      if (d.t0 > v.start && d.t0 < v.end) play(d.t0, v.end, true)
      else play(d.t0, duration, false)
      return
    }
    // Depois de mexer, toca o pedaço que mudou
    if (d.kind === 'end') playSelection(Math.max(v.start, v.end - 2))
    else playSelection()
  }

  // Ctrl + roda: zoom onde está o mouse. Roda sozinha com zoom: anda para os lados.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const { v0, v1 } = viewRef.current
      const span = v1 - v0
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const ratio = clamp((e.clientX - el.getBoundingClientRect().left - el.clientLeft) / Math.max(1, el.clientWidth), 0, 1)
        const at = v0 + ratio * span
        const next = span * (e.deltaY > 0 ? 1.25 : 0.8)
        setView(at - ratio * next, at - ratio * next + next)
      } else if (span < duration - 1e-6) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
        if (!delta) return
        e.preventDefault()
        const shift = (delta / Math.max(1, el.clientWidth)) * span
        setView(v0 + shift, v1 + shift)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setView, duration])

  const zoomBy = (factor: number) => {
    const { v0, v1 } = viewRef.current
    const center = value.end > v0 && value.start < v1 ? (Math.max(value.start, v0) + Math.min(value.end, v1)) / 2 : (v0 + v1) / 2
    const span = (v1 - v0) * factor
    setView(center - span / 2, center + span / 2)
  }
  const fitSelection = () => {
    const pad = Math.max(0.02, (value.end - value.start) * 0.12)
    setView(value.start - pad, value.end + pad)
  }

  // Minimapa: clicar ou arrastar leva a vista para lá
  const miniDrag = useRef(false)
  const miniMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const at = clamp(((e.clientX - rect.left) / rect.width) * duration, 0, duration)
    const { v0, v1 } = viewRef.current
    setView(at - (v1 - v0) / 2, at + (v1 - v0) / 2)
  }

  /* ---------- números ---------- */

  const peak = useMemo(() => selectionPeak(buffer, peaks, value.start, value.end), [buffer, peaks, value.start, value.end])
  const tooLoud = peak * value.gain > 1.001
  const markAt = playing ? 'playing' : cursor !== null ? 'cursor' : null

  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), 2500)
    return () => clearTimeout(id)
  }, [note])

  const span = view.v1 - view.v0
  const xOf = (time: number) => ((time - view.v0) / span) * width
  const handleKeys = (which: 'start' | 'end') => (e: ReactKeyboardEvent) => {
    const step = e.key === 'PageUp' || e.key === 'PageDown' ? 1 : e.shiftKey ? 0.1 : 0.01
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    if (which === 'start') setStart(value.start + dir * step)
    else setEnd(value.end + dir * step)
  }
  const btn = 'inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-xs text-parchment/80 transition hover:border-parchment/40 hover:text-parchment disabled:opacity-35 disabled:hover:border-line'

  return (
    <div className="space-y-2">
      <div
        ref={wrapRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          dragRef.current = null
        }}
        className="relative cursor-crosshair touch-pan-y overflow-hidden rounded-md border border-line bg-ink select-none"
        style={{ height: WAVE_H + RULER_H + 2 /* bordas */ }}
      >
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
        {(['start', 'end'] as const).map((which) => {
          const at = which === 'start' ? value.start : value.end
          const x = xOf(at)
          if (!width || x < -12 || x > width + 12) return null
          return (
            <div
              key={which}
              role="slider"
              tabIndex={0}
              aria-label={which === 'start' ? t('Start of the cut') : t('End of the cut')}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration * 100) / 100}
              aria-valuenow={Math.round(at * 100) / 100}
              aria-valuetext={formatTime(at)}
              onPointerDown={(e) => {
                e.stopPropagation()
                beginDrag(e, which)
              }}
              onKeyDown={handleKeys(which)}
              className="group absolute top-0 z-10 w-5 -translate-x-1/2 cursor-ew-resize touch-none outline-none"
              style={{ left: x, height: WAVE_H }}
            >
              {/* A barra fica do lado de dentro do trecho: nas pontas do arquivo ela continua à vista */}
              <span
                className={`absolute inset-y-0 w-2 bg-gold shadow-[0_0_0_1px_rgb(9_9_11/0.75)] group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-parchment ${
                  which === 'start' ? 'left-1/2 rounded-r-md' : 'right-1/2 rounded-l-md'
                }`}
              >
                <span className="absolute top-1/2 left-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-ink/70" />
              </span>
            </div>
          )
        })}
        {width > 0 && (
          <div
            className="pointer-events-none absolute top-0 border-y-2 border-gold/90"
            style={{ left: clamp(xOf(value.start), 0, width), width: Math.max(0, clamp(xOf(value.end), 0, width) - clamp(xOf(value.start), 0, width)), height: WAVE_H }}
          />
        )}
        <div ref={headRef} className="pointer-events-none absolute top-0 left-0 z-20 w-px bg-parchment" style={{ height: WAVE_H, display: 'none' }} />
      </div>

      {zoomed && (
        <canvas
          ref={miniRef}
          onPointerDown={(e) => {
            miniDrag.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            miniMove(e)
          }}
          onPointerMove={(e) => miniDrag.current && miniMove(e)}
          onPointerUp={() => {
            miniDrag.current = false
          }}
          onPointerCancel={() => {
            miniDrag.current = false
          }}
          aria-label={t('Whole file: click to move the view')}
          className="block w-full cursor-pointer touch-none rounded border border-line bg-ink"
          style={{ height: MINI_H + 2 /* bordas */ }}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex h-8 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-md border border-gold/60 bg-gold/10 px-3 text-sm font-semibold text-gold transition hover:bg-gold/20"
        >
          {playing ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> : <Play className="h-4 w-4" fill="currentColor" aria-hidden />}
          {playing ? t('Stop') : t('Listen to the cut')}
        </button>
        <TimeField label={t('Start')} value={value.start} onCommit={setStart} />
        <TimeField label={t('Finish')} value={value.end} onCommit={setEnd} />
        <span className="text-xs text-parchment/60">
          {t('Length')} <span className="font-semibold text-parchment tabular-nums">{formatTime(value.end - value.start)}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={!markAt} onClick={markStart} title={t('Mark the start where it is playing (key I)')} className={btn}>
          {t('Start here')} <kbd className="text-[0.65rem] text-parchment/45">I</kbd>
        </button>
        <button type="button" disabled={!markAt} onClick={markEnd} title={t('Mark the end where it is playing (key O)')} className={btn}>
          {t('End here')} <kbd className="text-[0.65rem] text-parchment/45">O</kbd>
        </button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <button type="button" onClick={() => zoomBy(0.5)} disabled={span <= MIN_VIEW + 1e-6} title={t('Zoom in (Ctrl + wheel)')} aria-label={t('Zoom in')} className={btn}>
          <ZoomIn className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button type="button" onClick={() => zoomBy(2)} disabled={!zoomed} title={t('Zoom out')} aria-label={t('Zoom out')} className={btn}>
          <ZoomOut className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button type="button" onClick={fitSelection} className={btn}>
          <Scissors className="h-3.5 w-3.5" aria-hidden />
          {t('Zoom to the cut')}
        </button>
        <button type="button" onClick={() => setView(0, duration)} disabled={!zoomed} className={btn}>
          <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          {t('Whole file')}
        </button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <button
          type="button"
          onClick={() => {
            const r = trimSilence(buffer, value.start, value.end)
            // Já estava sem silêncio (ou é tudo silêncio): avisa em vez de não fazer nada
            if (r && (Math.abs(r.start - value.start) > 0.002 || Math.abs(r.end - value.end) > 0.002)) change({ start: ms(r.start), end: ms(r.end) })
            else setNote(t('No silence to cut at the edges.'))
          }}
          className={btn}
        >
          {t('Cut the silence at the edges')}
        </button>
        {note && <span className="text-xs text-parchment/60">{note}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-parchment/70">
        <label className="flex items-center gap-2">
          {t('Volume')}
          <input
            type="range"
            min={0}
            max={MAX_GAIN}
            step={0.05}
            value={value.gain}
            onChange={(e) => change({ gain: Number(e.target.value) })}
            className="w-32 accent-gold"
          />
          <span className="w-10 tabular-nums text-parchment">{Math.round(value.gain * 100)}%</span>
        </label>
        <button type="button" onClick={() => change({ gain: autoGain(peak) })} title={t('Makes the cut as loud as it can be without distorting')} className={btn}>
          <WandSparkles className="h-3.5 w-3.5" aria-hidden />
          {t('Auto volume')}
        </button>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={value.fadeIn} onChange={(e) => change({ fadeIn: e.target.checked })} className="accent-gold" />
          {t('Fade in')}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={value.fadeOut} onChange={(e) => change({ fadeOut: e.target.checked })} className="accent-gold" />
          {t('Fade out')}
        </label>
        {tooLoud && <span className="text-red-300">{t('Too loud: the red parts will distort.')}</span>}
      </div>

      <p className="text-[0.7rem] text-parchment/45">
        {t('Click the wave to listen from there. Drag to choose the part (Shift + drag moves it) and drag the gold edges to adjust it. Space plays the cut; I and O mark the start and the end while it plays.')}
      </p>
    </div>
  )
}

/** Campo de tempo editável: aceita "1:15.5", "75,5"... Setas ajustam 0,01 s (Shift: 0,1 s) */
function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (t: number) => void }) {
  const t = useT()
  const [text, setText] = useState<string | null>(null)
  const cancel = useRef(false)
  const commit = () => {
    if (cancel.current) cancel.current = false
    else if (text !== null) {
      const parsed = parseTime(text)
      if (parsed !== null) onCommit(parsed)
    }
    setText(null)
  }
  const arrow = 'grid h-6 w-5 place-items-center rounded text-parchment/55 hover:bg-parchment/10 hover:text-parchment'
  return (
    <span className="flex items-center gap-1 text-xs text-parchment/60">
      {label}
      <button type="button" onClick={() => onCommit(value - NUDGE)} aria-label={t('{what}: a little earlier', { what: label })} className={arrow}>
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
      </button>
      <input
        value={text ?? formatTime(value)}
        onFocus={(e) => {
          setText(formatTime(value))
          e.currentTarget.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') {
            cancel.current = true
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onCommit(value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 0.01))
            setText(null)
          }
        }}
        aria-label={label}
        className="w-[4.6rem] rounded-md border border-line bg-ink px-1.5 py-1 text-center text-xs text-parchment tabular-nums outline-none focus:border-gold"
      />
      <button type="button" onClick={() => onCommit(value + NUDGE)} aria-label={t('{what}: a little later', { what: label })} className={arrow}>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  )
}
