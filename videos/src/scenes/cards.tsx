import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { ArtBackground, Badge, Card, GOLD, Glow, Source, Sticker, TEXT, Title, condensed, sans, useRise } from '../shared'
import { Mystery } from './guess'
import type { DeckScene, GridScene, HookScene, PointScene, VoteScene } from '../types'

/** Abertura: a pergunta e as cartas passando como roleta */
export function Hook({ scene }: { scene: HookScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const n = Math.floor(frame / 4)
  const pop = spring({ frame, fps, from: 0.92, to: 1, config: { damping: 12 } })
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 230, left: 60, right: 60, height: 580, display: 'grid', placeItems: 'center', transform: `scale(${pop})` }}>
        <Title max={188} lines={3} width={960}>{scene.title}</Title>
      </div>
      {scene.cards.length > 0 && (
        <div style={{ position: 'absolute', top: 860, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <Card image={scene.cards[n % scene.cards.length]} width={520} style={{ transform: `rotate(${n % 2 ? 3 : -3}deg)` }} />
        </div>
      )}
      {scene.mystery && (
        <div style={{ position: 'absolute', top: 860, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <Mystery width={520} style={{ transform: `rotate(${Math.sin(frame / 9) * 3}deg)` }} />
        </div>
      )}
      <Sticker pose={scene.sticker} delay={8} box={scene.cards.length || scene.mystery ? { left: scene.right ? 705 : 35, top: 1030, width: 340, height: 360 } : { left: 290, top: 920, width: 500, height: 560 }} />
    </AbsoluteFill>
  )
}

/** Uma carta grande com nome, cores e dados (deck ou comandante) */
export function Deck({ scene }: { scene: DeckScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const rise = useRise()
  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 130 } })
  const side = (scene.n ?? 1) % 2 ? 1 : -1
  return (
    <AbsoluteFill>
      <ArtBackground art={scene.art} frames={scene.frames} />
      <div style={{ position: 'absolute', top: 225, left: 0, right: 0, display: 'flex', justifyContent: 'center', perspective: 1800 }}>
        <Card
          image={scene.image}
          width={610}
          style={{
            transform: `translateY(${(1 - enter) * 900}px) rotateY(${(1 - enter) * 70 * side + interpolate(frame, [0, scene.frames], [5, -5]) * side}deg) rotate(${(1 - enter) * 14 * side}deg)`,
          }}
        />
      </div>
      {scene.n != null && (
        <Badge size={170} style={{ position: 'absolute', top: 350, left: 120, transform: `scale(${spring({ frame: frame - 6, fps, config: { damping: 10 } })})` }}>
          {scene.n}
        </Badge>
      )}
      <div style={{ position: 'absolute', top: 1130, left: 70, right: 70, textAlign: 'center' }}>
        <div style={rise(7)}><Title max={124}>{scene.title}</Title></div>
        {scene.subtitle && <div style={{ ...rise(11), fontFamily: sans, fontWeight: 600, fontSize: 48, color: TEXT, marginTop: 22 }}>{scene.subtitle}</div>}
        <div style={{ ...rise(15), display: 'flex', justifyContent: 'center', gap: 14, marginTop: 28 }}>
          {scene.mana.map((m) => <Img key={m} src={staticFile(m)} style={{ width: 60, height: 60 }} />)}
        </div>
        <div style={{ ...rise(18), fontFamily: condensed, fontWeight: 700, fontSize: 50, color: GOLD, marginTop: 20 }}>{scene.facts}</div>
      </div>
      <Sticker pose={scene.sticker} delay={24} box={{ left: 832, top: 730, width: 235, height: 250 }} />
    </AbsoluteFill>
  )
}

