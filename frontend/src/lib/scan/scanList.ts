/*
 * Lista das cartas escaneadas (como a "pilha" do ManaBox): fica no navegador até ir para a coleção
 * ou para um deck, então nada se perde se o app fechar no meio. A mesma carta (edição + foil) soma
 * na quantidade; a mais recente fica em cima.
 */
import { useSyncExternalStore } from 'react'
import { api } from '../api'
import { readJSON, writeJSON } from '../storage'
import type { CollectionTotals } from '../types'
import type { ScanCard } from './scryfall'

export type ScanItem = { key: string; card: ScanCard; qty: number; foil: boolean; at: number }

const KEY = 'upkeeper-app:scans'
let items: ScanItem[] = readJSON<ScanItem[]>(KEY, [])
const subs = new Set<() => void>()

function set(next: ScanItem[]) {
  items = next
  writeJSON(KEY, items)
  subs.forEach((fn) => fn())
}

// Outra aba do app mexeu na lista
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    items = readJSON<ScanItem[]>(KEY, [])
    subs.forEach((fn) => fn())
  })

const keyOf = (card: ScanCard, foil: boolean) => `${card.id}:${foil ? 'f' : 'n'}`
/** Foil só se a edição existe em foil (ou etched); a que só existe em foil é sempre foil */
const foilFor = (card: ScanCard, foil: boolean) =>
  card.finishes.includes('nonfoil') ? foil && card.finishes.some((f) => f !== 'nonfoil') : true

export const scanList = {
  get: () => items,
  subscribe(fn: () => void) {
    subs.add(fn)
    return () => void subs.delete(fn)
  },
  /** Mais uma cópia (devolve a linha que ficou em cima) */
  add(card: ScanCard, foil: boolean, qty = 1): ScanItem {
    const f = foilFor(card, foil)
    const key = keyOf(card, f)
    const old = items.find((i) => i.key === key)
    const item: ScanItem = old ? { ...old, qty: old.qty + qty, at: Date.now() } : { key, card, qty, foil: f, at: Date.now() }
    set([item, ...items.filter((i) => i.key !== key)])
    return item
  },
  setQty(key: string, qty: number) {
    set(qty <= 0 ? items.filter((i) => i.key !== key) : items.map((i) => (i.key === key ? { ...i, qty } : i)))
  },
  remove(key: string) {
    set(items.filter((i) => i.key !== key))
  },
  /** Troca a edição ou o foil de uma linha (junta com a linha igual, se já houver); devolve a chave nova */
  change(key: string, card: ScanCard, foil: boolean): string {
    const old = items.find((i) => i.key === key)
    if (!old) return key
    const f = foilFor(card, foil)
    const nextKey = keyOf(card, f)
    if (nextKey === key) {
      set(items.map((i) => (i.key === key ? { ...i, card } : i)))
      return key
    }
    const twin = items.find((i) => i.key === nextKey)
    const merged: ScanItem = { ...old, key: nextKey, card, foil: f, qty: old.qty + (twin?.qty ?? 0) }
    set(items.filter((i) => i.key !== nextKey).map((i) => (i.key === key ? merged : i)))
    return nextKey
  },
  clear() {
    set([])
  },
  /** Desfaz uma limpeza */
  restore(list: ScanItem[]) {
    set(list)
  },
}

export function useScanList(): ScanItem[] {
  return useSyncExternalStore(scanList.subscribe, scanList.get)
}

export const copies = (list: ScanItem[]) => list.reduce((n, i) => n + i.qty, 0)

/** Manda a lista para a coleção (a importação do site, em lotes de 400 linhas) */
export async function saveToCollection(list: ScanItem[]): Promise<{ added: number; missing: string[]; totals: CollectionTotals | null }> {
  const rows = list.map((i) => ({
    quantity: i.qty,
    name: i.card.name,
    set: i.card.set,
    number: i.card.number,
    scryfall_id: i.card.id,
    foil: i.foil,
  }))
  let added = 0
  const missing: string[] = []
  let totals: CollectionTotals | null = null
  for (let i = 0; i < rows.length; i += 400) {
    const res = await api.importCollection(rows.slice(i, i + 400), false)
    added += res.added
    missing.push(...res.missing)
    totals = res.totals
  }
  return { added, missing, totals }
}
