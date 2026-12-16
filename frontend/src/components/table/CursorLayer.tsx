import { INK_COLORS } from '../../lib/tableInk'
import { cursorCardImage, useCursors } from '../../lib/tableCursors'
import { useTableSettings } from '../../lib/tableSettings'
import { CardImg } from './CardImg'
import { CARD_RATIO, useTable } from './tableUtils'

/**
 * Cursores dos outros jogadores em cima de um campo, com o nome e a carta que estão arrastando
 * (lib/tableCursors.ts). `cardW`: largura das cartas neste campo. Fica por cima das cartas e não pega
 * o mouse.
 */
export function CursorLayer({ board, facing, cardW }: { board: number; facing: boolean; cardW: number }) {
  const list = useCursors(board)
  const { players } = useTable()
  const { reduceMotion } = useTableSettings()
  if (!list.length) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-40" aria-hidden>
      {list.map((c) => {
        const who = players.find((p) => p.id === c.by)
        if (!who) return null
        const color = INK_COLORS[(who.seat - 1 + INK_COLORS.length) % INK_COLORS.length]
        return (
          <div
            key={c.by}
            data-cursor={c.by}
            className="absolute"
            style={{
              left: `${c.x * 100}%`,
              top: `${(facing ? c.y : 1 - c.y) * 100}%`,
              // As posições chegam a cada ~200 ms: a transição preenche o caminho
              transition: reduceMotion ? 'none' : 'left 220ms linear, top 220ms linear',
            }}
          >
            {c.card && <Dragged id={c.card} width={cardW} color={color} />}
            <svg width="16" height="20" viewBox="0 0 16 20" className="absolute top-0 left-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              <path d="M1 1v14.5l4-3.6 2.6 6 2.7-1.2-2.6-5.8H13z" fill={color} stroke="#0b0b0d" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            <span
              className="absolute top-4 left-3.5 max-w-28 truncate rounded px-1 text-[0.65rem] leading-4 font-semibold text-black shadow shadow-black/60"
              style={{ background: color }}
            >
              {who.name}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** A carta na mão do cursor: a que todos já veem na mesa, ou o verso */
function Dragged({ id, width, color }: { id: string; width: number; color: string }) {
  const image = cursorCardImage(id)
  const box = {
    width,
    height: width * CARD_RATIO,
    boxShadow: `0 0 0 2px ${color}, 0 8px 18px rgba(0,0,0,0.6)`,
  }
  const at = 'absolute max-w-none -translate-x-1/2 -translate-y-1/2 rounded-[6%] opacity-85'
  return image ? (
    <CardImg src={image} alt="" className={`${at} object-cover`} style={box} />
  ) : (
    <div className={`${at} bg-gradient-to-br from-[#4a2f1b] to-[#1d120a]`} style={box} />
  )
}
