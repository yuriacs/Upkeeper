/*
 * Contas das caixas do campo (components/table/FieldBoxes.tsx): onde cada carta cai e como as cartas
 * de dentro se arrumam. Posições em frações da camada das cartas, do lado do dono.
 */
import type { FieldBox, FieldCard } from '../../hooks/useTableSocket'
import { clamp01 } from './tableLook'

/** Faixa do nome da caixa, em px (as cartas ficam abaixo dela) */
export const HEAD = 20
const GAP = 6

export type Size = { W: number; H: number; w: number; h: number }
type Place = { card: string; x: number; y: number }

/** Retângulo da caixa em px, do lado do dono */
export const rect = (b: FieldBox, s: Size) => ({ left: b.x * s.W, top: b.y * s.H, width: b.w * s.W, height: b.h * s.H })

/** Centro da carta em px, do lado do dono */
const center = (c: { x: number; y: number }, s: Size) => ({
  x: (s.W - s.w) * c.x + s.w / 2,
  y: (s.H - s.h) * c.y + s.h / 2,
})

const inside = (b: FieldBox, p: { x: number; y: number }, s: Size) => {
  const r = rect(b, s)
  return p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height
}

/** Caixa em que o centro da carta cai (a de cima, se houver mais de uma) */
export function boxAt(boxes: FieldBox[], pos: { x: number; y: number }, s: Size): FieldBox | null {
  const p = center(pos, s)
  return [...boxes].reverse().find((b) => inside(b, p, s)) ?? null
}

/** Arruma as cartas dentro da caixa em fileiras (na ordem em que estão, de cima para baixo e da esquerda) */
export function arrangeBox(
  box: FieldBox,
  cards: { id: string; x: number; y: number }[],
  s: Size,
): Place[] {
  const r = rect(box, s)
  const n = cards.length
  if (!n) return []
  const cols = Math.max(1, Math.floor((r.width - 2 * GAP + GAP) / (s.w + GAP)))
  const rows = Math.ceil(n / cols)
  // Não cabe: as cartas se sobrepõem (na largura, se for uma fileira só; senão, na altura)
  const perRow = Math.min(n, cols)
  const stepX = perRow > 1 ? Math.min(s.w + GAP, (r.width - 2 * GAP - s.w) / (perRow - 1)) : 0
  const room = r.height - HEAD - GAP - s.h
  const stepY = rows > 1 ? Math.max(14, Math.min(s.h + GAP, room / (rows - 1))) : 0
  const order = [...cards].sort((a, b) => a.y - b.y || a.x - b.x)
  return order.map((c, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    const left = r.left + GAP + col * Math.max(stepX, 0)
    const top = r.top + HEAD + row * stepY
    return {
      card: c.id,
      x: clamp01(left / Math.max(1, s.W - s.w)),
      y: clamp01(top / Math.max(1, s.H - s.h)),
    }
  })
}

/** Cartas que estão dentro da caixa (centro dentro dela), que você pode mexer */
export function cardsIn(box: FieldBox, field: FieldCard[], s: Size, you: number) {
  return field.filter(
    (c) =>
      !c.attached_to &&
      c.slot == null &&
      !c.locked &&
      (c.controller ?? c.owner) === you &&
      inside(box, center(c, s), s),
  )
}

