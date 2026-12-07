import { useEffect, useState, type ImgHTMLAttributes } from 'react'
import { otherSize } from '../../lib/cardImage'

/** Espera antes de cada nova tentativa (ms) */
const RETRY_DELAYS = [800, 2500, 6000, 15000]

/** Mesma URL com um parâmetro a mais, para o navegador pedir de novo em vez de reusar o erro */
function bust(url: string, n: number) {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url
  return `${url}${url.includes('?') ? '&' : '?'}retry=${n}`
}

/**
 * Imagem de carta que não fica em branco quando o download falha (rede oscilando, Scryfall
 * recusando por excesso de pedidos): espera um pouco e tenta de novo, alternando entre a imagem
 * pequena e a normal do Scryfall. Se a conexão voltar antes, tenta na hora.
 */
export function CardImg({ src, onError, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // Tentativas valem só para esta imagem: com outra `src`, começa do zero
  const [state, setState] = useState({ src, failed: 0, attempt: 0 })
  const { failed, attempt } = state.src === src ? state : { failed: 0, attempt: 0 }

  // Depois de uma falha, agenda a próxima tentativa
  useEffect(() => {
    if (failed === 0 || failed > RETRY_DELAYS.length) return
    const retry = () => setState((s) => (s.src === src ? { ...s, attempt: failed } : s))
    const timer = setTimeout(retry, RETRY_DELAYS[failed - 1])
    window.addEventListener('online', retry)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', retry)
    }
  }, [failed, src])

  // Tentativas ímpares usam o outro tamanho (às vezes só um deles está com problema)
  const url = attempt === 0 ? src : bust(attempt % 2 ? otherSize(src) : src, attempt)

  return (
    <img
      {...props}
      src={url}
      onError={(e) => {
        if (failed === attempt) setState({ src, failed: attempt + 1, attempt })
        onError?.(e)
      }}
    />
  )
}
