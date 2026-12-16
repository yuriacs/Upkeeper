import {
  Angry,
  ArrowUpToLine,
  ChevronsUp,
  Eye,
  FastForward,
  Feather,
  Flame,
  Footprints,
  Gem,
  HeartCrack,
  HeartPulse,
  Moon,
  Shield,
  ShieldCheck,
  ShieldPlus,
  Skull,
  Star,
  Swords,
  Target,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { createContext, useContext } from 'react'
import { parseSymbol } from '../../lib/mySymbols'
import type { FieldCard, TableAction, TableCard, ZoneName } from '../../hooks/useTableSocket'

export type MenuTarget = {
  card: TableCard | FieldCard
  zone: ZoneName
  tapped?: boolean
  /** Imposto atual, se a carta for um comandante */
  tax?: number
  x: number
  y: number
  /** Abre já com o campo da nota aberto (atalho N) */
  sub?: 'note'
}

export type HoverTarget = { card: TableCard; zone: ZoneName; mine: boolean; tapped: boolean }

/**
 * Escolhendo o alvo de uma seta ("Mirar…"), a carta onde prender ("Prender em…") ou o alvo de um
 * atalho de carta ("Destruir a criatura alvo", dano num jogador)
 */
export type PickMode = 'target' | 'attach' | 'act'

/** Marcadores mais comuns no menu da carta (o nome em inglês é o que vai para o servidor) */
export const COUNTER_KINDS = ['+1/+1', '-1/-1', 'Loyalty', 'Charge'] as const

/** Nome do marcador no idioma do jogador (os de nome próprio ficam como vieram) */
export const counterLabel = (t: (s: string) => string, kind: string) =>
  (
    ({
      Loyalty: t('Loyalty'),
      Charge: t('Charge'),
      Tempted: t('Tempted'),
      Energy: t('Energy'),
      Rad: t('Rad'),
      Experience: t('Experience'),
      Speed: t('Speed'),
      Time: t('Time'),
      Silver: t('Silver'),
      Midway: t('Midway'),
    }) as Record<string, string>
  )[kind] ?? kind

/** Símbolos que dá para pôr numa carta do campo (mesma lista do servidor, tables/state.py) */
/** Marcações rápidas (estado na partida) */
export const MARK_KEYS = ['attack', 'block', 'sick', 'target', 'star', 'skull', 'shield', 'flame'] as const
/** Habilidades (lembretes de palavra-chave) */
export const ABILITY_KEYS = [
  'flying',
  'deathtouch',
  'lifelink',
  'trample',
  'vigilance',
  'first_strike',
  'double_strike',
  'haste',
  'hexproof',
  'indestructible',
  'menace',
  'reach',
] as const

/** Desenho de cada símbolo que dá para pôr numa carta (a chave é a que vai para o servidor) */
export const SYMBOL_ICONS: Record<string, LucideIcon> = {
  attack: Swords,
  block: Shield,
  sick: Moon,
  target: Target,
  star: Star,
  skull: HeartCrack,
  shield: ShieldCheck,
  flame: Flame,
  flying: Feather,
  deathtouch: Skull,
  lifelink: HeartPulse,
  trample: Footprints,
  vigilance: Eye,
  first_strike: Zap,
  double_strike: ChevronsUp,
  haste: FastForward,
  hexproof: ShieldPlus,
  indestructible: Gem,
  menace: Angry,
  reach: ArrowUpToLine,
}

export const symbolLabel = (t: (s: string) => string, key: string) =>
  parseSymbol(key)?.name ??
  ({
    attack: t('Attacking'),
    block: t('Blocking'),
    sick: t('Summoning sick'),
    target: t('Targeted'),
    star: t('Important'),
    skull: t('Dies'),
    shield: t('Protected'),
    flame: t('Damage'),
    flying: t('Flying'),
    deathtouch: t('Deathtouch'),
    lifelink: t('Lifelink'),
    trample: t('Trample'),
    vigilance: t('Vigilance'),
    first_strike: t('First strike'),
    double_strike: t('Double strike'),
    haste: t('Haste'),
    hexproof: t('Hexproof'),
    indestructible: t('Indestructible'),
    menace: t('Menace'),
    reach: t('Reach'),
  })[key] ?? key

// Só a carta do campo tem posição (as do cemitério e do exílio também podem ter marcadores)
export const isField = (c: TableCard | FieldCard): c is FieldCard => 'x' in c

type Ctx = {
  send: (a: TableAction) => void
  you: number
  /** Jogadores sentados (para "Dar o controle") */
  /** Sleeve: cor do verso das cartas do jogador (apoiador; lib/sleeves.ts) */
  players: { id: number; name: string; seat: number; sleeve?: string; sleeve_image?: string; foil?: boolean }[]
  /** Carta sob o mouse: mostra a prévia ampliada e serve de alvo para os atalhos de teclado */
  preview: (card: TableCard | null, clientX?: number, hover?: HoverTarget) => void
  /**
   * Carta sob o mouse numa janela (cemitério, exílio, grimório): só serve de alvo para os atalhos
   * de teclado (a janela tem a própria carta ampliada)
   */
  hoverKeys: (hover: HoverTarget | null) => void
  openMenu: (m: MenuTarget) => void
  /** Começa a escolher o alvo/hospedeiro de uma carta do campo */
  startPick: (mode: PickMode, card: TableCard) => void
  /** Clique numa carta durante a escolha: usa a carta e devolve true (o clique não faz mais nada) */
  pickCard: (id: string, zone: ZoneName) => boolean
  /** Ctrl/Shift + clique numa carta do campo: entra ou sai da seleção */
  toggleSelect: (id: string) => void
  /** Usa um atalho da carta (o texto dela: buscar terreno, criar fichas...) */
  cardAction: (card: TableCard, index: number) => void
  /** Cartas selecionadas agora (lidas na hora: a lista muda sem redesenhar as cartas) */
  selected: () => string[]
  /** Reação (sticker ou emoji) para a mesa toda (card null) ou em cima de uma carta do campo */
  react: (r: { sticker?: string; emoji?: string; card: string | null }) => void
}
export const TableCtx = createContext<Ctx>({
  send: () => {},
  you: 0,
  players: [],
  preview: () => {},
  hoverKeys: () => {},
  openMenu: () => {},
  startPick: () => {},
  pickCard: () => false,
  toggleSelect: () => {},
  cardAction: () => {},
  selected: () => [],
  react: () => {},
})
export const useTable = () => useContext(TableCtx)

export const CARD_RATIO = 1.4 // altura / largura de uma carta de Magic (63 × 88 mm)
// Arraste das cartas: ver ./drag (pointer events, sem o drag-and-drop nativo)
export { dragInfo } from './drag'

/** Última posição do mouse (o menu aberto por atalho aparece ali) */
export const pointer = { x: 0, y: 0 }

export const zoneLabel = (t: (s: string) => string, z: string) =>
  ({
    library: t('Library'),
    hand: t('Hand'),
    battlefield: t('Battlefield'),
    graveyard: t('Graveyard'),
    exile: t('Exile'),
    command: t('Command zone'),
    facedown: t('Facedown pile'),
    revealed: t('Revealed cards'),
    pile: t('Pile'),
  })[z] ?? z

/** Força/resistência que a carta mostra no campo (já com os marcadores +1/+1 e -1/-1), ou null. */
export function shownStats(card: FieldCard): { p: number; t: number } | null {
  if (!card.stats) return null
  const mod = (card.counters['+1/+1'] ?? 0) - (card.counters['-1/-1'] ?? 0)
  return { p: card.stats.p + mod, t: card.stats.t + mod }
}

/** Cores das duplas (Two-Headed Giant) */
export const TEAM_CHIP = ['bg-sky-500/80 text-ink', 'bg-rose-500/80 text-ink']
