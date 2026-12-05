/* Preferências do scanner, guardadas no navegador */
import { useCallback, useSyncExternalStore } from 'react'
import { readJSON, writeJSON } from '../lib/storage'

export type ScanPrefs = {
  /** Idioma das cartas: "auto" usa o impresso no rodapé da carta */
  lang: 'auto' | 'en' | 'pt'
  /** Coleção travada (código do Scryfall); vazio = qualquer */
  setLock: string
  /** As próximas cartas entram como foil */
  foil: boolean
  sound: boolean
  vibrate: boolean
  /** Câmera escolhida (celulares com várias lentes); vazio = a traseira padrão */
  camera: string
}

const KEY = 'upkeeper-app:scan-prefs'
const DEFAULTS: ScanPrefs = { lang: 'auto', setLock: '', foil: false, sound: true, vibrate: true, camera: '' }

let prefs: ScanPrefs = { ...DEFAULTS, ...readJSON<Partial<ScanPrefs>>(KEY, {}) }
const subs = new Set<() => void>()

export function useScanPrefs(): [ScanPrefs, (patch: Partial<ScanPrefs>) => void] {
  const value = useSyncExternalStore(
    (fn) => {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    () => prefs,
  )
  const update = useCallback((patch: Partial<ScanPrefs>) => {
    prefs = { ...prefs, ...patch }
    writeJSON(KEY, prefs)
    subs.forEach((fn) => fn())
  }, [])
  return [value, update]
}
