/*
 * Cartas escaneadas indo para um deck: entram no rascunho do deck (o mesmo rascunho do deckbuilder
 * do site, guardado no navegador) e a pessoa confere e salva no editor.
 */
import { api } from '../lib/api'
import { fetchMaybe, fromSavedDeck, loadDraft, readDecklistText, saveDraft, type BuilderDeck, type DeckEntry } from '../lib/deckbuilder'
import type { ScanItem } from '../lib/scan/scanList'

export const emptyDeck = (): BuilderDeck => ({ name: '', commanders: [], cards: [], maybe: [] })

/** O deck para editar: o rascunho, se houver; senão o salvo (ou um vazio, para deck novo) */
export async function openDeck(id: string | null): Promise<{ deck: BuilderDeck; draft: boolean }> {
  const draft = loadDraft(id ?? undefined)
  if (draft) return { deck: draft, draft: true }
  if (!id) return { deck: emptyDeck(), draft: false }
  const saved = await api.myDeck(id)
  const deck = fromSavedDeck(saved)
  // O maybeboard só existe no texto salvo: vem do Scryfall, para não sumir quando o deck for salvo de novo
  const maybe = readDecklistText(saved.decklist_text ?? '').maybe
  if (maybe.length) {
    // O que não carregar continua como texto (maybeText) e volta igual ao salvar
    const loaded = await fetchMaybe(maybe)
    deck.maybe = loaded.maybe
    deck.maybeText = loaded.maybeText.length ? loaded.maybeText : undefined
  }
  return { deck, draft: false }
}

/** Soma as cartas no deck: a mesma carta (pelo nome) aumenta a quantidade; comandante não repete */
export function mergeCards(deck: BuilderDeck, items: ScanItem[]): BuilderDeck {
  const cards: DeckEntry[] = [...deck.cards]
  for (const it of items) {
    if (deck.commanders.some((c) => c.name === it.card.name)) continue
    const i = cards.findIndex((e) => e.card.name === it.card.name)
    if (i >= 0) cards[i] = { ...cards[i], qty: cards[i].qty + it.qty }
    else cards.push({ card: it.card, qty: it.qty })
  }
  return { ...deck, cards }
}

/** Põe as cartas no rascunho do deck e devolve o endereço do editor */
export async function addToDeckDraft(id: string | null, items: ScanItem[]): Promise<string> {
  const { deck } = await openDeck(id)
  saveDraft(mergeCards(deck, items), id ?? undefined)
  return id ? `/app/decks/${id}` : '/app/decks/new'
}
