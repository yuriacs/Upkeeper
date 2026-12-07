/*
 * Regras oficiais das cartas (rulings do Scryfall: esclarecimentos da Wizards e do Gatherer), para
 * tirar dúvida de regra sem sair da mesa ou do deckbuilder. A janela abre por `openRulings` (tecla Q
 * sobre a carta, ou pelo menu dela) e fica num lugar só da página (RulingsDialog). O Scryfall só tem
 * as regras em inglês.
 */
import { useSyncExternalStore } from 'react'

export type Ruling = { date: string; text: string; source: 'wotc' | 'scryfall' }

// ---- carta com a janela aberta ----------------------------------------------------------------

let open: string | null = null
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Abre a janela de regras da carta (pelo nome; fichas e cartas viradas para baixo não têm) */
export function openRulings(name: string | null | undefined) {
  open = name ? name : null
  listeners.forEach((fn) => fn())
}
export const closeRulings = () => openRulings(null)
export const useRulingsOpen = () => useSyncExternalStore(subscribe, () => open, () => null)

// ---- busca no Scryfall ------------------------------------------------------------------------

type ScryRuling = { published_at: string; comment: string; source: string }

/** Regras guardadas por nome (as da mesma carta não são pedidas de novo) */
const cache = new Map<string, Promise<Ruling[]>>()

/** Nome da frente: "Fire // Ice" e "Delver of Secrets // Insectile Aberration" acham a carta toda */
const front = (name: string) => name.split(' // ')[0].trim()

async function load(name: string): Promise<Ruling[]> {
  const r = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(front(name))}`, {
    headers: { Accept: 'application/json' },
  })
  if (r.status === 404) return [] // carta que o Scryfall não conhece (ficha feita no site...)
  if (!r.ok) throw new Error(`Scryfall ${r.status}`)
  const card: { rulings_uri?: string } = await r.json()
  if (!card.rulings_uri) return []
  const rr = await fetch(card.rulings_uri, { headers: { Accept: 'application/json' } })
  if (!rr.ok) throw new Error(`Scryfall ${rr.status}`)
  const data: ScryRuling[] = ((await rr.json()) as { data?: ScryRuling[] }).data ?? []
  return data
    .map((d) => ({ date: d.published_at, text: d.comment, source: d.source === 'wotc' ? 'wotc' : 'scryfall' }) as Ruling)
    .sort((a, b) => b.date.localeCompare(a.date))
}

/** Regras da carta, da mais nova para a mais antiga ([] quando não tem nenhuma) */
export function fetchRulings(name: string): Promise<Ruling[]> {
  const key = front(name).toLowerCase()
  let p = cache.get(key)
  if (!p) {
    p = load(name)
    // Falhou (rede, Scryfall fora): na próxima vez tenta de novo
    p.catch(() => cache.delete(key))
    cache.set(key, p)
  }
  return p
}
