import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion'
import { ArtBackground, GOLD, Glow, INK, Source, TEXT, Title, clamp, condensed, sans, useRise } from '../shared'
import type { OutroScene, StatsScene } from '../types'

/** Números grandes, um embaixo do outro */
export function Stats({ scene }: { scene: StatsScene }) {
  const rise = useRise(80)
  return (
    <AbsoluteFill>
      {scene.art ? <ArtBackground art={scene.art} frames={scene.frames} /> : <Glow />}
      <div style={{ position: 'absolute', top: 260, left: 60, right: 60, ...rise(0) }}><Title max={150} width={960}>{scene.title}</Title></div>
      <div style={{ position: 'absolute', top: 610, left: 90, right: 90, display: 'grid', gap: 34 }}>
        {scene.rows.map((r, i) => (
          <div key={r.label} style={{ ...rise(6 + i * 5), background: 'rgba(20,20,23,0.88)', borderRadius: 26, padding: '22px 44px', display: 'flex', alignItems: 'center', gap: 36 }}>
            <span style={{ fontFamily: condensed, fontWeight: 800, fontSize: 128, lineHeight: 1, color: GOLD, whiteSpace: 'nowrap' }}>{r.value}</span>
            <span style={{ fontFamily: sans, fontWeight: 600, fontSize: 48, lineHeight: 1.15, color: TEXT }}>{r.label}</span>
          </div>
        ))}
      </div>
      {scene.mascot && <Img src={staticFile('mascot-trophy.png')} style={{ position: 'absolute', top: 1225, left: 360, width: 360, ...rise(18) }} />}
      <Source>{scene.source}</Source>
    </AbsoluteFill>
  )
}

/** Final: convite para o site e o aviso de conteúdo de fã */
export function Outro({ scene }: { scene: OutroScene }) {
  const frame = useCurrentFrame()
  const rise = useRise(60)
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 270, left: 80, right: 80, textAlign: 'center' }}>
        <Img src={staticFile('logo.webp')} style={{ height: 130, ...rise(0) }} />
        <div style={{ ...rise(5), marginTop: 60 }}><Title max={170} width={920}>{scene.title}</Title></div>
        <div style={{ ...rise(10), fontFamily: sans, fontWeight: 500, fontSize: 50, lineHeight: 1.3, color: TEXT, marginTop: 36 }}>
          Commander com seus amigos,
          <br />
          direto no navegador. Grátis.
        </div>
        <div style={{ ...rise(16), marginTop: 50 }}>
          <span style={{ display: 'inline-block', background: GOLD, color: INK, borderRadius: 18, padding: '18px 48px 22px', fontFamily: condensed, fontWeight: 800, fontSize: 80, lineHeight: 1 }}>
            upkeeper.online
          </span>
        </div>
      </div>
      <Img
        src={staticFile('mascot-pointing.png')}
        style={{ position: 'absolute', top: 1150, left: 305, width: 470, transform: `translateY(${interpolate(frame, [6, 24], [900, 0], { ...clamp, easing: Easing.out(Easing.back(1.3)) })}px)` }}
      />
      <div style={{ position: 'absolute', top: 1630, left: 110, right: 110, textAlign: 'center', fontFamily: sans, fontWeight: 500, fontSize: 24, lineHeight: 1.35, color: 'rgba(242,242,240,0.6)' }}>
        Conteúdo de fã não oficial, permitido pela Fan Content Policy. Não aprovado nem endossado pela Wizards. Partes dos materiais usados são propriedade da Wizards
        of the Coast. ©Wizards of the Coast LLC.
      </div>
    </AbsoluteFill>
  )
}
