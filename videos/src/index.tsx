import { AbsoluteFill, Audio, Composition, Sequence, interpolate, registerRoot, staticFile, useCurrentFrame } from 'remotion'
import { Deck, Grid, Hook, Point, Vote } from './scenes/cards'
import { Clue, Countdown } from './scenes/guess'
import { Demo, Play } from './scenes/play'
import { Screen } from './scenes/screen'
import { Outro, Stats } from './scenes/texts'
import { Versus } from './scenes/versus'
import { INK, clamp } from './shared'
import type { Scene, VideoProps } from './types'

function SceneView({ scene }: { scene: Scene }) {
  switch (scene.type) {
    case 'hook': return <Hook scene={scene} />
    case 'deck': return <Deck scene={scene} />
    case 'vote': return <Vote scene={scene} />
    case 'stats': return <Stats scene={scene} />
    case 'point': return <Point scene={scene} />
    case 'grid': return <Grid scene={scene} />
    case 'play': return <Play scene={scene} />
    case 'versus': return <Versus scene={scene} />
    case 'clue': return <Clue scene={scene} />
    case 'countdown': return <Countdown scene={scene} />
    case 'screen': return <Screen scene={scene} />
    case 'outro': return <Outro scene={scene} />
  }
}

/** Clarão curto em cada corte */
function Flash() {
  const frame = useCurrentFrame()
  return <AbsoluteFill style={{ backgroundColor: '#ffe9b0', opacity: interpolate(frame, [0, 6], [0.45, 0], clamp) }} />
}

function Video({ scenes, sound }: VideoProps) {
  return (
    <AbsoluteFill style={{ backgroundColor: INK }}>
      {sound && <Audio src={staticFile(sound)} />}
      {scenes.map((s) => (
        <Sequence key={s.from} from={s.from} durationInFrames={s.frames}>
          <SceneView scene={s} />
          {s.demo && <Demo />}
          {s.from > 0 && <Sequence durationInFrames={7}><Flash /></Sequence>}
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}

const EMPTY: VideoProps = { name: '', bar: 66, total: 66, sound: '', scenes: [] }

// O roteiro já preparado chega por inputProps (scripts/make.mjs)
registerRoot(() => (
  <Composition
    id="Video"
    component={Video}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={EMPTY.total}
    defaultProps={EMPTY}
    calculateMetadata={({ props }) => ({ durationInFrames: props.total })}
  />
))
