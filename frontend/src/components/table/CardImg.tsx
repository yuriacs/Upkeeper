import { useEffect, useState, type ImgHTMLAttributes } from 'react'
import { otherSize } from '../../lib/cardImage'
import { imageFailing, imageRecovered, onImageRecovery } from '../../lib/imageHealth'

/** Espera antes de cada nova tentativa (ms); depois delas, uma por minuto enquanto a carta estiver na tela */
const RETRY_DELAYS = [800, 2500, 6000, 15000]
const SLOW_RETRY = 60_000

/** Mesma URL com um parâmetro a mais, para o navegador pedir de novo em vez de reusar o erro */
const bust = (url: string, n: number) => `${url}${url.includes('?') ? '&' : '?'}retry=${n}`

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * Carta de reserva, no formato da de verdade, com o nome escrito: dá para continuar jogando sem a
 * imagem. É uma imagem (e não um <div>) para caber em todo lugar que mostra uma carta.
 */
function placeholder(name: string, sideways: boolean) {
  const lines: string[] = []
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1)
    if (last !== undefined && `${last} ${word}`.length <= 11) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  const size = Math.min(74, Math.floor(760 / Math.max(1, ...lines.map((l) => l.length))), Math.floor(540 / Math.max(1, lines.length)))
  const top = sideways ? 340 - ((lines.length - 1) * size * 1.12) / 2 : 120
  const text = lines
    .map((l, i) => `<text x="244" y="${Math.round(top + i * size * 1.12)}">${escapeXml(l)}</text>`)
    .join('')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680">` +
    `<rect width="488" height="680" rx="28" fill="#1d1a20"/>` +
    `<rect x="14" y="14" width="460" height="652" rx="18" fill="none" stroke="#e8c76a" stroke-opacity=".45" stroke-width="6"/>` +
    `<g fill="#f1e7d0" font-family="system-ui,sans-serif" font-weight="600" font-size="${size}" text-anchor="middle"` +
    `${sideways ? ' transform="rotate(-90 244 340)"' : ''}>${text}</g></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

type Props = ImgHTMLAttributes<HTMLImageElement> & {
  src: string
  /** Nome na carta de reserva, quando o `alt` é vazio (imagem decorativa) */
  name?: string
  /** A imagem aparece deitada (planos): o nome vai deitado também, para ficar de pé na tela */
  sideways?: boolean
}

/**
 * Imagem de carta que não fica em branco quando o download falha (rede oscilando, Scryfall fora do ar
 * ou recusando por excesso de pedidos): mostra o nome da carta e tenta de novo por trás, alternando
 * entre a imagem pequena e a normal do Scryfall. Se a conexão voltar antes, ou outra imagem carregar,
 * tenta na hora. A mesa avisa quando várias falham (lib/imageHealth.ts).
 */
export function CardImg({ src, name, sideways = false, onError, ...props }: Props) {
  // Tentativas valem só para esta imagem: com outra `src`, começa do zero
  const [state, setState] = useState({ src, failed: 0, loaded: '' })
  const { failed, loaded } = state.src === src ? state : { failed: 0, loaded: '' }
  const missing = failed > 0 && !loaded

  useEffect(() => (missing ? imageFailing(src) : undefined), [missing, src])

  // Depois de uma falha, a próxima tentativa roda fora da tela; a carta só troca quando a imagem chega
  useEffect(() => {
    if (!missing || /^(data|blob):/.test(src)) return
    let probe: HTMLImageElement | null = null
    const retry = () => {
      if (probe) return
      // Tentativas ímpares usam o outro tamanho (às vezes só um deles está com problema)
      const url = bust(failed % 2 ? otherSize(src) : src, failed)
      probe = new Image()
      probe.onload = () => {
        setState({ src, failed, loaded: url })
        imageRecovered()
      }
      probe.onerror = () => setState({ src, failed: failed + 1, loaded: '' })
      probe.src = url
    }
    // Espalhadas, para dezenas de cartas não pedirem todas no mesmo instante
    let timer = setTimeout(retry, RETRY_DELAYS[failed - 1] ?? SLOW_RETRY * (0.8 + Math.random() * 0.4))
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(retry, Math.random() * 2000)
    }
    const off = onImageRecovery(soon)
    window.addEventListener('online', soon)
    return () => {
      clearTimeout(timer)
      off()
      window.removeEventListener('online', soon)
      if (probe) probe.onload = probe.onerror = null
    }
  }, [missing, failed, src])

  return (
    <img
      {...props}
      src={missing ? placeholder(name ?? props.alt ?? '', sideways) : loaded || src}
      onError={(e) => {
        if (!missing) setState({ src, failed: failed + 1, loaded: '' })
        onError?.(e)
      }}
    />
  )
}
