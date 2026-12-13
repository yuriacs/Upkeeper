/*
 * O rosto do Upkeeper no tutorial: cada fala tem uma expressão do mascote.
 * As imagens ficam em public/img/upkeeper (bustos em 256 px, poses em 640 px).
 */
export type Mood =
  | 'happy'
  | 'thinking'
  | 'smug'
  | 'surprised'
  | 'sad'
  | 'angry'
  | 'sleepy'
  | 'celebrating'

export type Pose = 'pointing' | 'hourglass' | 'error-card' | 'trophy'

export const MOODS: Mood[] = ['happy', 'thinking', 'smug', 'surprised', 'sad', 'angry', 'sleepy', 'celebrating']

export const mascot = (name: Mood | Pose) => `/img/upkeeper/${name}.webp`

/** Expressão de cada passo; os que não estão aqui usam a de professor (thinking) */
const BY_STEP: Record<string, Mood> = {
  hello: 'happy',
  'no-lands': 'surprised',
  bottom: 'happy',
  phases: 'happy',
  permanent: 'happy',
  opp1: 'smug',
  untap2: 'smug',
  land2: 'happy',
  creature: 'happy',
  opp2: 'smug',
  'shock-intro': 'smug',
  'target-corpse': 'surprised',
  graveyard: 'sad',
  damage3: 'angry',
  opp3: 'surprised',
  'opp-attack': 'smug',
  'block-result': 'sad',
  'opp-end': 'sleepy',
  draw5: 'sad',
  trick: 'happy',
  lethal: 'surprised',
  win: 'celebrating',
}

export const moodOf = (stepId: string): Mood => BY_STEP[stepId] ?? 'thinking'
