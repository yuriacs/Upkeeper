/**
 * Reações na mesa: um sticker do Upkeeper ou um emoji, para a mesa toda ou em cima de uma carta do
 * campo. Como a caneta (lib/tableInk.ts), não fazem parte da mesa: vão direto pelo WebSocket (tipo
 * "react", tables/consumers.py), aparecem para quem está conectado e somem sozinhas.
 */
import { useSyncExternalStore } from 'react'
import type { Reaction } from '../hooks/useTableSocket'

/** Os stickers (frontend/public/img/stickers/<nome>.webp), na ordem do seletor */
export const STICKERS = [
  'happy',
  'celebrate',
  'trophy',
  'smug',
  'thinking',
  'wait',
  'surprised',
  'oops',
  'you',
  'sad',
  'angry',
  'sleepy',
  'laughing',
  'love',
  'nervous',
  'panicked',
  'deadpan',
  'suspicious',
  'scheming',
  'shy',
] as const
/** Os mesmos emojis que o servidor aceita (REACT_EMOJI) */
export const REACT_EMOJI = ['👍', '👏', '😂', '😮', '😱', '😭', '😡', '🤔', '🔥', '💀', '❤️', '🎉', '👀', '🙏', '🤝', '⚔️']
/** Quanto tempo a reação fica na tela (ms) */
export const REACTION_MS = 2800

export const stickerUrl = (name: string) => `/img/stickers/${name}.webp`

/** Nome de cada sticker (vai no balão e para leitores de tela) */
export const stickerLabel = (t: (s: string) => string, name: string) =>
  ({
    happy: t('Happy'),
    celebrate: t('Celebrating'),
    trophy: t('Trophy'),
    smug: t('Smug'),
    thinking: t('Thinking'),
    wait: t('Hurry up'),
    surprised: t('Surprised'),
    oops: t('Oops'),
    you: t('You!'),
    sad: t('Sad'),
    angry: t('Angry'),
    sleepy: t('Sleepy'),
    laughing: t('Laughing'),
    love: t('In love'),
    nervous: t('Nervous'),
    panicked: t('Panicking'),
    deadpan: t('Whatever…'),
    suspicious: t('Suspicious'),
    scheming: t('Scheming'),
    shy: t('Shy'),
  })[name] ?? name

export type ShownReaction = Reaction & { key: number }

let shown: ShownReaction[] = []
let next = 0
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Reação que chegou do servidor (de qualquer jogador, inclusive você) */
export function receiveReaction(msg: Partial<Reaction>) {
  if (typeof msg.by !== 'number' || typeof msg.seat !== 'number' || (!msg.sticker && !msg.emoji)) return
  const key = ++next
  // Até 12 de uma vez na tela: as mais velhas saem primeiro
  shown = [
    ...shown.slice(-11),
    {
      by: msg.by,
      seat: msg.seat,
      sticker: msg.sticker,
      emoji: msg.emoji,
      card: typeof msg.card === 'string' ? msg.card : null,
      at: Date.now(),
      key,
    },
  ]
  emit()
  setTimeout(() => {
    shown = shown.filter((r) => r.key !== key)
    emit()
  }, REACTION_MS)
}

export function useReactions(): ShownReaction[] {
  return useSyncExternalStore(subscribe, () => shown)
}
