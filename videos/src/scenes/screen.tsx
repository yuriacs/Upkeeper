import { AbsoluteFill, Easing, Freeze, OffthreadVideo, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { GOLD, Glow, Sticker, TEXT, Title, clamp, sans, useRise } from '../shared'
import type { ScreenScene } from '../types'

const BAR = 62 // altura da barra da janela
const ROOM = { width: 1040, height: 1170 }

/** O site em uso: a gravação numa janela, com zoom opcional no ponto que importa */
export function Screen({ scene }: { scene: ScreenScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const rise = useRise()
  const fit = Math.min(ROOM.width / scene.width, (ROOM.height - BAR) / scene.height)
  const width = Math.round(scene.width * fit)
  const height = Math.round(scene.height * fit)
  const enter = spring({ frame, fps, config: { damping: 17, stiffness: 120 } })
  const zoom = scene.focus
    ? interpolate(frame, [scene.frames * 0.25, scene.frames * 0.25 + 24], [1, scene.focus.zoom], { ...clamp, easing: Easing.inOut(Easing.cubic) })
    : 1
  // Gravação mais curta que a fala: fica no último quadro
  const last = Math.floor(((scene.seconds - scene.start) * fps) / scene.rate) - 3
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 145, left: 60, right: 60, height: 235, display: 'grid', placeItems: 'center', ...rise(3) }}>
        <Title max={108} width={960} style={{ textWrap: 'balance' }}>{scene.title}</Title>
      </div>
      <div
        style={{
          position: 'absolute', left: (1080 - width) / 2, top: 410 + (ROOM.height - BAR - height) / 2, width, borderRadius: 24, overflow: 'hidden', background: '#17171b',
          boxShadow: `0 0 0 3px ${GOLD}66, 0 40px 90px rgba(0,0,0,0.7)`, transform: `translateY(${(1 - enter) * 1300}px)`,
        }}
      >
        <div style={{ height: BAR, display: 'grid', placeItems: 'center', fontFamily: sans, fontWeight: 600, fontSize: 32, color: TEXT }}>upkeeper.online</div>
        <div style={{ width, height, overflow: 'hidden' }}>
          <Freeze frame={last} active={frame > last}>
            <OffthreadVideo
              src={staticFile(scene.video)} muted trimBefore={Math.round(scene.start * fps)} playbackRate={scene.rate}
              style={{ width, height, display: 'block', transform: `scale(${zoom})`, transformOrigin: scene.focus ? `${scene.focus.x * 100}% ${scene.focus.y * 100}%` : undefined }}
            />
          </Freeze>
        </div>
      </div>
      <Sticker pose={scene.sticker} delay={30} box={{ left: 820, top: 1500, width: 230, height: 240 }} />
    </AbsoluteFill>
  )
}
