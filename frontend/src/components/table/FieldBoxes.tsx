/*
 * Caixas no campo: retângulos com nome e contador próprio (zona de comando, área de combate...).
 * Carta solta dentro de uma caixa: as cartas dela se arrumam sozinhas em fileiras. A caixa anda
 * levando as cartas junto, e muda de tamanho pelo canto. Posições em frações da camada das cartas,
 * medidas do lado do dono (os campos dos oponentes aparecem espelhados, como as cartas).
 */
import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import type { FieldBox, FieldCard, TableAction } from '../../hooks/useTableSocket'
import { arrangeBox, cardsIn, rect, type Size } from './boxLayout'
import { useT } from '../../lib/i18n'
import { clamp01 } from './tableLook'

export function FieldBoxes({
  boxes,
  field,
  size,
  mine,
  facing,
  you,
  send,
}: {
  boxes: FieldBox[]
  field: FieldCard[]
  size: Size | null
  mine: boolean
  facing: boolean
  you: number
  send: (a: TableAction) => void
}) {
  // Caixa sendo arrastada ou redimensionada: a posição nova só vai ao servidor ao soltar
  const [live, setLive] = useState<FieldBox | null>(null)
  if (!size || !boxes.length) return null
  return (
    <>
      {boxes.map((b) => (
        <BoxView
          key={b.id}
          box={live?.id === b.id ? live : b}
          size={size}
          mine={mine}
          facing={facing}
          send={send}
          onLive={setLive}
          onDone={(next, kind) => {
            setLive(null)
            if (kind === 'move') {
              // As cartas de dentro andam junto
              const dx = (next.x - b.x) * size.W
              const dy = (next.y - b.y) * size.H
              const places = cardsIn(b, field, size, you).map((c) => ({
                card: c.id,
                x: clamp01(((size.W - size.w) * c.x + dx) / Math.max(1, size.W - size.w)),
                y: clamp01(((size.H - size.h) * c.y + dy) / Math.max(1, size.H - size.h)),
              }))
              send({ type: 'box_set', box: b.id, x: next.x, y: next.y })
              if (places.length) send({ type: 'place_many', places })
            } else {
              send({ type: 'box_set', box: b.id, w: next.w, h: next.h })
              const inner = cardsIn(next, field, size, you)
              if (inner.length) send({ type: 'place_many', places: arrangeBox(next, inner, size) })
            }
          }}
        />
      ))}
    </>
  )
}

function BoxView({
  box,
  size,
  mine,
  facing,
  send,
  onLive,
  onDone,
}: {
  box: FieldBox
  size: Size
  mine: boolean
  facing: boolean
  send: (a: TableAction) => void
  onLive: (b: FieldBox | null) => void
  onDone: (b: FieldBox, kind: 'move' | 'resize') => void
}) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(box.label)
  const r = rect(box, size)
  // Campo espelhado (oponentes): de cima para baixo vira de baixo para cima
  const top = facing ? r.top : size.H - r.top - r.height
  const stop = {
    onMouseDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
  }
  const drag = (kind: 'move' | 'resize') => (e: ReactPointerEvent<HTMLElement>) => {
    if (!mine || e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return
    e.preventDefault()
    e.stopPropagation()
    const x0 = e.clientX
    const y0 = e.clientY
    let next = box
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / size.W
      const dy = ((ev.clientY - y0) / size.H) * (facing ? 1 : -1)
      next =
        kind === 'move'
          ? { ...box, x: Math.max(0, Math.min(1 - box.w, box.x + dx)), y: Math.max(0, Math.min(1 - box.h, box.y + dy)) }
          : { ...box, w: Math.max(0.08, Math.min(1 - box.x, box.w + dx)), h: Math.max(0.08, Math.min(1 - box.y, box.h + dy)) }
      onLive(next)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (next !== box) onDone(next, kind)
      else onLive(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const saveLabel = () => {
    setEditing(false)
    const text = label.trim().slice(0, 24)
    if (text && text !== box.label) send({ type: 'box_set', box: box.id, label: text })
    else setLabel(box.label)
  }
  const btn = 'grid h-4 w-4 place-items-center rounded text-parchment/60 hover:bg-parchment/10 hover:text-gold'
  return (
    <div
      className="pointer-events-none absolute rounded-lg border border-dashed border-sky-300/45 bg-sky-300/[0.05]"
      style={{ left: r.left, top, width: r.width, height: r.height }}
    >
      <div
        {...stop}
        onPointerDown={drag('move')}
        className={`pointer-events-auto absolute inset-x-0 flex h-[18px] items-center gap-1 px-1 text-[0.6rem] font-semibold tracking-wide text-sky-200/80 uppercase ${
          facing ? 'top-0' : 'bottom-0'
        } ${mine ? 'cursor-move' : ''}`}
      >
        {editing ? (
          <input
            autoFocus
            value={label}
            maxLength={24}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={saveLabel}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveLabel()
              if (e.key === 'Escape') {
                setLabel(box.label)
                setEditing(false)
              }
            }}
            aria-label={t('Box name')}
            className="h-4 min-w-0 flex-1 rounded border border-line bg-ink px-1 text-[0.6rem] normal-case focus:border-gold focus:outline-none"
          />
        ) : (
          <span
            className="min-w-0 flex-1 truncate"
            title={mine ? t('Double-click to rename') : undefined}
            onDoubleClick={() => mine && setEditing(true)}
          >
            {box.label}
          </span>
        )}
        {mine && (
          <button className={btn} aria-label={t('Decrease the box counter')} onClick={() => send({ type: 'box_set', box: box.id, n: box.n - 1 })}>
            <Minus className="h-3 w-3" aria-hidden />
          </button>
        )}
        <span
          className={`min-w-4 rounded px-1 text-center tabular-nums ${box.n ? 'bg-sky-300/20 text-sky-100' : 'text-sky-200/40'}`}
          title={t('Box counter')}
        >
          {box.n}
        </span>
        {mine && (
          <>
            <button className={btn} aria-label={t('Increase the box counter')} onClick={() => send({ type: 'box_set', box: box.id, n: box.n + 1 })}>
              <Plus className="h-3 w-3" aria-hidden />
            </button>
            <button
              className={`${btn} hover:text-red-300`}
              aria-label={t('Remove box (the cards stay)')}
              title={t('Remove box (the cards stay)')}
              onClick={() => send({ type: 'box_remove', box: box.id })}
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </>
        )}
      </div>
      {mine && (
        <div
          {...stop}
          onPointerDown={drag('resize')}
          aria-label={t('Resize box')}
          className={`pointer-events-auto absolute right-0 h-3 w-3 cursor-nwse-resize border-sky-300/70 ${
            facing ? 'bottom-0 rounded-br-lg border-r-2 border-b-2' : 'top-0 rounded-tr-lg border-t-2 border-r-2'
          }`}
        />
      )}
    </div>
  )
}
