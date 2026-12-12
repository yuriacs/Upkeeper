import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { INK_COLORS, inkOpacity, startStroke, useInk, usePen, type InkPoint } from '../../lib/tableInk'
import { useTableSettings } from '../../lib/tableSettings'

/**
 * Traços da caneta por cima das cartas de um campo (lib/tableInk.ts). Com a caneta na mão, a camada
 * pega o mouse (ou o dedo): arrastar desenha, e todos veem o traço enquanto ele sai. `facing`: o campo
 * de baixo (do dono); nos outros, o y é espelhado como as cartas.
 */
export function InkLayer({ board, facing }: { board: number; facing: boolean }) {
  const strokes = useInk(board)
  const pen = usePen()
  const { reduceMotion } = useTableSettings()
  const ref = useRef<HTMLDivElement>(null)
  const drawing = useRef<ReturnType<typeof startStroke>>(null)
  // Relógio para o traço terminado ir sumindo (redesenha enquanto houver traço)
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!strokes.length) return
    const id = setInterval(() => setTick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [strokes.length])

  const point = (e: { clientX: number; clientY: number }): InkPoint => {
    const r = ref.current!.getBoundingClientRect()
    const x = (e.clientX - r.left) / Math.max(1, r.width)
    const y = (e.clientY - r.top) / Math.max(1, r.height)
    return [x, facing ? y : 1 - y]
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = startStroke(board, point(e))
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drawing.current) return
    for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent])
      drawing.current.add(point(ev))
  }
  const up = () => {
    drawing.current?.end()
    drawing.current = null
  }
  // Guardou a caneta no meio do traço: termina o traço
  useEffect(() => {
    if (pen) return
    drawing.current?.end()
    drawing.current = null
  }, [pen])

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-40">
      {strokes.length > 0 && (
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {strokes.map((s) => {
            const opacity = inkOpacity(s, reduceMotion)
            const d = s.pts
              .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(4)} ${(facing ? y : 1 - y).toFixed(4)}`)
              .join(' ')
            const color = INK_COLORS[(s.seat - 1 + INK_COLORS.length) % INK_COLORS.length]
            return (
              <g key={`${s.by}-${s.id}`} style={{ opacity, transition: 'opacity 250ms linear' }}>
                <path
                  d={s.pts.length === 1 ? `${d} l0.0001 0` : d}
                  fill="none"
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={s.pts.length === 1 ? `${d} l0.0001 0` : d}
                  fill="none"
                  stroke={color}
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )
          })}
        </svg>
      )}
      {pen && (
        <div
          className="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        />
      )}
    </div>
  )
}
