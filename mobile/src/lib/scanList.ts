/*
 * Lista das cartas escaneadas (igual à do scanner do site): fica guardada no aparelho até ir para a
 * coleção ou para um deck, então nada se perde se o app fechar no meio. A mesma carta (edição +
 * foil) soma na quantidade; a mais recente fica em cima.
 */
import { useSyncExternalStore } from 'react'
import type { ScanCard } from '@site/scan/scryfall'
import { readJSON, writeJSON } from '@site/storage'
import type { CollectionTotals } from '@site/types'
import { api } from './api'

export type ScanItem = { key: string; card: ScanCard; qty: number; foil: boolean; at: number }

const KEY = 'upkeeper-mobile:scans'
let items: ScanItem[] = readJSON<ScanItem[]>(KEY, [])
const subs = new Set<() => void>()

function set(next: ScanItem[]) {
  items = next
  writeJSON(KEY, items)
  subs.forEach((fn) => fn())
}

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
  /** Troca a edição ou o foil de uma linha (junta com a linha igual, se houver) */
  change(key: string, card: ScanCard, foil: boolean) {
    const old = items.find((i) => i.key === key)
    if (!old) return
    const f = foilFor(card, foil)
    const nextKey = keyOf(card, f)
    if (nextKey === key) return set(items.map((i) => (i.key === key ? { ...i, card } : i)))
    const twin = items.find((i) => i.key === nextKey)
    const merged: ScanItem = { ...old, key: nextKey, card, foil: f, qty: old.qty + (twin?.qty ?? 0) }
    set(items.filter((i) => i.key !== nextKey).map((i) => (i.key === key ? merged : i)))
  },
  clear() {
    set([])
  },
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
  const rows = list.map((i) => ({ quantity: i.qty, name: i.card.name, set: i.card.set, number: i.card.number, scryfall_id: i.card.id, foil: i.foil }))
  let added = 0
  const missing: string[] = []
  let totals: CollectionTotals | null = null
  for (let i = 0; i < rows.length; i += 400) {
    const res = await api.importCollection(rows.slice(i, i + 400))
    added += res.added
    missing.push(...res.missing)
    totals = res.totals
  }
  return { added, missing, totals }
}
