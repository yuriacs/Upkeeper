/** O que scripts/lib/formats.mjs entrega: a lista de cenas, com começo e duração em quadros */
type Base = { from: number; frames: number; bars: number; demo?: boolean; sticker?: string }
export type PlayView = {
  lives: { seat: number; life: number }[]
  field: { id: string; x: number; y: number; tapped: boolean; image: string; attached: boolean }[]
}
export type PlayStep = PlayView & { kicker: string; text: string; who: string; seat: number; image: string | null }

export type HookScene = Base & { type: 'hook'; title: string; cards: string[]; mystery?: boolean; right?: boolean }
export type DeckScene = Base & {
  type: 'deck'; n?: number; title: string; subtitle: string; colors: string; mana: string[]; image: string; art: string; facts: string
}
export type VoteScene = Base & { type: 'vote'; title: string; callout: string; cards: string[] }
export type StatsScene = Base & { type: 'stats'; title: string; rows: { value: string; label: string }[]; art?: string; source?: string }
export type PointScene = Base & { type: 'point'; n: number; title: string; text: string; images: string[]; art: string }
export type GridScene = Base & { type: 'grid'; title: string; cards: { image: string; caption: string }[]; source?: string }
export type PlayScene = Base & {
  type: 'play'; turn: number; active: number; players: { seat: number; name: string }[]; before: PlayView; steps: PlayStep[]
}
export type VersusScene = Base & {
  type: 'versus'; title: string; cards: string[]; names: string[]; rows: { label: string; values: string[]; winner: number }[]; source?: string
}
export type ClueScene = Base & { type: 'clue'; n: number; clues: string[] }
export type CountdownScene = Base & { type: 'countdown'; title: string }
export type ScreenScene = Base & {
  type: 'screen'; title: string; video: string; width: number; height: number; start: number; seconds: number; rate: number; focus: { x: number; y: number; zoom: number } | null
}
export type OutroScene = Base & { type: 'outro'; title: string }
export type Scene = HookScene | DeckScene | VoteScene | StatsScene | PointScene | GridScene | PlayScene | VersusScene | ClueScene | CountdownScene | ScreenScene | OutroScene

export type VideoProps = { name: string; bar: number; total: number; sound: string; scenes: Scene[] }
