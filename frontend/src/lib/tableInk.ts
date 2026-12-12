/**
 * Caneta na mesa: traços desenhados por cima do campo de qualquer jogador, que todos veem ao vivo
 * enquanto são desenhados. Não fazem parte da mesa (não ficam salvos, não vão para o rever nem para
 * o desfazer): os pedaços de cada traço vão direto pelo WebSocket (tipo "ink", tables/consumers.py)
 * e o traço some sozinho alguns segundos depois de terminado, como uma caneta de quadro de TV.
 *
 * Pontos em coordenadas do campo do dono, de 0 a 1: x da esquerda para a direita e y medido do lado
 * do dono (o mesmo espelho das cartas: no campo dos oponentes, y = 1 fica perto do meio da mesa), para
 * o risco cair em cima das mesmas cartas na tela de todos.
 */
import { useSyncExternalStore } from 'react'

export type InkPoint = [number, number]
/** Pedaço de um traço (o que vai e vem pelo WebSocket) */
export type InkPiece = { board: number; id: string; pts: InkPoint[]; done?: boolean }
export type InkStroke = { id: string; by: number; seat: number; board: number; pts: InkPoint[]; done: boolean; at: number }

/** Segundos que o traço fica inteiro depois de terminado, e quanto leva para sumir */
export const INK_HOLD = 4
export const INK_FADE = 1.5
/** Pontos por mensagem (o servidor recusa mais que INK_MAX_POINTS = 64) e intervalo entre mensagens */
const PIECE_POINTS = 60
const PIECE_MS = 40
/** Cor do traço pela cadeira de quem desenha (as mesmas de SEAT_TINT, mais vivas) */
export const INK_COLORS = ['#f5b942', '#38bdf8', '#34d399', '#a78bfa', '#fb7185']

let strokes: InkStroke[] = []
let penOn = false
let sender: ((piece: InkPiece) => void) | null = null
let me: { id: number; seat: number } | null = null
const listeners = new Set<() => void>()
let sweep: ReturnType<typeof setInterval> | undefined

function emit() {
  for (const l of listeners) l()
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Tira os traços que já sumiram (confere de vez em quando, só enquanto houver algum) */
function schedule() {
  if (sweep !== undefined) return
  sweep = setInterval(() => {
    const now = Date.now()
    const keep = strokes.filter((s) => !s.done || now - s.at < (INK_HOLD + INK_FADE) * 1000)
    if (keep.length !== strokes.length) {
      strokes = keep
      emit()
    }
    if (!strokes.length) {
      clearInterval(sweep)
      sweep = undefined
    }
  }, 500)
}

function upsert(piece: InkPiece & { by: number; seat: number }) {
  const at = Date.now()
  const i = strokes.findIndex((s) => s.id === piece.id && s.by === piece.by)
  if (i >= 0) {
    const old = strokes[i]
    strokes = strokes.with(i, { ...old, pts: [...old.pts, ...piece.pts], done: !!piece.done, at })
  } else {
    strokes = [...strokes.slice(-60), { ...piece, pts: [...piece.pts], done: !!piece.done, at }]
  }
  schedule()
  emit()
}

/** Pedaço de traço de outro jogador (useTableSocket) */
export function receiveInk(msg: unknown) {
  const m = msg as Partial<InkPiece & { by: number; seat: number }>
  if (typeof m.by !== 'number' || typeof m.board !== 'number' || typeof m.id !== 'string' || !Array.isArray(m.pts))
    return
  upsert({ by: m.by, seat: typeof m.seat === 'number' ? m.seat : 1, board: m.board, id: m.id, pts: m.pts, done: m.done })
}

/** A TablePage diz por onde mandar e quem está desenhando (null: assistindo, sem caneta) */
export function setInkSender(send: ((piece: InkPiece) => void) | null, who: { id: number; seat: number } | null) {
  sender = send
  me = who
  if (!who && penOn) setPen(false)
}

export function setPen(on: boolean) {
  if (on && !me) return
  penOn = on
  emit()
}
export const togglePen = () => setPen(!penOn)
export const isPenOn = () => penOn
export const canDraw = () => !!me

export function usePen(): boolean {
  return useSyncExternalStore(subscribe, () => penOn)
}
/** Opacidade do traço agora: inteiro enquanto se desenha e por INK_HOLD, depois some em INK_FADE */
export function inkOpacity(s: InkStroke, reduceMotion: boolean): number {
  const age = s.done ? (Date.now() - s.at) / 1000 - INK_HOLD : 0
  return age <= 0 ? 1 : reduceMotion ? 0 : Math.max(0, 1 - age / INK_FADE)
}

export function useInk(board: number | undefined): InkStroke[] {
  const all = useSyncExternalStore(subscribe, () => strokes)
  return board === undefined ? [] : all.filter((s) => s.board === board)
}

/**
 * Começa um traço no campo `board`: devolve as funções para somar pontos e terminar. Os pontos
 * aparecem na hora para quem desenha e vão em pedaços de ~40 ms para os outros.
 */
export function startStroke(board: number, first: InkPoint) {
  const who = me
  if (!who) return null
  const id = Math.random().toString(36).slice(2, 12)
  let queue: InkPoint[] = [first]
  let last: InkPoint = first
  let timer: ReturnType<typeof setTimeout> | undefined
  upsert({ by: who.id, seat: who.seat, board, id, pts: [first] })
  const flush = (done = false) => {
    clearTimeout(timer)
    timer = undefined
    while (queue.length > PIECE_POINTS) {
      sender?.({ board, id, pts: queue.slice(0, PIECE_POINTS) })
      queue = queue.slice(PIECE_POINTS - 1)
    }
    if (queue.length || done) sender?.({ board, id, pts: queue, ...(done ? { done: true } : {}) })
    queue = []
  }
  return {
    add(p: InkPoint) {
      // Pontos quase em cima do anterior não acrescentam nada ao desenho
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 0.003) return
      last = p
      queue.push(p)
      upsert({ by: who.id, seat: who.seat, board, id, pts: [p] })
      if (timer === undefined) timer = setTimeout(() => flush(), PIECE_MS)
    },
    end() {
      flush(true)
      upsert({ by: who.id, seat: who.seat, board, id, pts: [], done: true })
    },
  }
}
