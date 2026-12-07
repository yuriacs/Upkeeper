/*
 * Proxies para imprimir: as cartas do deck em tamanho real (63 × 88 mm), 9 por folha, numa janela
 * pronta para imprimir ou salvar em PDF ("Salvar como PDF" na janela de impressão do navegador).
 * Tudo no navegador: as imagens vêm direto do Scryfall (na versão grande, para a impressão sair
 * nítida) ou das artes personalizadas do deck. Para testar o deck na mesa antes de comprar.
 */
import type { BuilderDeck } from './deckbuilder'
import type { DeckDetail } from './types'

export type ProxyCard = { name: string; image: string; back?: string }

/** Imagem grande do Scryfall (672 × 936, uns 270 dpi no tamanho da carta) no lugar da normal */
const large = (url: string) => url.replace('cards.scryfall.io/normal/', 'cards.scryfall.io/large/')

/** Cada cópia vira uma carta; a de duas faces ganha o verso logo depois (para recortar e colar) */
function expand(cards: { card: ProxyCard; qty: number }[], backs: boolean): ProxyCard[] {
  const out: ProxyCard[] = []
  for (const { card, qty } of cards) {
    for (let i = 0; i < qty; i++) {
      out.push(card)
      if (backs && card.back) out.push({ name: card.name, image: card.back })
    }
  }
  return out
}

/** Cartas de um deck salvo (precon ou montado), com as artes personalizadas quando houver */
export function proxiesFromDeck(deck: DeckDetail): { card: ProxyCard; qty: number }[] {
  const out: { card: ProxyCard; qty: number }[] = []
  const add = (c: DeckDetail['commanders'][number]['card'], qty: number) => {
    const oracle = c.oracle_id ?? ''
    const back = deck.back_arts?.[oracle] || c.image_back || undefined
    const variants = deck.art_sets?.[oracle]
    if (variants?.length) {
      // Uma arte por cópia: cada variante nas cópias dela, o resto na primeira
      let left = qty
      for (const v of variants) {
        const n = Math.min(left, v.copies)
        if (n > 0) out.push({ card: { name: c.name, image: v.url, back }, qty: n })
        left -= n
      }
      if (left > 0) out.push({ card: { name: c.name, image: variants[0].url, back }, qty: left })
      return
    }
    out.push({ card: { name: c.name, image: deck.arts?.[oracle] || c.image_normal, back }, qty })
  }
  for (const dc of deck.commanders) add(dc.card, 1)
  for (const s of deck.sections) for (const dc of s.cards) add(dc.card, dc.quantity)
  return out.filter((e) => e.card.image)
}

/** Cartas do deck sendo montado no deckbuilder (`arts`: artes personalizadas {oracle_id: url}) */
export function proxiesFromBuilder(deck: BuilderDeck, arts: Record<string, string> = {}): { card: ProxyCard; qty: number }[] {
  const card = (c: BuilderDeck['commanders'][number]): ProxyCard => ({ name: c.name, image: arts[c.oracleId] || c.image, back: c.back })
  return [
    ...deck.commanders.map((c) => ({ card: card(c), qty: 1 })),
    ...deck.cards.map((e) => ({ card: card(e.card), qty: e.qty })),
  ].filter((e) => e.card.image)
}

const escape = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)

/** Página de impressão: folhas de 3 × 3 cartas, com linhas finas de corte */
export function proxiesHtml(title: string, cards: ProxyCard[], labels: { hint: string; print: string }): string {
  const pages: ProxyCard[][] = []
  for (let i = 0; i < cards.length; i += 9) pages.push(cards.slice(i, i + 9))
  const sheet = (page: ProxyCard[]) =>
    `<section class="sheet">${page
      .map((c) => `<img src="${escape(large(c.image))}" alt="${escape(c.name)}">`)
      .join('')}</section>`
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escape(title)}</title>
<style>
  @page { margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #e5e5e5; }
  .bar { position: sticky; top: 0; display: flex; gap: 12px; align-items: center; padding: 10px 16px; background: #18181b; color: #f4f4f5; font-size: 14px; }
  .bar button { margin-left: auto; padding: 6px 14px; border: 0; border-radius: 6px; background: #ecb93f; color: #18181b; font-weight: 600; cursor: pointer; }
  .sheet { display: grid; grid-template-columns: repeat(3, 63mm); grid-auto-rows: 88mm; width: 189mm; margin: 8mm auto; background: #fff; outline: 1px solid #bbb; }
  .sheet img { width: 63mm; height: 88mm; display: block; object-fit: cover; outline: 0.2mm dashed #999; outline-offset: -0.1mm; }
  @media print {
    body { background: #fff; }
    .bar { display: none; }
    .sheet { margin: 0 auto; outline: 0; break-after: page; }
    .sheet:last-child { break-after: auto; }
  }
</style></head>
<body>
<div class="bar"><span>${escape(labels.hint)}</span><button onclick="window.print()">${escape(labels.print)}</button></div>
${pages.map(sheet).join('\n')}
</body></html>`
}

/**
 * Abre a janela de impressão com as proxies. false: o navegador bloqueou a janela (o botão precisa
 * ser clicado de novo, ou liberar as janelas do site).
 */
export function printProxies(
  title: string,
  entries: { card: ProxyCard; qty: number }[],
  labels: { hint: string; print: string },
  backs = true,
): boolean {
  const win = window.open('', '_blank')
  if (!win) return false
  const cards = expand(entries, backs)
  win.document.open()
  win.document.write(proxiesHtml(title, cards, labels))
  win.document.close()
  // Imprime sozinho quando as imagens terminarem de carregar
  const imgs = [...win.document.images]
  let left = imgs.length
  const done = () => {
    left -= 1
    if (left === 0) win.setTimeout(() => win.print(), 300)
  }
  if (!left) win.print()
  for (const img of imgs) {
    if (img.complete) done()
    else {
      img.addEventListener('load', done, { once: true })
      img.addEventListener('error', done, { once: true })
    }
  }
  return true
}
