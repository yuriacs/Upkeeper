import type { CSSProperties } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { Badge, GOLD, Glow, Sticker, TEXT, Title, clamp, condensed, sans, useRise } from '../shared'
import type { ClueScene, CountdownScene } from '../types'

/** A carta escondida (desenhada aqui: as imagens das cartas nunca são borradas nem cobertas) */
export function Mystery({ width, style }: { width: number; style?: CSSProperties }) {
  return (
    <div
      style={{
        width, height: width * 1.396, borderRadius: width * 0.048, border: `${width * 0.02}px solid ${GOLD}`, display: 'grid', placeItems: 'center',
        background: 'radial-gradient(circle at 50% 42%, #4a2d63 0%, #24143a 55%, #120a1e 100%)', boxShadow: '0 30px 70px rgba(0,0,0,0.65)',
        fontFamily: condensed, fontWeight: 800, fontSize: width * 0.9, lineHeight: 1, color: GOLD, ...style,
      }}
    >
      ?
    </div>
  )
}

/** Uma pista: as anteriores continuam na tela, mais apagadas */
export function Clue({ scene }: { scene: ClueScene }) {
  const frame = useCurrentFrame()
  const rise = useRise(80)
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 190, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
        <Mystery width={430} style={{ transform: `rotate(${Math.sin(frame / 14) * 2.5}deg)` }} />
      </div>
      <div style={{ position: 'absolute', top: 880, left: 80, right: 80, display: 'grid', gap: 30 }}>
        {scene.clues.map((text, i) => {
          const now = i === scene.n - 1
          return (
            <div key={i} style={{ ...(now ? rise(4) : { opacity: 0.5 }), display: 'flex', alignItems: 'center', gap: 34, background: 'rgba(20,20,23,0.88)', borderRadius: 26, padding: '26px 36px', outline: now ? `5px solid ${GOLD}` : 'none' }}>
              <Badge size={100} style={{ flexShrink: 0, boxShadow: 'none' }}>{i + 1}</Badge>
              <span style={{ fontFamily: sans, fontWeight: 600, fontSize: 50, lineHeight: 1.18, color: TEXT, textWrap: 'balance' }}>{text}</span>
            </div>
          )
        })}
      </div>
      <Sticker pose={scene.sticker} delay={24} box={{ left: scene.n % 2 ? 785 : 35, top: 490, width: 260, height: 290 }} />
    </AbsoluteFill>
  )
}

/** 3, 2, 1 */
export function Countdown({ scene }: { scene: CountdownScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const each = scene.frames / 3
  const i = Math.min(2, Math.floor(frame / each))
  const local = frame - i * each
  const pop = spring({ frame: local, fps, from: 1.7, to: 1, config: { damping: 14, stiffness: 200 } })
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 260, left: 60, right: 60 }}><Title max={190} lines={1} width={960}>{scene.title}</Title></div>
      <div style={{ position: 'absolute', top: 560, left: 0, right: 0, display: 'grid', placeItems: 'center', height: 900 }}>
        <svg width={760} height={760} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
          <circle cx={50} cy={50} r={46} fill="none" stroke="rgba(242,242,240,0.14)" strokeWidth={4} />
          <circle
            cx={50} cy={50} r={46} fill="none" stroke={GOLD} strokeWidth={4} strokeLinecap="round" pathLength={1} strokeDasharray={1}
            strokeDashoffset={interpolate(frame, [0, scene.frames], [0, 1], clamp)} transform="rotate(-90 50 50)"
          />
        </svg>
        <div style={{ fontFamily: condensed, fontWeight: 800, fontSize: 520, lineHeight: 1, color: TEXT, transform: `scale(${pop})` }}>{3 - i}</div>
      </div>
      <Sticker pose={scene.sticker} delay={4} box={{ left: 390, top: 1410, width: 300, height: 290 }} />
    </AbsoluteFill>
  )
}
