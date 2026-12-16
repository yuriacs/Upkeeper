/*
 * Configurações da mesa virtual, no navegador (localStorage) e na conta (lib/accountSettings.ts). Qualquer componente lê com
 * useTableSettings() e redesenha quando algo muda na janela de configurações.
 */
import { useSyncExternalStore } from 'react'
import { accountSettingsChanged, onAccountSettings, SETTING_KEYS } from './accountSettings'
import { readJSON, writeJSON } from './storage'

export type PreviewSide = 'auto' | 'left' | 'right'

export type TableSettings = {
  /** Tamanho das cartas no campo (1 = padrão) */
  boardScale: number
  /** Tamanho das cartas na mão */
  handScale: number
  /** Carta ampliada ao passar o mouse */
  previewEnabled: boolean
  previewWidth: number
  previewSide: PreviewSide
  /** Nome original e texto oficial (Oracle) da carta embaixo da carta ampliada */
  previewText: boolean
  /** Espera antes de ampliar (ms): evita a carta grande piscando ao passar o mouse pelo campo */
  previewDelay: number
  /** Ao receber o turno, desvirar tudo e comprar sem perguntar */
  autoUntap: boolean
  /** Lembretes de gatilho (manutenção, combate, etapa final) das cartas que você controla */
  triggerReminders: boolean
  /** Menos movimento: sem tremer/girar cartas e sem animações de entrada */
  reduceMotion: boolean
  /** Símbolos (voar, toque mortífero...) ao lado das cartas */
  showSymbols: boolean
  /** Nome do jogador em marca d'água no fundo de cada campo */
  showBoardNames: boolean
  /** Fundo do campo que os apoiadores escolhem (imagem enviada por eles) */
  showPlaymats: boolean
  /** Quadro da mana em aberto (por cor) no campo de cada jogador */
  manaCounter: boolean
  /** Mão e zonas compactas (como no untap.in): só o topo das cartas; a carta sobe ao passar o mouse */
  compactHand: boolean
  /** Mão em leque: cartas maiores num arco; a carta sob o mouse sobe e endireita (vale no lugar da compacta) */
  handFan: boolean
  /** Auras e equipamentos presos aparecem acima ou abaixo da carta em que estão (só na sua tela) */
  attachSide: 'up' | 'down'
  /** Coluna do chat e dos jogadores: à direita (padrão) ou à esquerda do campo */
  chatSide: 'left' | 'right'
  /** Suas zonas (grimório, cemitério...): à esquerda (padrão) ou à direita da mão */
  zonesSide: 'left' | 'right'
  /** Aba em segundo plano quando chega a sua vez: título piscando, som e notificação (lib/attention.ts) */
  turnAlert: boolean
  /** Soundboard: não tocar aqui os sons que os jogadores mandam (só para você) e o volume deles */
  soundboardMuted: boolean
  soundboardVolume: number
  /** Grade para encaixar as cartas ao soltar no seu campo: 0 desligada, 1 pequena, 2 média, 3 grande */
  gridSnap: 0 | 1 | 2 | 3
  /** Linhas da grade à mostra (desligado: as cartas continuam encaixando, só a grade some) */
  gridVisible: boolean
  /** Custo na carta da mão, as que a sua mana não paga apagadas e o "Pagar o custo" (desligado: como era antes) */
  handCosts: boolean
  /** Turno em que a carta chegou ao campo (ou ao cemitério, exílio) num canto de todas as cartas.
   *  Desligado (padrão): só nas cartas em que você pedir, pelo menu da carta (lib/sinceBadges.ts) */
  showSince: boolean
  /** Stickers e emojis que os jogadores mandam (desligado: não aparecem na sua tela) */
  showReactions: boolean
  /** Ver o mouse dos outros jogadores no campo, com a carta que estão arrastando */
  showCursors: boolean
  /** Deixar os outros verem o seu */
  shareCursor: boolean
}

export const DEFAULT_SETTINGS: TableSettings = {
  boardScale: 0.6, // 62 px: cabe bem mais carta no campo; dá para aumentar nas configurações
  handScale: 1,
  previewEnabled: true,
  previewWidth: 272,
  previewSide: 'auto',
  previewText: true,
  previewDelay: 0,
  autoUntap: false,
  triggerReminders: true,
  reduceMotion: false,
  showSymbols: true,
  showBoardNames: true,
  showPlaymats: true,
  manaCounter: false,
  compactHand: true,
  handFan: false,
  attachSide: 'up',
  chatSide: 'right',
  zonesSide: 'left',
  turnAlert: true,
  soundboardMuted: false,
  soundboardVolume: 0.6,
  gridSnap: 0,
  gridVisible: true,
  handCosts: true,
  showSince: false,
  showReactions: true,
  showCursors: true,
  shareCursor: true,
}

export const BOARD_CARD = { large: 104, small: 60 } as const
export const HAND_CARD = 84

const KEY = SETTING_KEYS.table
const OLD_AUTO_UNTAP = 'precon-draft:table-auto-untap' // versão anterior guardava só isto
/** Sobe quando um padrão muda e o valor salvo antigo (que era só o padrão de antes) deve ser esquecido */
const VERSION = 3

function load(): TableSettings {
  const { v, ...saved } = readJSON<Partial<TableSettings> & { v?: number }>(KEY, {})
  // Versão 1 salvava tudo, inclusive o tamanho padrão de antes (100%): passa a valer o novo padrão
  if ((v ?? 1) < 2 && saved.boardScale === 1) delete saved.boardScale
  // Versão 2 salvava o selo do turno ligado (era o padrão): agora ele começa desligado
  if ((v ?? 1) < 3) delete saved.showSince
  return {
    ...DEFAULT_SETTINGS,
    autoUntap: readJSON<boolean>(OLD_AUTO_UNTAP, false),
    ...saved,
  }
}

const save = () => {
  writeJSON(KEY, { ...current, v: VERSION })
  accountSettingsChanged()
}

let current = load()
const listeners = new Set<() => void>()

onAccountSettings('table', () => {
  current = load()
  listeners.forEach((fn) => fn())
})

export function getTableSettings(): TableSettings {
  return current
}

export function updateTableSettings(patch: Partial<TableSettings>) {
  current = { ...current, ...patch }
  save()
  listeners.forEach((fn) => fn())
}

export function resetTableSettings() {
  current = { ...DEFAULT_SETTINGS }
  save()
  writeJSON(OLD_AUTO_UNTAP, false)
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useTableSettings(): TableSettings {
  return useSyncExternalStore(subscribe, getTableSettings, getTableSettings)
}
