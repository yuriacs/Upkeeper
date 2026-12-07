import { useQueries } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '../lib/api'
import { cardImage } from '../lib/cardImage'
import { BOARD_CARD, HAND_CARD, getTableSettings } from '../lib/tableSettings'
import { prefetchOracle } from '../lib/oracleText'
import type { TableDeck } from './useTableSocket'

/** Imagens já pedidas nesta aba (não pede de novo ao trocar de mesa ou quando outro deck tem a mesma carta) */
const requested = new Set<string>()
/** Mantém as imagens pré-carregadas vivas enquanto a aba está aberta (o navegador não descarta) */
const kept: HTMLImageElement[] = []

/**
 * Baixa antes as imagens das cartas dos decks da mesa (em segundo plano, aos poucos), para que a
 * carta comprada ou jogada apareça na hora em vez de carregar do Scryfall naquele momento. O seu
 * deck vem primeiro, depois o dos adversários. As listas são públicas (as mesmas das páginas dos
 * decks), então não revelam a ordem do grimório nem a mão; decks escondidos até o primeiro turno
 * não entram. Junto, o texto oficial das cartas do seu deck (lib/oracleText.ts), para a carta
 * ampliada já mostrar o texto na hora.
 */
export function useDeckImagePreload(mine: TableDeck | null | undefined, others: TableDeck[] = []) {
  const decks = [mine, ...others].filter((d): d is TableDeck => !!d)
  const details = useQueries({
    queries: decks.map((d) => ({
      queryKey: ['table-deck-images', d.kind, d.ref],
      queryFn: () => (d.kind === 'precon' ? api.deck(d.ref) : api.userDeck(d.ref)),
      staleTime: Infinity,
    })),
  })
  const ready = details.map((q) => (q.data ? 1 : 0)).join('')
  const key = decks.map((d) => `${d.kind}:${d.ref}`).join('|')

  useEffect(() => {
    const settings = getTableSettings()
    // Tamanhos em que as cartas aparecem: campo grande, campo apertado e mão (a versão grande da
    // carta ampliada só baixa ao ampliar). Numa tela comum, todos usam a imagem pequena.
    const widths = [
      BOARD_CARD.large * settings.boardScale,
      BOARD_CARD.small * settings.boardScale,
      HAND_CARD * settings.handScale,
    ]
    const urls: string[] = []
    details.forEach((q, i) => {
      const d = q.data
      if (!d) return
      const cards = [...d.commanders, ...d.sections.flatMap((s) => s.cards)]
      if (i === 0 && mine && settings.previewEnabled && settings.previewText)
        prefetchOracle(cards.map((c) => c.card.name))
      for (const c of cards) {
        if (!c.card.image_normal) continue
        for (const w of widths) {
          const url = cardImage(c.card.image_normal, w)
          if (!requested.has(url)) {
            requested.add(url)
            urls.push(url)
          }
        }
      }
    })
    let i = 0
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      if (cancelled || i >= urls.length) return
      // 4 por vez, para não disputar a rede com o resto da página
      for (const url of urls.slice(i, i + 4)) {
        const img = new Image()
        img.decoding = 'async'
        // Se falhar, some da lista: a carta na mesa tenta de novo quando aparecer
        img.onerror = () => requested.delete(url)
        img.src = url
        kept.push(img)
      }
      i += 4
      timer = setTimeout(next, 150)
    }
    timer = setTimeout(next, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
      // O que não chegou a ser pedido volta para a próxima vez
      for (const url of urls.slice(i)) requested.delete(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready])
}
