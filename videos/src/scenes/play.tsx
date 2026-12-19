import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { Card, GOLD, Glow, SEAT, TEXT, Title, clamp, condensed, sans } from '../shared'
import type { PlayScene } from '../types'

const BOARD = { w: 980, h: 600 }

/** O turno ação a ação: vidas em cima, o campo de quem joga no meio e a carta da vez embaixo */
export function Play({ scene }: { scene: PlayScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const each = scene.frames / scene.steps.length
  const at = Math.min(scene.steps.length - 1, Math.floor(frame / each))
  const local = frame - at * each
  const step = scene.steps[at]
  const before = at ? scene.steps[at - 1] : scene.before
  const p = spring({ frame: local, fps, config: { damping: 16, stiffness: 170 } })
  const old = new Map(before.field.map((c) => [c.id, c]))
  // Cartas menores quando o campo está cheio
  const w = step.field.length > 16 ? 104 : step.field.length > 8 ? 124 : 150
  const color = (seat: number) => SEAT[(seat - 1) % SEAT.length]
  const now = scene.players.find((x) => x.seat === scene.active)

  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 170, left: 50, right: 50 }}><Title max={104} lines={1} width={960}>{`Turno ${scene.turn}`}</Title></div>

      <div style={{ position: 'absolute', top: 290, left: 50, right: 50, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {scene.players.map((pl) => {
          const life = step.lives.find((l) => l.seat === pl.seat)?.life ?? 0
          const was = before.lives.find((l) => l.seat === pl.seat)?.life ?? life
          const hurt = life < was ? interpolate(local, [0, 14], [0.75, 0], clamp) : 0
          return (
            <div
              key={pl.seat}
              style={{
                position: 'relative', overflow: 'hidden', height: 100, borderRadius: 18, background: '#141417', border: `3px solid ${pl.seat === scene.active ? color(pl.seat) : '#2a2a30'}`,
                display: 'flex', alignItems: 'center', gap: 18, padding: '0 24px', opacity: life <= 0 ? 0.45 : 1, transform: `translateX(${hurt ? Math.sin(local * 2.4) * 9 * hurt : 0}px)`,
              }}
            >
              <div style={{ position: 'absolute', inset: 0, background: '#e02b20', opacity: hurt }} />
              <span style={{ width: 18, height: 18, borderRadius: '50%', background: color(pl.seat), flexShrink: 0 }} />
              <span style={{ flex: 1, fontFamily: sans, fontWeight: 600, fontSize: 32, lineHeight: 1.1, color: TEXT, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', position: 'relative' }}>
                {pl.name}
              </span>
              <span style={{ fontFamily: condensed, fontWeight: 800, fontSize: 76, lineHeight: 1, color: TEXT, position: 'relative' }}>{Math.round(interpolate(p, [0, 1], [was, life], clamp))}</span>
            </div>
          )
        })}
      </div>

      <div style={{ position: 'absolute', top: 545, left: 50, width: BOARD.w, height: BOARD.h, borderRadius: 24, background: '#101014', border: `3px solid ${color(scene.active)}`, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: BOARD.h / 2 - 34, textAlign: 'center', fontFamily: condensed, fontWeight: 700, fontSize: 60, color: 'rgba(242,242,240,0.07)', textTransform: 'uppercase' }}>
          {now?.name}
        </div>
        {step.field.map((c) => {
          const o = old.get(c.id)
          const mix = (a: number, b: number) => a + (b - a) * p
          const x = o ? mix(o.x, c.x) : c.x
          const y = o ? mix(o.y, c.y) : c.y
          const turn = o ? mix(o.tapped ? 90 : 0, c.tapped ? 90 : 0) : c.tapped ? 90 : 0
          return (
            <div key={c.id} style={{ position: 'absolute', left: 44 + x * (BOARD.w - w - 88), top: 22 + y * (BOARD.h - w * 1.4 - 50), width: w, height: w * 1.396, zIndex: c.attached ? 0 : 1, transform: `rotate(${turn}deg) scale(${o ? 1 : 0.4 + 0.6 * p})`, opacity: o ? 1 : Math.min(1, p) }}>
              {c.image ? (
                <Card image={c.image} width={w} style={{ boxShadow: o ? '0 8px 18px rgba(0,0,0,0.6)' : `0 0 0 5px ${GOLD}` }} />
              ) : (
                <div style={{ width: w, height: w * 1.396, borderRadius: 8, background: '#2b2340', border: `3px solid ${GOLD}` }} />
              )}
            </div>
          )
        })}
      </div>

      <div style={{ position: 'absolute', top: 1180, left: 60, right: 60, height: 440, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 44 }}>
        {step.image && <Card image={step.image} width={305} style={{ flexShrink: 0, transform: `scale(${0.7 + 0.3 * p}) rotate(${(1 - p) * -12}deg)`, opacity: Math.min(1, p * 1.5) }} />}
        <div style={{ opacity: Math.min(1, p * 1.5), transform: `translateX(${(1 - p) * 60}px)`, textAlign: step.image ? 'left' : 'center', maxWidth: step.image ? 600 : 940 }}>
          <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 38, color: color(step.seat) }}>{step.who}</div>
          <div style={{ fontFamily: condensed, fontWeight: 700, fontSize: 60, lineHeight: 1.05, color: TEXT, marginTop: 8 }}>{step.kicker}</div>
          {step.text && <Title max={step.image ? 92 : 190} lines={3} width={step.image ? 560 : 900} style={{ textAlign: step.image ? 'left' : 'center', marginTop: 8 }}>{step.text}</Title>}
        </div>
      </div>
    </AbsoluteFill>
  )
}

/** Aviso nos vídeos feitos com a partida de exemplo */
export const Demo = () => (
  <div style={{ position: 'absolute', top: 110, left: 0, right: 0, textAlign: 'center', fontFamily: sans, fontWeight: 600, fontSize: 30, letterSpacing: 6, color: '#ff9c86' }}>PARTIDA DE DEMONSTRAÇÃO</div>
)
