/**
 * "Fulano está digitando…" no chat da mesa. Como as reações (lib/tableReactions.ts), não faz parte da
 * mesa: vem direto pelo WebSocket (tipo "typing", tables/consumers.py) e some sozinho se a pessoa parar.
 * Cochicho: só quem vai receber fica sabendo (o servidor nem manda para os outros).
 * E citar uma carta: Alt+clique numa carta à vista põe [[Nome#id]] no campo do chat (evento "table-quote").
 */
import { useSyncExternalStore } from 'react'

/** Quanto tempo o aviso dura sem um novo sinal (quem digita manda um a cada ~2,5 s) */
export const TYPING_MS = 4500
/** De quanto em quanto tempo quem digita avisa de novo */
export const TYPING_EVERY_MS = 2500

export type Typing = { by: number; seat: number; to: number | null; until: number }

let typing: Typing[] = []
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | null = null

function emit() {
  for (const l of listeners) l()
}

function schedule() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!typing.length) return
  const first = Math.min(...typing.map((x) => x.until))
  timer = setTimeout(
    () => {
      const now = Date.now()
      typing = typing.filter((x) => x.until > now)
      emit()
      schedule()
    },
    Math.max(50, first - Date.now()),
  )
}

export function receiveTyping(msg: { by: number; seat: number; to: number | null }) {
  typing = [...typing.filter((x) => x.by !== msg.by), { ...msg, until: Date.now() + TYPING_MS }]
  emit()
  schedule()
}

/** A mensagem dessa pessoa chegou: o aviso dela some na hora */
export function stopTyping(by: number) {
  if (!typing.some((x) => x.by === by)) return
  typing = typing.filter((x) => x.by !== by)
  emit()
  schedule()
}

export function clearTyping() {
  typing = []
  emit()
  schedule()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useTyping(): Typing[] {
  return useSyncExternalStore(subscribe, () => typing)
}

/** Citar a cópia exata de uma carta no chat (Alt+clique) */
export const QUOTE_EVENT = 'table-quote'
export type QuoteDetail = { id: string; name: string }

export function quoteCard(detail: QuoteDetail) {
  window.dispatchEvent(new CustomEvent<QuoteDetail>(QUOTE_EVENT, { detail }))
}
