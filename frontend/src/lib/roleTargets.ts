/*
 * Quantas cartas de cada função um deck de Commander costuma ter, por bracket. Usado pelo gerador de
 * decks e pela linha "funções do deck" do deckbuilder: os dois contam as cartas do mesmo jeito.
 */
import { ROLES, type BuilderDeck, type Role, type RoleMap } from './deckbuilder'

export type RoleKey = 'ramp' | 'draw' | 'removal' | 'board_wipe'
/** Mínimo de cartas de cada função por bracket (contando só as que não são terreno) */
export const ROLE_TARGETS: Record<number, Record<RoleKey, number>> = {
  1: { ramp: 9, draw: 8, removal: 6, board_wipe: 2 },
  2: { ramp: 10, draw: 9, removal: 7, board_wipe: 2 },
  3: { ramp: 10, draw: 10, removal: 8, board_wipe: 2 },
  4: { ramp: 12, draw: 11, removal: 9, board_wipe: 3 },
  5: { ramp: 14, draw: 12, removal: 10, board_wipe: 2 },
}
export const ROLE_ORDER: RoleKey[] = ['ramp', 'draw', 'removal', 'board_wipe']

/** As funções que contam para as metas, pelas tags da carta (uma carta pode contar em mais de uma) */
export function targetRoles(tags: ReadonlySet<string>): Set<RoleKey> {
  const out = new Set<RoleKey>()
  if (tags.has('ramp') || tags.has('fast_mana')) out.add('ramp')
  if (tags.has('draw')) out.add('draw')
  // Como na análise do deck: board wipe conta à parte, não como remoção
  if (tags.has('board_wipe')) out.add('board_wipe')
  else if (tags.has('removal') || tags.has('counterspell')) out.add('removal')
  return out
}

/** Quantas cartas do deck cumprem cada função, sem terrenos; a categoria escolhida à mão também conta */
export function roleCounts(deck: BuilderDeck, roles: RoleMap): Record<RoleKey, number> {
  const out: Record<RoleKey, number> = { ramp: 0, draw: 0, removal: 0, board_wipe: 0 }
  for (const { card, qty, category } of deck.cards) {
    if (/\bLand\b/.test(card.typeLine.split(' // ')[0])) continue
    const tags = new Set(roles[card.oracleId] ?? [])
    if (category && ROLES.includes(category as Role)) tags.add(category)
    for (const r of targetRoles(tags)) out[r] += qty
  }
  return out
}
