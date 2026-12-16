/*
 * Reações na mesa: stickers do Upkeeper e emojis, para a mesa toda (aparecem grandes no campo de
 * quem reagiu) ou em cima de uma carta do campo. Não ficam na mesa (lib/tableReactions.ts).
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageCircleOff, SmilePlus } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { stickerLabel, stickerUrl, useReactions, type ShownReaction } from '../../lib/tableReactions'
import { ReactionPicker } from './ReactionPicker'
import { updateTableSettings, useTableSettings } from '../../lib/tableSettings'
import { IconButton } from './TableKit'
import { useTable } from './tableUtils'

/** Botão da barra: reação para a mesa toda */
export function ReactionButton({ disabled }: { disabled?: boolean }) {
  const t = useT()
  const { react } = useTable()
  const [open, setOpen] = useState(false)
  const { showReactions } = useTableSettings()
  const box = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  // Desligadas: o botão fica, riscado, e religa num clique
  if (!showReactions)
    return (
      <IconButton
        icon={MessageCircleOff}
        label={t('Reactions are off: turn them on')}
        onClick={() => {
          setOpen(false)
          updateTableSettings({ showReactions: true })
        }}
      />
    )
  return (
    <span ref={box} className="relative">
      <IconButton
        icon={SmilePlus}
        label={t('React (sticker or emoji for the whole table)')}
        active={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-1 rounded-lg border border-line bg-surface shadow-2xl shadow-black/70">
          <ReactionPicker
            onPick={(r) => {
              react({ ...r, card: null })
              setOpen(false)
            }}
          />
        </div>
      )}
    </span>
  )
}

/**
 * As reações chegando: em cima da carta (se ela estiver na tela) ou, para a mesa toda, grandes no
 * meio do campo de quem reagiu, com o nome dele.
 */
export function ReactionLayer({ names }: { names: Map<number, string> }) {
  const shown = useReactions()
  const { showReactions } = useTableSettings()
  if (!showReactions || !shown.length) return null
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-live="polite">
      {shown.map((r) => (
        <ReactionBubble key={r.key} r={r} name={names.get(r.by) ?? ''} />
      ))}
    </div>,
    document.body,
  )
}

function ReactionBubble({ r, name }: { r: ShownReaction; name: string }) {
  const t = useT()
  const { reduceMotion } = useTableSettings()
  // Onde aparece: medido uma vez, quando chega (a reação dura poucos segundos)
  const [spot] = useState(() => {
    const card = r.card ? document.querySelector(`[data-card-id="${CSS.escape(r.card)}"]`) : null
    const el = card ?? document.querySelector(`[data-board-seat="${r.seat}"]`)
    if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2, small: false }
    const b = el.getBoundingClientRect()
    return { x: b.left + b.width / 2, y: card ? b.top + b.height * 0.35 : b.top + b.height / 2, small: !!card }
  })
  if (!spot) return null
  const size = spot.small ? 64 : 128
  return (
    <div
      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center ${reduceMotion ? '' : 'animate-[react-pop_2.8s_ease-out_forwards]'}`}
      style={{ left: spot.x, top: spot.y }}
    >
      {r.sticker ? (
        <img
          src={stickerUrl(r.sticker)}
          alt={stickerLabel(t, r.sticker)}
          style={{ width: size, height: size }}
          className="object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.8)]"
          draggable={false}
        />
      ) : (
        <span style={{ fontSize: size * 0.6, lineHeight: 1 }} className="drop-shadow-[0_6px_14px_rgba(0,0,0,0.8)]">
          {r.emoji}
        </span>
      )}
      {name && (
        <span className="mt-1 rounded-full bg-ink/90 px-2 py-0.5 text-xs font-semibold text-parchment ring-1 ring-line">
          {name}
        </span>
      )}
    </div>
  )
}
