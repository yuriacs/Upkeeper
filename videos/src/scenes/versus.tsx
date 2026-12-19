import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { Card, GOLD, Glow, Source, TEXT, Title, condensed, fitSize, sans } from '../shared'
import type { VersusScene } from '../types'

/** Os dois decks e uma linha por comparação, que aparecem ao longo da fala */
export function Versus({ scene }: { scene: VersusScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const at = (i: number) => ((i + 0.5) * scene.frames) / (scene.rows.length + 1)
  const enter = spring({ frame, fps, config: { damping: 15, stiffness: 130 } })
  return (
    <AbsoluteFill>
      <Glow />
      {scene.cards.map((image, i) => (
        <div key={image} style={{ position: 'absolute', top: 180, left: i ? 620 : 110, width: 350, textAlign: 'center', transform: `translateX(${(1 - enter) * (i ? 700 : -700)}px)` }}>
          <Card image={image} width={350} />
          <div style={{ fontFamily: condensed, fontWeight: 700, fontSize: fitSize(scene.names[i], 400, 48, 1), lineHeight: 1, color: TEXT, margin: '20px -40px 0', whiteSpace: 'nowrap' }}>{scene.names[i]}</div>
        </div>
      ))}
      <div style={{ position: 'absolute', top: 350, left: 465, width: 150, textAlign: 'center' }}><Title max={140} lines={1} width={150}>x</Title></div>
      <div style={{ position: 'absolute', top: 765, left: 70, right: 70 }}><Title max={90} lines={1} width={940}>{scene.title}</Title></div>
      <div style={{ position: 'absolute', top: 885, left: 70, right: 70, display: 'grid', gap: 18 }}>
        {scene.rows.map((r, i) => {
          const p = spring({ frame: frame - at(i), fps, config: { damping: 16, stiffness: 150 } })
          const value = (side: number) => (
            <span
              style={{
                fontFamily: condensed, fontWeight: 800, fontSize: 80, lineHeight: 1, whiteSpace: 'nowrap', borderRadius: 18, padding: '6px 0 12px', textAlign: 'center',
                color: r.winner === side ? '#09090b' : TEXT, background: r.winner === side ? GOLD : 'transparent',
              }}
            >
              {r.values[side]}
            </span>
          )
          return (
            <div key={r.label} style={{ opacity: Math.min(1, p), transform: `translateY(${(1 - p) * 60}px)`, display: 'grid', gridTemplateColumns: '250px 1fr 250px', alignItems: 'center', background: 'rgba(20,20,23,0.88)', borderRadius: 24, padding: 12 }}>
              {value(0)}
              <span style={{ fontFamily: sans, fontWeight: 600, fontSize: 40, lineHeight: 1.1, textAlign: 'center', color: TEXT, padding: '0 14px', textWrap: 'balance' }}>{r.label}</span>
              {value(1)}
            </div>
          )
        })}
      </div>
      <Source>{scene.source}</Source>
    </AbsoluteFill>
  )
}
