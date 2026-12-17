/**
 * As imagens das cartas vêm direto do Scryfall. Quando ele cai (ou a internet de quem joga), a mesa segue
 * funcionando, mas parece quebrada. Aqui se conta quais imagens à vista estão falhando (components/table/
 * CardImg.tsx avisa) para a mesa mostrar um aviso. Uma falha isolada não conta: pode ser só aquela carta.
 */
import { useSyncExternalStore } from 'react'

/** Quantas cartas diferentes precisam falhar, e em quanto tempo, para ser queda e não azar */
const MIN_CARDS = 3
const WINDOW_MS = 120_000
/** Só conta a falha que dura: um tropeço da rede se resolve na primeira nova tentativa */
const SETTLE_MS = 4000
/** Uma imagem voltou: no máximo de quanto em quanto tempo as outras são chamadas a tentar também */
const WAKE_EVERY_MS = 30_000

/** Imagens falhando agora, uma por <img> na tela: a carta e desde quando */
const failing = new Map<symbol, { card: string; since: number }>()
const listeners = new Set<() => void>()
const sleepers = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let lastWake = 0
let down = false
let dismissed = false

const fromScryfall = (url: string) => /^https:\/\/[^/]*\.scryfall\.(io|com)\//.test(url)
/** Mesma carta nos dois tamanhos (e com ou sem parâmetros): conta uma vez */
const cardOf = (url: string) => url.replace('/small/', '/normal/').replace('version=small', 'version=normal').replace(/\?\d+$/, '')

function check() {
  clearTimeout(timer)
  const now = Date.now()
  const since = new Map<string, number>()
  for (const f of failing.values()) since.set(f.card, Math.min(f.since, since.get(f.card) ?? Infinity))
  const times = [...since.values()].sort((a, b) => a - b)
  const settled = times.filter((at) => now - at >= SETTLE_MS)
  // Depois que o aviso aparece, ele fica enquanto houver várias falhando
  const next = down
    ? times.length >= MIN_CARDS
    : settled.some((at, i) => i + 1 >= MIN_CARDS && at - settled[i + 1 - MIN_CARDS] <= WINDOW_MS)
  const waiting = times.find((at) => now - at < SETTLE_MS)
  if (!next && waiting !== undefined) timer = setTimeout(check, waiting + SETTLE_MS - now + 20)
  if (next === down) return
  down = next
  if (!down) dismissed = false
  for (const l of listeners) l()
}

/** Esta imagem está falhando. Devolve a função que desfaz (carregou ou saiu da tela). */
export function imageFailing(url: string): () => void {
  if (!fromScryfall(url)) return () => undefined
  const key = Symbol()
  failing.set(key, { card: cardOf(url), since: Date.now() })
  check()
  return () => {
    failing.delete(key)
    check()
  }
}

/** Uma imagem que falhava carregou: as outras tentam logo, sem esperar a vez delas. */
export function imageRecovered() {
  const now = Date.now()
  if (now - lastWake < WAKE_EVERY_MS) return
  lastWake = now
  for (const wake of [...sleepers]) wake()
}

export function onImageRecovery(wake: () => void): () => void {
  sleepers.add(wake)
  return () => void sleepers.delete(wake)
}

export function dismissImageOutage() {
  dismissed = true
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    listeners.delete(l)
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

/** null: tudo certo (ou aviso fechado); 'offline': a internet de quem joga; 'scryfall': o resto */
export const useImageOutage = (): 'offline' | 'scryfall' | null =>
  useSyncExternalStore(subscribe, () => (!down || dismissed ? null : navigator.onLine ? 'scryfall' : 'offline'))
