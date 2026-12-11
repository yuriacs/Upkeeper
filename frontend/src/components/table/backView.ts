/*
 * Espiar a outra face de uma carta de duas faces só para você (L na mão, Shift+L no campo, ou o
 * menu da carta): não vai para o servidor e ninguém mais vê. Na mão, ao jogar a carta ela entra
 * pela frente; no campo, a carta continua do mesmo lado para os outros (o L sem Shift vira de
 * verdade, para todos).
 */
import { useSyncExternalStore } from 'react'

const shown = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Chave da espiada: na mão é o id; no campo leva também o lado em que a carta está, então virar a
 * carta de verdade (ou ela sair e voltar pela frente) desfaz a espiada.
 */
export const peekKey = (id: string, zone: string, flipped?: boolean) =>
  zone === 'battlefield' ? `f:${id}:${flipped ? 1 : 0}` : id

/** Mostra a outra face (ou volta) */
export function toggleBackView(key: string) {
  if (!shown.delete(key)) shown.add(key)
  emit()
}

/** Esquece a espiada de uma carta (a carta do campo saiu da tela) */
export function clearBackView(key: string) {
  if (shown.delete(key)) emit()
}

/** Esquece as cartas que saíram da mão: se voltarem, voltam pela frente (as do campo ficam) */
export function keepBackView(ids: string[]) {
  const keep = new Set(ids)
  let changed = false
  for (const key of [...shown]) {
    if (!key.startsWith('f:') && !keep.has(key)) {
      shown.delete(key)
      changed = true
    }
  }
  if (changed) emit()
}

/** A carta está mostrando a outra face só para você agora */
export const useBackView = (key: string | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => !!key && shown.has(key),
    () => false,
  )
