/*
 * Imagem de cada tela da retrospectiva para postar (stories do Instagram, status do WhatsApp):
 * 1080×1920, feita no navegador como a do fim de partida (GameSummaryShare). Arte que o navegador
 * não pode ler (outro site sem CORS) some e a imagem continua podendo ser salva.
 */

import { MANA_HEX, inkOn } from '../../lib/recap'

const W = 1080
const H = 1920
const GOLD = '#ecb93f'
const INK = '#09090b'
const PARCHMENT = '#f2f2f0'
const SIDE = 84
const BOTTOM = H - 190 // nada de texto abaixo daqui (rodapé)

export type StoryPerson = { label: string; name: string; avatar: string | null; detail: string }

/** Uma cor na barra: o nome e o detalhe ("4 partidas") vão na legenda, a fatia dentro do bloco */
export type StoryColor = { key: string; value: number; label: string; detail: string }

export type StoryImage = {
  kicker: string // "RETROSPECTIVA 2026", no canto de cima
  eyebrow?: string // em dourado, acima do título
  title?: string
  big?: string // número grande
  bigLabel?: string
  art?: string // arte recortada no topo, sumindo no fundo
  card?: string // carta inteira no meio
  cardName?: string // nome no lugar da carta, se a imagem não carregar
  colors?: StoryColor[] // barra das cores com legenda
  people?: StoryPerson[]
  lines?: string[]
  footer: string // nome de quem compartilha
  accent?: string // cor do brilho do fundo
}

function loadImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
    setTimeout(() => resolve(null), 8000)
  })
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, max: number, limit: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const word of text.split(' ')) {
    const next = cur ? `${cur} ${word}` : word
    if (ctx.measureText(next).width > max && cur) {
      out.push(cur)
      cur = word
    } else cur = next
  }
  if (cur) out.push(cur)
  if (out.length <= limit) return out
  const kept = out.slice(0, limit)
  kept[limit - 1] = fit(ctx, `${kept[limit - 1]}…`, max)
  return kept
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1)
  return `${s}…`
}

/** Imagem cobrindo a área, cortada no centro (como object-fit: cover) */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