/** Um argumento: a carta, uma frase curta e a explicação */
export function Point({ scene }: { scene: PointScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const rise = useRise()
  const side = scene.n % 2 ? -1 : 1
  // Com mais de uma carta, elas se revezam ao longo da fala
  const each = scene.frames / scene.images.length
  const at = Math.min(scene.images.length - 1, Math.floor(frame / each))
  const enter = spring({ frame: frame - at * each, fps, config: { damping: 15, stiffness: 120 } })
  const zoom = interpolate(frame - at * each, [0, each], [1, 1.06])
  return (
    <AbsoluteFill>
      <ArtBackground art={scene.art} frames={scene.frames} />
      <div style={{ position: 'absolute', top: 230, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
        <Card image={scene.images[at]} width={560} style={{ transform: `scale(${zoom}) translateX(${(1 - enter) * 1000 * side}px) rotate(${interpolate(enter, [0, 1], [18, 2]) * side}deg)` }} />
      </div>
      <div style={{ position: 'absolute', top: 1080, left: 80, right: 80, textAlign: 'center' }}>
        <div style={rise(6)}><Title max={120} width={920}>{scene.title}</Title></div>
        <div style={{ ...rise(12), fontFamily: sans, fontWeight: 500, fontSize: 50, lineHeight: 1.28, color: TEXT, marginTop: 30, textWrap: 'balance' }}>{scene.text}</div>
      </div>
      <Sticker pose={scene.sticker} delay={24} box={{ left: scene.n % 2 ? 828 : 10, top: 650, width: 242, height: 260 }} />
    </AbsoluteFill>
  )
}

/** Quatro cartas com legenda */
export function Grid({ scene }: { scene: GridScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 190, left: 60, right: 60 }}><Title max={130} lines={1} width={960}>{scene.title}</Title></div>
      {scene.cards.map((c, i) => {
        const p = spring({ frame: frame - i * 5, fps, config: { damping: 14, stiffness: 140 } })
        return (
          <div key={c.image + i} style={{ position: 'absolute', left: i % 2 ? 560 : 150, top: i < 2 ? 350 : 965, width: 370, textAlign: 'center', transform: `translateY(${(1 - p) * 1400}px) rotate(${(1 - p) * 20}deg)` }}>
            <Card image={c.image} width={370} />
            <div style={{ fontFamily: condensed, fontWeight: 800, fontSize: 56, lineHeight: 1, color: GOLD, marginTop: 16 }}>{c.caption}</div>
          </div>
        )
      })}
      <Source>{scene.source}</Source>
    </AbsoluteFill>
  )
}

/** Votação: as opções numeradas (4, ou 2 no duelo) */
export function Vote({ scene }: { scene: VoteScene }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const cta = spring({ frame: frame - 26, fps, config: { damping: 12 } })
  const two = scene.cards.length === 2
  const width = two ? 450 : 390
  // Cada carta ganha destaque na sua vez
  const active = frame < 40 ? -1 : Math.floor((frame - 40) / (two ? 18 : 11)) % scene.cards.length
  return (
    <AbsoluteFill>
      <Glow />
      <div style={{ position: 'absolute', top: 190, left: 60, right: 60 }}><Title max={150} lines={1} width={960}>{scene.title}</Title></div>
      {scene.cards.map((image, i) => {
        const p = spring({ frame: frame - i * 5, fps, config: { damping: 14, stiffness: 140 } })
        const on = active === i
        return (
          <div key={image + i} style={{ position: 'absolute', left: two ? (i ? 560 : 70) : i % 2 ? 555 : 135, top: two ? 560 : i < 2 ? 365 : 935, width, transform: `translateY(${(1 - p) * 1400}px) rotate(${(1 - p) * 20}deg) scale(${on ? 1.04 : 1})` }}>
            <Card image={image} width={width} style={{ outline: on ? `8px solid ${GOLD}` : 'none' }} />
            <Badge size={two ? 150 : 96} style={two ? { position: 'absolute', top: 660, left: 150 } : { position: 'absolute', top: 80, left: -54 }}>{i + 1}</Badge>
          </div>
        )
      })}
      <div style={{ position: 'absolute', top: two ? 1420 : 1515, left: 40, right: 40, textAlign: 'center', fontFamily: condensed, fontWeight: 700, fontSize: 70, lineHeight: 1, color: TEXT, transform: `scale(${cta})` }}>
        {scene.callout}
      </div>
      {two && <Sticker pose={scene.sticker} delay={30} box={{ left: 440, top: 1210, width: 200, height: 195 }} />}
    </AbsoluteFill>
  )
}
