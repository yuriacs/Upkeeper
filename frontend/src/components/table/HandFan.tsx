import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { TableCard } from '../../hooks/useTableSocket'
import { fanHeight } from './tableLook'
import { CARD_RATIO } from './tableUtils'

/**
 * Mão em leque: as cartas num arco, com as das pontas mais baixas e inclinadas. A carta sob o mouse
 * sobe inteira, endireita e fica na frente. Muitas cartas: o arco fecha até caber na largura.
 */
export function HandFan({
  items,
  width,
  children,
}: {
  items: TableCard[]
  width: number
  children: (card: TableCard) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [{ room, strip }, setSize] = useState({ room: 0, strip: fanHeight(width) })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ room: e.contentRect.width, strip: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const n = items.length
  const h = width * CARD_RATIO
  const mid = (n - 1) / 2
  // Pontas inclinadas ocupam um pouco mais que a largura da carta
  const step = n > 1 ? Math.max(8, Math.min(width * 0.74, (room - width * 1.35) / (n - 1))) : 0
  const maxAngle = Math.min(13, 1.9 * (n - 1))
  const maxDrop = Math.min(h * 0.2, 4 * (n - 1))
  return (
    <div ref={box} className="relative min-w-0 flex-1 self-stretch">
      {room > 0 &&
        items.map((c, i) => {
          const t = mid ? (i - mid) / mid : 0 // -1 na ponta esquerda, 0 no meio, 1 na direita
          const angle = t * maxAngle
          const drop = 5 + t * t * maxDrop
          const up = drop + h - strip + 6
          return (
            <div
              key={c.id}
              className="group/hand absolute transition-[left,top,rotate] duration-200 hover:z-40"
              style={{ left: room / 2 + (i - mid) * step - width / 2, top: drop, width, rotate: `${angle}deg` }}
            >
              {/* Quem recebe o mouse é a caixa parada; só a carta de dentro sobe e endireita */}
              <div
                style={{ '--up': `rotate(${-angle}deg) translateY(${-up}px)` } as CSSProperties}
                className="transition-transform group-hover/hand:[transform:var(--up)]"
              >
                {children(c)}
              </div>
            </div>
          )
        })}
    </div>
  )
}
