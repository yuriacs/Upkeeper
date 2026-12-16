/*
 * Janelas dos montes do campo (components/table/FieldPiles.tsx): qual está aberta (fazer um monte, ver
 * as cartas de um) e as cartas do seu monte fechado que o servidor mandou só para você. Fica fora do
 * estado da mesa, para o menu do monte, o "+" da barra e a seleção abrirem a mesma janela.
 */
import { useSyncExternalStore } from 'react'
import type { TableCard } from '../hooks/useTableSocket'

/** Montes por jogador (o servidor confere: tables/state.py, MAX_PILES) */
export const MAX_PILES = 6

export type PileWindow =
  | { mode: 'new'; cards: string[] }
  /** `cards`: só num monte fechado seu (pile_look); null enquanto não chegam */
  | { mode: 'view'; owner: number; pile: string; cards: TableCard[] | null }

let current: PileWindow | null = null
const listeners = new Set<() => void>()

export function setPileWindow(next: PileWindow | null) {
  current = next
  for (const l of listeners) l()
}

/** Resposta do pile_look: só vale se a janela daquele monte ainda está aberta */
export function receivePileCards(msg: { pile: string; cards?: TableCard[] }) {
  if (current?.mode === 'view' && current.pile === msg.pile) setPileWindow({ ...current, cards: msg.cards ?? [] })
}

export const usePileWindow = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
