import { loadFont as loadBarlow } from '@remotion/google-fonts/Barlow'
import { loadFont as loadCondensed } from '@remotion/google-fonts/BarlowCondensed'
import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'

export const condensed = loadCondensed('normal', { weights: ['700', '800'], subsets: ['latin', 'latin-ext'] }).fontFamily
export const sans = loadBarlow('normal', { weights: ['500', '600'], subsets: ['latin', 'latin-ext'] }).fontFamily

// Cores do site (frontend/src/index.css)
export const INK = '#09090b'
export const GOLD = '#ecb93f'
export const TEXT = '#f2f2f0'
export const SEAT = ['#e4572e', '#3fa9f5', '#2fbf8f', '#ecb93f']
export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const

/** Maior letra em que o texto cabe na largura com até `lines` linhas (Barlow Condensed em maiúsculas) */
export function fitSize(text: string, width: number, max: number, lines: number) {
  for (let size = max; size > 40; size -= 4) {
    const room = width / (size * 0.47)
    let count = 1
    let used = 0
    let ok = true
    for (const w of text.split(/\s+/)) {
      if (w.length > room) ok = false
      if (used && used + 1 + w.length > room) {
        count++
        used = w.length
      } else used += (used ? 1 : 0) + w.length
    }
    if (ok && count <= lines) return size
  }
  return 40
}

export function Title({ children, width = 940, max, lines = 2, style }: { children: string; width?: number; max: number; lines?: number; style?: CSSProperties }) {
  return (
    <div
      style={{
        fontFamily: condensed, fontWeight: 800, fontSize: fitSize(children, width, max, lines), lineHeight: 0.98, textTransform: 'uppercase', textAlign: 'center',
        backgroundImage: 'linear-gradient(180deg, #ffe39a 0%, #ecb93f 60%, #c98a1c 100%)', backgroundClip: 'text', WebkitBackgroundClip: 'text', color: 'transparent', ...style,
      }}
    >
      {children}
    </div>
  )
}

export function Card({ image, width, style }: { image: string; width: number; style?: CSSProperties }) {
  return (
    <Img
      src={staticFile(image)}
      style={{ width, height: width * 1.396, objectFit: 'cover', borderRadius: width * 0.048, boxShadow: '0 30px 70px rgba(0,0,0,0.65)', ...style }}
    />
  )
}

export function Badge({ children, size, style }: { children: ReactNode; size: number; style?: CSSProperties }) {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: '50%', background: GOLD, color: INK, fontFamily: condensed, fontWeight: 800, fontSize: size * 0.77,
        lineHeight: 1, display: 'grid', placeItems: 'center', boxShadow: '0 14px 34px rgba(0,0,0,0.6)', ...style,
      }}
    >
      {children}
    </div>
  )
}

export const Glow = () => (
  <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 18%, rgba(236,185,63,0.22), transparent 55%), radial-gradient(circle at 50% 105%, rgba(160,50,25,0.28), transparent 45%), ${INK}` }} />
)

/** Arte ao fundo, escurecida embaixo para o texto */
export function ArtBackground({ art, frames }: { art: string; frames: number }) {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ backgroundColor: INK }}>
      <Img src={staticFile(art)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${interpolate(frame, [0, frames], [1.12, 1.22])})` }} />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(9,9,11,0.72) 0%, rgba(9,9,11,0.55) 40%, rgba(9,9,11,0.94) 72%, #09090b 100%)' }} />
    </AbsoluteFill>
  )
}

/**
 * O mago, inteiro dentro da caixa e apoiado na base dela. Perto de uma carta, a caixa fica fora da
 * linha de baixo, onde estão o artista e o copyright.
 */
export function Sticker({ pose, box, delay = 14 }: { pose?: string; box: { left: number; top: number; width: number; height: number }; delay?: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  if (!pose) return null
  const p = spring({ frame: frame - delay, fps, config: { damping: 11, stiffness: 150 } })
  return (
    <Img
      src={staticFile(`stickers/${pose}.webp`)}
      style={{ position: 'absolute', ...box, objectFit: 'contain', objectPosition: 'bottom', transformOrigin: 'bottom', transform: `scale(${p}) rotate(${(1 - p) * -25 + Math.sin((frame - delay) / 13) * 2.5}deg)` }}
    />
  )
}

/** Entrada com mola: sobe e aparece depois de `delay` quadros */
export function useRise(distance = 50) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return (delay: number): CSSProperties => {
    const p = spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 160 } })
    return { opacity: Math.min(1, p), transform: `translateY(${(1 - p) * distance}px)` }
  }
}

export function Source({ children }: { children?: string }) {
  if (!children) return null
  return <div style={{ position: 'absolute', top: 1600, left: 80, right: 80, textAlign: 'center', fontFamily: sans, fontWeight: 500, fontSize: 32, color: 'rgba(242,242,240,0.6)' }}>{children}</div>
}
