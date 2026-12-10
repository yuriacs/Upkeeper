/*
 * Nome e como ganhar cada conquista (sem ícones: o app Android usa este arquivo também).
 * Os ícones ficam em achievements.ts; as regras, no backend (achievements/catalog.py e accounts/profile.py).
 */
import type { AchievementKey } from './types'

type T = (s: string, v?: Record<string, string | number>) => string

export type AchievementText = { name: (t: T) => string; how: (t: T, n: number) => string }

export const ACHIEVEMENT_TEXT: Record<AchievementKey, AchievementText> = {
  first_game: { name: (t) => t('First game'), how: (t) => t('Finish a game') },
  regular: { name: (t) => t('Regular'), how: (t, n) => t('Finish {n} games', { n }) },
  veteran: { name: (t) => t('Veteran'), how: (t, n) => t('Finish {n} games', { n }) },
  first_win: { name: (t) => t('First win'), how: (t) => t('Win a game') },
  champion: { name: (t) => t('Champion'), how: (t, n) => t('Win {n} games', { n }) },
  legend: { name: (t) => t('Legend'), how: (t, n) => t('Win {n} games', { n }) },
  deckbuilders_pride: {
    name: (t) => t('Deckbuilder’s Pride'),
    how: (t) => t('Add your first deck to your deck pool'),
  },
  shuffle_up: { name: (t) => t('Shuffle Up'), how: (t) => t('Make your first deal') },
  architect: { name: (t) => t('Architect'), how: (t, n) => t('Have {n} decks of your own', { n }) },
  collector: { name: (t) => t('Collector'), how: (t, n) => t('Own {n} precons', { n }) },
  explorer: { name: (t) => t('Explorer'), how: (t, n) => t('Play with {n} different commanders', { n }) },
  social: { name: (t) => t('Social'), how: (t, n) => t('Have {n} friends', { n }) },
  first_upkeep: { name: (t) => t('First Upkeep'), how: (t) => t('Play a game to the end for the first time') },
  mulligan_survivor: {
    name: (t) => t('Mulligan Survivor'),
    how: (t) => t('Take a mulligan and still win the game'),
  },
  counter_hoarder: {
    name: (t) => t('Counter Hoarder'),
    how: (t) => t('Have 20 or more counters on a single permanent'),
  },
  snake_eyes: { name: (t) => t('Snake Eyes'), how: (t) => t('Roll a 1 on the d20 three times in a row') },
  marathon: { name: (t) => t('Marathon'), how: (t) => t('Play a game that lasts more than 2 hours') },
  speedrun: { name: (t) => t('Speedrun'), how: (t) => t('Win before your 6th turn') },
  comeback_kid: { name: (t) => t('Comeback Kid'), how: (t) => t('Win after dropping to 5 life or less') },
  color_pie: {
    name: (t) => t('Color Pie'),
    how: (t) => t('Win with mono-colored commanders of all 5 colors'),
  },
  wubrg: { name: () => 'WUBRG', how: (t) => t('Win with a five-color commander') },
  not_my_deck: { name: (t) => t('Not My Deck'), how: (t) => t('Win with another player’s deck') },
  stolen_thunder: {
    name: (t) => t('Stolen Thunder'),
    how: (t) => t('Beat the owner of the deck you are playing'),
  },
  playgroup: { name: (t) => t('Playgroup'), how: (t, n) => t('Play {n} games with the same 3 people', { n }) },
  open_table: { name: (t) => t('Open Table'), how: (t, n) => t('Play with {n} different people', { n }) },
  host: { name: (t) => t('Host'), how: (t, n) => t('Open {n} tables or deal rooms', { n }) },
  upkeeper: { name: (t) => t('Upkeeper'), how: (t, n) => t('Draw a card on your own turn in {n} turns', { n }) },
  timmy: { name: (t) => t('Timmy Moment'), how: (t) => t('Have 10 or more creatures on the battlefield at once') },
  library_empty: { name: (t) => t('Library Empty'), how: (t) => t('Run out of cards to draw') },
  voyeur: { name: (t) => t('Voyeur'), how: (t, n) => t('Spend {n} hours watching tables as a spectator', { n }) },
}

/** Nome da conquista pela chave (chave desconhecida, de uma versão nova do servidor: a própria chave) */
export const achievementName = (t: T, key: string): string =>
  key in ACHIEVEMENT_TEXT ? ACHIEVEMENT_TEXT[key as AchievementKey].name(t) : key
