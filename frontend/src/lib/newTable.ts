import type { TableDeck } from '../hooks/useTableSocket'

/** Código de uma mesa nova: 6 letras e números, sem os que se confundem (0/O, 1/I) */
export const randomTableCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('')

/*
 * "Jogar com este deck": o deck escolhido fora da mesa espera aqui até você sentar, e a mesa o
 * carrega uma vez só (TablePage). Fica só nesta aba.
 */
type DeckRef = Pick<TableDeck, 'kind' | 'ref'>
const DECK_KEY = (code: string) => `precon-draft:table-deck:${code.toUpperCase()}`

export function saveTableDeck(code: string, deck: DeckRef) {
  try {
    sessionStorage.setItem(DECK_KEY(code), JSON.stringify(deck))
  } catch {
    /* sem armazenamento: a pessoa escolhe o deck na mesa */
  }
}

/** Entrega o deck guardado e já o esquece, para recarregar a página não trocar o deck de novo */
export function takeTableDeck(code: string): DeckRef | null {
  try {
    const raw = sessionStorage.getItem(DECK_KEY(code))
    sessionStorage.removeItem(DECK_KEY(code))
    return raw ? (JSON.parse(raw) as DeckRef) : null
  } catch {
    return null
  }
}