function avatar(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, name: string, cx: number, cy: number, r: number) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.closePath()
  ctx.fillStyle = '#1d1d22'
  ctx.fill()
  ctx.clip()
  if (img) cover(ctx, img, cx - r, cy - r, r * 2, r * 2)
  else {
    ctx.fillStyle = GOLD
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 ${Math.round(r)}px "Barlow Condensed", sans-serif`
    ctx.fillText((name.trim()[0] ?? '?').toUpperCase(), cx, cy + r * 0.04)
    ctx.textBaseline = 'alphabetic'
  }
  ctx.restore()
  ctx.strokeStyle = 'rgba(236,185,63,.7)'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
}

/**
 * Barra segmentada das cores (uma parte por cor, na ordem WUBRG, com a fatia escrita dentro quando
 * cabe) e, embaixo, a legenda com a cor, o nome e o detalhe. Devolve onde a legenda terminou.
 */
function colorBar(ctx: CanvasRenderingContext2D, colors: StoryColor[], top: number): number {
  const total = colors.reduce((n, c) => n + c.value, 0) || 1
  const gap = 6
  const height = 84
  const free = W - SIDE * 2 - gap * (colors.length - 1)
  const inside = new Set<string>()
  let x = SIDE
  ctx.font = '700 38px Barlow, sans-serif'
  ctx.textAlign = 'left'
  for (const c of colors) {
    const w = (free * c.value) / total
    ctx.fillStyle = MANA_HEX[c.key] ?? '#888888'
    ctx.beginPath()
    ctx.roundRect(x, top, w, height, 12)
    ctx.fill()
    const share = `${Math.round((c.value / total) * 100)}%`
    if (ctx.measureText(share).width + 30 <= w) {
      ctx.fillStyle = inkOn(MANA_HEX[c.key] ?? '#888888')
      ctx.fillText(share, x + 16, top + height / 2 + 13)
      inside.add(c.key)
    }
    x += w + gap
  }
  let y = top + height + 40
  for (const c of colors) {
    y += 72
    if (y > BOTTOM) break
    ctx.fillStyle = MANA_HEX[c.key] ?? '#888888'
    ctx.beginPath()
    ctx.arc(SIDE + 22, y - 14, 22, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(242,242,240,.35)'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.fillStyle = PARCHMENT
    ctx.font = '600 46px Barlow, sans-serif'
    ctx.fillText(c.label, SIDE + 66, y)
    ctx.textAlign = 'right'
    ctx.fillStyle = 'rgba(242,242,240,.72)'
    ctx.font = '500 40px Barlow, sans-serif'
    const share = inside.has(c.key) ? '' : ` · ${Math.round((c.value / total) * 100)}%`
    ctx.fillText(`${c.detail}${share}`, W - SIDE, y)
  }
  ctx.textAlign = 'center'
  return y
}

export async function renderStory(spec: StoryImage): Promise<Blob> {
  await Promise.all(
    ['700 96px "Barlow Condensed"', '600 40px Barlow', '500 40px Barlow', '700 44px Cinzel'].map((f) =>
      document.fonts?.load(f).catch(() => undefined),
    ),
  )
  await document.fonts?.ready
  const [art, card, logo, ...faces] = await Promise.all([
    loadImage(spec.art),
    loadImage(spec.card),
    loadImage('/logo-mark.webp'),
    ...(spec.people ?? []).map((p) => loadImage(p.avatar)),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // Fundo: escuro, a arte no topo sumindo para baixo e, por cima, um brilho da cor da tela (depois
  // da arte, para não ficar uma emenda onde ela acaba; com arte, o brilho fica mais embaixo)
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, W, H)
  if (art) {
    const artH = 1000
    ctx.save()
    ctx.globalAlpha = 0.9
    cover(ctx, art, 0, 0, W, artH)
    ctx.restore()
    const fade = ctx.createLinearGradient(0, 0, 0, artH)
    fade.addColorStop(0, 'rgba(9,9,11,.55)')
    fade.addColorStop(0.45, 'rgba(9,9,11,.15)')
    fade.addColorStop(1, INK)
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, W, artH)
  }
  const glowY = art ? H * 0.62 : H * 0.32
  const glow = ctx.createRadialGradient(W / 2, glowY, 40, W / 2, glowY + H * 0.08, H * 0.75)
  glow.addColorStop(0, `${spec.accent ?? '#7a5a14'}${art ? '77' : 'aa'}`)
  glow.addColorStop(1, 'rgba(9,9,11,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(236,185,63,.45)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(28, 28, W - 56, H - 56, 34)
  ctx.stroke()

  // Cabeçalho
  ctx.textAlign = 'left'
  if (logo) ctx.drawImage(logo, SIDE, 76, 60, 60)
  ctx.fillStyle = GOLD
  ctx.font = '700 44px Cinzel, Georgia, serif'
  ctx.fillText('UPKEEPER', logo ? SIDE + 76 : SIDE, 122)
  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(242,242,240,.75)'
  ctx.font = '600 30px Barlow, sans-serif'
  ctx.fillText(spec.kicker.toUpperCase(), W - SIDE, 120)

  // Peça de cima: a carta inteira, ou o espaço da arte; sem nenhuma das duas, o texto desce
  const max = W - SIDE * 2
  let y: number
  if (spec.card || spec.cardName) {
    const cw = 560
    const ch = Math.round(cw * 1.395)
    const x = (W - cw) / 2
    const top = 230
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.7)'
    ctx.shadowBlur = 50
    ctx.shadowOffsetY = 20
    ctx.beginPath()
    ctx.roundRect(x, top, cw, ch, 28)
    ctx.fillStyle = '#1b1b20'
    ctx.fill()
    ctx.restore()
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, top, cw, ch, 28)
    ctx.clip()
    if (card) ctx.drawImage(card, x, top, cw, ch)
    else {
      ctx.fillStyle = PARCHMENT
      ctx.textAlign = 'center'
      ctx.font = '700 64px "Barlow Condensed", sans-serif'
      wrapLines(ctx, spec.cardName ?? '', cw - 60, 4).forEach((l, i) => ctx.fillText(l, W / 2, top + ch / 2 + i * 70))
    }
    ctx.restore()
    y = top + ch + 90
  } else if (art) {
    y = 860
  } else if (spec.people?.length) {
    y = 330
  } else if (spec.colors?.length) {
    y = 480
  } else {
    y = 560
  }

  // Textos
  ctx.textAlign = 'center'
  if (spec.eyebrow) {
    ctx.fillStyle = GOLD
    ctx.font = '700 36px Barlow, sans-serif'
    ctx.fillText(fit(ctx, spec.eyebrow.toUpperCase(), max), W / 2, y)
    y += 40
  }
  if (spec.big) {
    ctx.fillStyle = GOLD
    ctx.font = '700 300px "Barlow Condensed", sans-serif'
    ctx.fillText(fit(ctx, spec.big, max), W / 2, y + 260)
    y += 290
    if (spec.bigLabel) {
      ctx.fillStyle = PARCHMENT
      ctx.font = '600 60px Barlow, sans-serif'
      ctx.fillText(fit(ctx, spec.bigLabel, max), W / 2, y + 30)
      y += 80
    }
  }
  if (spec.title) {
    ctx.fillStyle = PARCHMENT
    ctx.font = '700 104px "Barlow Condensed", sans-serif'
    for (const l of wrapLines(ctx, spec.title, max, 3)) {
      y += 104
      ctx.fillText(l, W / 2, y)
    }
    y += 24
  }
  if (spec.colors?.length) y = colorBar(ctx, spec.colors, y + 50) + 20
  if (spec.people?.length) {
    y += 40
    spec.people.forEach((p, i) => {
      if (y + 200 > BOTTOM) return
      const cy = y + 100
      ctx.fillStyle = 'rgba(242,242,240,.05)'
      ctx.beginPath()
      ctx.roundRect(SIDE, y, max, 200, 28)
      ctx.fill()
      avatar(ctx, faces[i] ?? null, p.name, SIDE + 110, cy, 66)
      ctx.textAlign = 'left'
      const tx = SIDE + 210
      ctx.fillStyle = GOLD
      ctx.font = '700 30px Barlow, sans-serif'
      ctx.fillText(fit(ctx, p.label.toUpperCase(), max - 230), tx, cy - 34)
      ctx.fillStyle = PARCHMENT
      ctx.font = '700 64px "Barlow Condensed", sans-serif'
      ctx.fillText(fit(ctx, p.name, max - 230), tx, cy + 24)
      ctx.fillStyle = 'rgba(242,242,240,.7)'
      ctx.font = '500 32px Barlow, sans-serif'
      ctx.fillText(fit(ctx, p.detail, max - 230), tx, cy + 70)
      ctx.textAlign = 'center'
      y += 230
    })
  }
  if (spec.lines?.length) {
    y += 30
    ctx.font = '500 44px Barlow, sans-serif'
    for (const l of spec.lines) {
      y += 70
      if (y > BOTTOM) break
      ctx.fillStyle = 'rgba(242,242,240,.88)'
      ctx.fillText(fit(ctx, l, max), W / 2, y)
    }
  }

  // Rodapé
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(242,242,240,.8)'
  ctx.font = '600 34px Barlow, sans-serif'
  ctx.fillText(fit(ctx, spec.footer, W / 2 - SIDE), SIDE, H - 96)
  ctx.textAlign = 'right'
  ctx.fillStyle = GOLD
  ctx.fillText('upkeeper.online', W - SIDE, H - 96)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/png'))
}
