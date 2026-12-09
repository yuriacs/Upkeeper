/*
 * Os sons do soundboard tocando neste navegador (os da mesa e as prévias). Como um som pode durar
 * minutos, quem muta ou aperta parar corta também os que já estão tocando, só para si.
 */
import { useSyncExternalStore } from 'react'
import { apiUrl } from './api'

const cache = new Map<string, HTMLAudioElement>()
const playing = new Set<HTMLAudioElement>()
const listeners = new Set<() => void>()
let count = 0

const clampVolume = (v: number) => Math.max(0, Math.min(1, v))

function changed() {
  count = playing.size
  listeners.forEach((l) => l())
}

/** Toca um som do soundboard aqui (o mudo e o volume deste navegador ficam por conta de quem chama) */
export function playClip(url: string, volume: number) {
  try {
    let base = cache.get(url)
    if (!base) {
      base = new Audio(apiUrl(url))
      base.preload = 'auto'
      cache.set(url, base)
    }
    // Uma cópia por toque: o mesmo som pode tocar por cima dele mesmo
    const a = base.cloneNode(true) as HTMLAudioElement
    a.volume = clampVolume(volume)
    const done = () => {
      if (playing.delete(a)) changed()
    }
    a.addEventListener('ended', done)
    a.addEventListener('pause', done)
    a.addEventListener('error', done)
    playing.add(a)
    changed()
    void a.play().catch(done)
  } catch {
    /* navegador sem áudio */
  }
}

/** Para tudo o que está tocando (só aqui) */
export function stopClips() {
  if (!playing.size) return
  const all = [...playing]
  playing.clear()
  all.forEach((a) => a.pause())
  changed()
}

/** O volume novo vale também para o que já está tocando */
export function setClipsVolume(volume: number) {
  for (const a of playing) a.volume = clampVolume(volume)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Quantos sons estão tocando agora */
export const usePlayingClips = () => useSyncExternalStore(subscribe, () => count)
