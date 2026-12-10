/*
 * Retrospectiva do ano (/recap): os tipos do que o servidor manda (accounts/recap.py) e o que as
 * telas e as imagens de compartilhar usam em comum (nomes das combinações de cores, datas, horas).
 */

export const FIRST_RECAP_YEAR = 2026

export type RecapCard = { name: string; art: string; image: string }

export type RecapPerson = { username: string; avatar: string | null; public: boolean; games: number }

export type Dice = { rolls: number; d20: number; nat20: number; nat1: number; coins: number; heads: number }

export type Recap = {
  year: number
  /** Ano em andamento: os números vão até este dia (AAAA-MM-DD); ano fechado: null */
  until: string | null
  user: { username: string; avatar: string | null; joined: string; founder: boolean; supporter: boolean; title: string; frame: string | boolean }
  games: number
  wins: number
  win_rate: number
  seconds: number
  days: number
  first_game: string | null
  opponents: number
  busiest_month: { month: number; games: number } | null
  commanders: (RecapCard & { games: number; wins: number; colors: string })[]
  commander_count: number
  colors: Record<string, number>
  identity: string | null
  partner: RecapPerson | null
  nemesis: RecapPerson | null
  victim: RecapPerson | null
  fastest_win: { turns: number; date: string; commander: RecapCard | null } | null
  longest_game: { turns: number; date: string } | null
  longest_minutes: { minutes: number; date: string } | null
  streak: number
  cards: { played: number; distinct: number; top: (RecapCard & { times: number })[] }
  commander_casts: number
  tokens: number
  dice: Dice
  comeback: { life: number; date: string; commander: RecapCard | null } | null
  achievements: string[]
  tournaments: { played: number; won: number }
  decks_built: number
  friends: number
}

export type SiteRecap = {
  year: number
  until: string | null
  games: number
  players: number
  new_players: number
  seconds: number
  tournaments: number
  decks_built: number
  commanders: (RecapCard & { games: number; wins: number })[]
  precons: { name: string; slug: string; art: string; games: number; wins: number }[]
  colors: Record<string, number>
  longest_game: number | null
  fastest_win: number | null
  cards: { played: number; top: (RecapCard & { times: number })[] }
  dice: Dice
  busiest_month: { month: number; games: number } | null
}

/** O ano em destaque (aviso na página inicial e no menu): em dezembro o que está acabando, em janeiro o que acabou */
export function featuredRecapYear(now = new Date()): number | null {
  const year = now.getFullYear()
  if (now.getMonth() === 11) return year
  if (now.getMonth() === 0 && year - 1 >= FIRST_RECAP_YEAR) return year - 1
  return null
}

/** O ano que /recap abre sem ano no endereço: o em destaque ou, fora da época, o último que fechou */
export function defaultRecapYear(now = new Date()): number {
  return featuredRecapYear(now) ?? Math.max(FIRST_RECAP_YEAR, now.getFullYear() - 1)
}

export const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G', 'C'] as const

/**
 * Cor de cada mana (barra das cores). Branco, preto e incolor são cores sem saturação por natureza,
 * então a barra nunca depende só da cor: cada parte vem com o símbolo de mana e o nome na legenda.
 * Os tons foram escolhidos para vizinhos na ordem WUBRG se distinguirem também com daltonismo.
 */
export const MANA_HEX: Record<string, string> = {
  W: '#efe3b4',
  U: '#4a95e6',
  B: '#6b6466',
  R: '#d04a30',
  G: '#3fae66',
  C: '#cfc8bd',
}

/** Texto escuro ou claro em cima da cor (o que tiver mais contraste) */
export function inkOn(hex: string): string {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5)
  return luminance > 0.18 ? '#09090b' : '#ffffff'
}

/**
 * Nome da combinação de cores (identidade na ordem WUBRG). Guildas, fragmentos e clãs ficam com o
 * nome de Magic (sem tradução); mono e cinco cores passam pelo t() de quem chama.
 */
export const IDENTITY_NAMES: Record<string, string> = {
  W: 'Mono-white',
  U: 'Mono-blue',
  B: 'Mono-black',
  R: 'Mono-red',
  G: 'Mono-green',
  C: 'Colorless',
  WU: 'Azorius',
  UB: 'Dimir',
  BR: 'Rakdos',
  RG: 'Gruul',
  WG: 'Selesnya',
  WB: 'Orzhov',
  UR: 'Izzet',
  BG: 'Golgari',
  WR: 'Boros',
  UG: 'Simic',
  WUB: 'Esper',
  UBR: 'Grixis',
  BRG: 'Jund',
  WRG: 'Naya',
  WUG: 'Bant',
  WBG: 'Abzan',
  WUR: 'Jeskai',
  UBG: 'Sultai',
  WBR: 'Mardu',
  URG: 'Temur',
  UBRG: 'Glint-Eye',
  WBRG: 'Dune-Brood',
  WURG: 'Ink-Treader',
  WUBG: 'Witch-Maw',
  WUBR: 'Yore-Tiller',
  WUBRG: 'Five colors',
}

/** Nome da combinação para mostrar: mono, incolor e cinco cores traduzidos; guildas e clãs como em Magic */
export function identityName(identity: string, t: (s: string) => string): string {
  const name = IDENTITY_NAMES[identity] ?? identity
  return identity.length === 1 || identity === 'WUBRG' ? t(name) : name
}

/** Data AAAA-MM-DD como data local (sem o fuso empurrar para o dia anterior) */
export const dateOf = (iso: string) => new Date(`${iso}T12:00:00`)

export function formatDay(iso: string, locale: string): string {
  return dateOf(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long' })
}

export function monthName(month: number, locale: string): string {
  return new Date(2026, month - 1, 15).toLocaleDateString(locale, { month: 'long' })
}

/** Horas inteiras (arredondadas), ou minutos abaixo de uma hora */
export function hoursOf(seconds: number): { value: number; unit: 'hours' | 'minutes' } {
  return seconds >= 3600 ? { value: Math.round(seconds / 3600), unit: 'hours' } : { value: Math.round(seconds / 60), unit: 'minutes' }
}

export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)
