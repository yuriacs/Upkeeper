/*
 * Rascunho de deck no aparelho (as mesmas funções do deckbuilder do site) e as cartas escaneadas
 * indo para um deck: entram no rascunho e a pessoa confere e salva no editor.
 */
import {
  fetchMaybe,
  fromSavedDeck,
  loadDraft,
  readDecklistText,
  saveDraft,
  type BuilderDeck,
  type DeckEntry,
} from '@site/deckbuilder'
import { api } from './api'
import type { ScanItem } from './scanList'

export const emptyDeck = (): BuilderDeck => ({ name: '', commanders: [], cards: [], maybe: [] })

/** O deck salvo no servidor, com o maybeboard (que só existe no texto salvo) */
export async function savedDeck(id: string): Promise<BuilderDeck> {
  const saved = await api.myDeck(id)
  const deck = fromSavedDeck(saved)
  const maybe = readDecklistText(saved.decklist_text ?? '').maybe
  if (maybe.length) {
    // O que não carregar continua como texto (maybeText) e volta igual ao salvar
    const loaded = await fetchMaybe(maybe)
    deck.maybe = loaded.maybe
    deck.maybeText = loaded.maybeText.length ? loaded.maybeText : undefined
  }
  return deck
}

/** Para editar: o rascunho, se houver; senão o salvo (ou vazio, para deck novo) */
export async function openDeck(id: string | null): Promise<{ deck: BuilderDeck; draft: boolean }> {
  const draft = loadDraft(id ?? undefined)
  if (draft) return { deck: draft, draft: true }
  if (!id) return { deck: emptyDeck(), draft: false }
  return { deck: await savedDeck(id), draft: false }
}

/** Soma cartas no deck: a mesma carta (pelo nome) aumenta a quantidade; comandante não repete */
export function mergeCards(deck: BuilderDeck, items: { card: DeckEntry['card']; qty: number }[]): BuilderDeck {
  const cards: DeckEntry[] = [...deck.cards]
  for (const it of items) {
    if (deck.commanders.some((c) => c.name === it.card.name)) continue
    const i = cards.findIndex((e) => e.card.name === it.card.name)
    if (i >= 0) cards[i] = { ...cards[i], qty: cards[i].qty + it.qty }
    else cards.push({ card: it.card, qty: it.qty })
  }
  return { ...deck, cards }
}

/** Põe as cartas escaneadas no rascunho do deck ("new" = deck novo) */
export async function addToDeckDraft(id: string, items: ScanItem[]) {
  const key = id === 'new' ? null : id
  const { deck } = await openDeck(key)
  saveDraft(mergeCards(deck, items), key ?? undefined)
}
