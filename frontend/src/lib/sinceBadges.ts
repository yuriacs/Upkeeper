/**
 * Selo do turno ("T3") em cartas escolhidas: com o selo desligado nas configurações (o padrão), o
 * menu da carta liga e desliga o selo só naquela carta. Só nesta aba, para você.
 */
import { useSyncExternalStore } from 'react'

let shown = new Set<string>()
const listeners = new Set<() => void>()

export function toggleSinceBadge(id: string) {
  shown = new Set(shown)
  if (!shown.delete(id)) shown.add(id)
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Esta carta está com o selo ligado pelo menu */
export function useSinceBadge(id: string): boolean {
  return useSyncExternalStore(subscribe, () => shown.has(id))
}

export function hasSinceBadge(id: string): boolean {
  return shown.has(id)
}
