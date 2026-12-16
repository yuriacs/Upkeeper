/**
 * Cursor dos outros jogadores ao vivo, com a carta que estão arrastando. Não faz parte da mesa: as
 * posições vão direto pelo WebSocket (tipo "cur", backend: tables/cursors.py) e o servidor junta as de
 * todos numa mensagem só, até 5 por segundo (menos com muitas mesas abertas). Parado, nada é mandado.
 *
 * Só vai o que está em cima de um campo, em milésimos dele, com o y medido do lado do dono (como a
 * caneta, lib/tableInk.ts): o ponto cai nas mesmas cartas na tela de todos. Carta que os outros não
 * podem ver (a da mão) vai como "?" e aparece só o verso.
 */
import { useSyncExternalStore } from 'react'
import { draggedCard } from '../components/table/drag'
import type { TablePlayer } from '../hooks/useTableSocket'

export type CursorMove = { b?: number; x?: number; y?: number; c?: string }
export type PlayerCursor = { by: number; board: number; x: number; y: number; card: string | null; at: number }

/** Intervalo entre mensagens (o servidor junta em batidas do mesmo tamanho) */
const SEND_MS = 200
/** Cursor parado some depois disso; segurando uma carta, demora mais */
const STALE_MS = 8_000
const STALE_CARD_MS = 30_000
const PUBLIC_ZONES = new Set(['battlefield', 'graveyard', 'exile', 'command', 'revealed'])
/** Marca no elemento do campo: o id do dono e se ele está de frente para quem vê (Board.tsx) */
export const boardAttrs = (id: number, facing: boolean) => ({ 'data-cursor-board': id, 'data-cursor-facing': facing ? '1' : '0' })

let cursors: PlayerCursor[] = []
const listeners = new Set<() => void>()
let sweep: ReturnType<typeof setInterval> | undefined

function set(next: PlayerCursor[]) {
  cursors = next
  for (const l of listeners) l()
  if (cursors.length && sweep === undefined) sweep = setInterval(dropStale, 1000)
  else if (!cursors.length) {
    clearInterval(sweep)
    sweep = undefined
  }
}

function dropStale() {
  const now = Date.now()
  const keep = cursors.filter((c) => now - c.at < (c.card ? STALE_CARD_MS : STALE_MS))
  if (keep.length !== cursors.length) set(keep)
}

/** Mensagem do servidor: quem se mexeu desde a última ([id] sozinho: saiu do campo) */
export function receiveCursors(msg: { p?: unknown }, me: number) {
  if (!Array.isArray(msg.p)) return
  const at = Date.now()
  const next = new Map(cursors.map((c) => [c.by, c]))
  for (const entry of msg.p as [number, number?, number?, number?, string?][]) {
    const [by, board, x, y, card] = entry
    if (by === me) continue
    if (board === undefined || x === undefined || y === undefined) next.delete(by)
    else next.set(by, { by, board, x: x / 1000, y: y / 1000, card: card ?? null, at })
  }
  set([...next.values()])
}

// Cartas à vista na mesa, para desenhar a que está sendo arrastada (a TablePage atualiza)
let table: TablePlayer[] = []
export const setCursorTable = (players: TablePlayer[]) => {
  table = players
}
/** Imagem da carta arrastada, se ela está à vista de quem olha; senão, só o verso */
export function cursorCardImage(id: string): string {
  if (id === '?') return ''
  for (const p of table) {
    const c = p.battlefield.find((x) => x.id === id)
    if (c) return c.face_down ? '' : c.flipped && c.back ? c.back : c.image
    for (const zone of [p.graveyard, p.exile, p.command, p.revealed]) {
      const found = zone.find((x) => x.id === id)
      if (found) return found.image
    }
  }
  return ''
}

export const clearCursors = () => cursors.length > 0 && set([])

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useCursors(board: number): PlayerCursor[] {
  return useSyncExternalStore(subscribe, () => cursors).filter((c) => c.board === board)
}

/** Acompanha o mouse e manda onde ele está, enquanto a função devolvida não for chamada */
export function trackCursor(send: (move: CursorMove) => void): () => void {
  let at: { x: number; y: number } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let sentAt = 0
  let last = '{}' // o que os outros têm de mim agora (nada)

  const where = (): CursorMove => {
    // O elemento de cima: com uma janela aberta em cima do campo, o mouse não está no campo
    const el = at && !document.hidden ? document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-cursor-board]') : null
    if (!el || !at) return {}
    const r = el.getBoundingClientRect()
    const x = (at.x - r.left) / Math.max(1, r.width)
    const y = (at.y - r.top) / Math.max(1, r.height)
    const card = draggedCard()
    return {
      b: Number(el.dataset.cursorBoard),
      x: Math.round(x * 1000),
      y: Math.round((el.dataset.cursorFacing === '1' ? y : 1 - y) * 1000),
      ...(card ? { c: PUBLIC_ZONES.has(card.from) ? card.id : '?' } : {}),
    }
  }
  const flush = () => {
    timer = undefined
    const move = where()
    const key = JSON.stringify(move)
    if (key === last) return
    last = key
    sentAt = Date.now()
    send(move)
  }
  const schedule = () => {
    if (timer === undefined) timer = setTimeout(flush, Math.max(0, SEND_MS - (Date.now() - sentAt)))
  }
  const move = (e: PointerEvent) => {
    at = { x: e.clientX, y: e.clientY }
    schedule()
  }
  // Soltou a carta; no toque, o dedo saiu da tela
  const up = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') at = null
    schedule()
  }
  const gone = () => {
    at = null
    schedule()
  }
  const root = document.documentElement
  window.addEventListener('pointermove', move, { passive: true })
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  root.addEventListener('pointerleave', gone)
  document.addEventListener('visibilitychange', gone)
  return () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    root.removeEventListener('pointerleave', gone)
    document.removeEventListener('visibilitychange', gone)
    clearTimeout(timer)
    if (last !== '{}') send({})
  }
}
