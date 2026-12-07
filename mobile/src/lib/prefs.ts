/** Ajustes do scanner, guardados no aparelho */
import { useSyncExternalStore } from 'react'
import { readJSON, writeJSON } from '@site/storage'

export type ScanPrefs = {
  /** Idioma das cartas: "auto" usa o impresso no rodapé */
  lang: 'auto' | 'en' | 'pt'
  /** Coleção travada (código do Scryfall), para escanear uma coleção inteira */
  setLock: string
  vibrate: boolean
  foil: boolean
}

const KEY = 'upkeeper-mobile:scan-prefs'
const DEFAULTS: ScanPrefs = { lang: 'auto', setLock: '', vibrate: true, foil: false }

let prefs: ScanPrefs = { ...DEFAULTS, ...readJSON<Partial<ScanPrefs>>(KEY, {}) }
const subs = new Set<() => void>()

export function setPrefs(patch: Partial<ScanPrefs>) {
  prefs = { ...prefs, ...patch }
  writeJSON(KEY, prefs)
  subs.forEach((fn) => fn())
}

export function usePrefs(): ScanPrefs {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    () => prefs,
  )
}
