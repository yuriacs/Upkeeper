/*
 * Imagem da câmera para o scanner: o recorte da carta (a área do guia), as faixas que vão para o OCR
 * (nome no topo, edição e número no rodapé) e uma miniatura cinza para saber se há carta no guia e se
 * ela está parada (o OCR só roda com a imagem firme, e uma vez por carta).
 */

export type Rect = { x: number; y: number; w: number; h: number }

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas')
  return [c, ctx]
}

/**
 * Onde o guia (em pixels da tela, relativos ao vídeo) cai na imagem da câmera: o vídeo aparece com
 * object-fit: cover, então parte da imagem fica fora da tela.
 */
export function guideInVideo(video: HTMLVideoElement, guide: Rect): Rect | null {
  const vw = video.videoWidth
  const vh = video.videoHeight
  const ew = video.clientWidth
  const eh = video.clientHeight
  if (!vw || !vh || !ew || !eh) return null
  const scale = Math.max(ew / vw, eh / vh)
  const ox = (ew - vw * scale) / 2
  const oy = (eh - vh * scale) / 2
  const x = (guide.x - ox) / scale
  const y = (guide.y - oy) / scale
  const w = guide.w / scale
  const h = guide.h / scale
  const cx = Math.max(0, x)
  const cy = Math.max(0, y)
  return { x: cx, y: cy, w: Math.min(vw - cx, w - (cx - x)), h: Math.min(vh - cy, h - (cy - y)) }
}

/** A carta (área do guia) do quadro atual, no máximo `maxW` px de largura */
export function grabCard(source: CanvasImageSource, area: Rect, maxW = 1100): HTMLCanvasElement {
  const k = Math.min(1, maxW / area.w)
  const [c, ctx] = canvas(area.w * k, area.h * k)
  ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, c.width, c.height)
  return c
}

/**
 * Uma faixa da carta (frações da largura e da altura), em cinza e com o contraste esticado, na altura
 * que o OCR lê melhor (letras com ~30 px). Fundo escuro com letra clara vira o contrário.
 */
export function band(card: HTMLCanvasElement, fx0: number, fy0: number, fx1: number, fy1: number, height: number): HTMLCanvasElement {
  const sx = card.width * fx0
  const sy = card.height * fy0
  const sw = card.width * (fx1 - fx0)
  const sh = card.height * (fy1 - fy0)
  const k = Math.min(2.5, Math.max(1, height / sh))
  const [c, ctx] = canvas(sw * k, sh * k)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(card, sx, sy, sw, sh, 0, 0, c.width, c.height)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  const px = img.data
  const gray = new Uint8ClampedArray(px.length / 4)
  const hist = new Uint32Array(256)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000
    gray[j] = v
    hist[gray[j]]++
  }
  // Pontas do histograma (2% e 98%) viram preto e branco
  const total = gray.length
  let lo = 0
  let hi = 255
  for (let below = hist[lo]; lo < 255 && below < total * 0.02; ) below += hist[++lo]
  for (let above = hist[hi]; hi > 0 && above < total * 0.02; ) above += hist[--hi]
  const span = Math.max(1, hi - lo)
  let sum = 0
  for (let j = 0; j < total; j++) sum += gray[j]
  // Maioria escura (moldura preta, carta "showcase"): inverte para ficar letra escura em fundo claro
  const invert = sum / total < 110
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    let v = ((gray[j] - lo) * 255) / span
    if (invert) v = 255 - v
    px[i] = px[i + 1] = px[i + 2] = v
  }
  ctx.putImageData(img, 0, 0)
  return c
}

/** Miniatura cinza (24×34) da área do guia: para presença e movimento */
const THUMB_W = 24
const THUMB_H = 34
let thumbCanvas: [HTMLCanvasElement, CanvasRenderingContext2D] | null = null

export function thumbnail(source: CanvasImageSource, area: Rect): Float32Array {
  thumbCanvas ??= canvas(THUMB_W, THUMB_H)
  const [, ctx] = thumbCanvas
  ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, THUMB_W, THUMB_H)
  const px = ctx.getImageData(0, 0, THUMB_W, THUMB_H).data
  const out = new Float32Array(THUMB_W * THUMB_H)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) out[j] = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000
  return out
}

/** Diferença média entre duas miniaturas (0–255), sem contar a mudança de brilho geral */
export function difference(a: Float32Array, b: Float32Array): number {
  let ma = 0
  let mb = 0
  for (let i = 0; i < a.length; i++) {
    ma += a[i]
    mb += b[i]
  }
  const shift = (mb - ma) / a.length
  let d = 0
  for (let i = 0; i < a.length; i++) d += Math.abs(b[i] - a[i] - shift)
  return d / a.length
}

/** Quanto a imagem varia (desvio padrão): carta tem arte e texto; mesa vazia é quase lisa */
export function detail(a: Float32Array): number {
  let m = 0
  for (let i = 0; i < a.length; i++) m += a[i]
  m /= a.length
  let v = 0
  for (let i = 0; i < a.length; i++) v += (a[i] - m) ** 2
  return Math.sqrt(v / a.length)
}
