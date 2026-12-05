/*
 * Instalar o app na tela inicial. O Chrome (Android e computador) avisa uma vez, logo ao abrir a
 * página, que dá para instalar (beforeinstallprompt): guardamos o aviso para o botão "Instalar".
 * No iPhone não existe esse aviso: a pessoa usa Compartilhar → Adicionar à Tela de Início.
 */
import { useSyncExternalStore } from 'react'

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let pending: InstallEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    pending = e as InstallEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    pending = null
    installed = true
    emit()
  })
}

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export type InstallState = 'installed' | 'prompt' | 'ios' | 'unavailable'

function state(): InstallState {
  if (installed || standalone()) return 'installed'
  if (pending) return 'prompt'
  if (isIos()) return 'ios'
  return 'unavailable'
}

export function useInstall(): { state: InstallState; install: () => Promise<void> } {
  const current = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    state,
  )
  return {
    state: current,
    install: async () => {
      const e = pending
      if (!e) return
      await e.prompt()
      const choice = await e.userChoice.catch(() => null)
      pending = null
      if (choice?.outcome === 'accepted') installed = true
      emit()
    },
  }
}
