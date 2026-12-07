/** Cubos e draft de cubo: tipos e mensagens de erro (os códigos vêm de cubes/views.py e cubes/draft.py) */
import { ApiError } from './api'
import type { useT } from './i18n'

export type CubeKind = 'classic' | 'commander'

export type CubeSummary = { id: number; name: string; kind: CubeKind; size: number; source: string; updated_at: string }

/** Carta do cubo como o draft mostra (cubes.services.snapshot) */
export type CubeCard = {
  id: number
  name: string
  image: string
  back: string
  type: string
  mana: string
  cmc: number
  colors: string
  cmd: boolean
}

export type CubeDetail = CubeSummary & { cards: CubeCard[]; commanders: number }

export type DraftOptions = { packs: number; size: number; commanders: number }

export type DraftSummary = {
  code: string
  cube: string
  kind: CubeKind
  status: DraftStatus
  players: string[]
  host: boolean
  deck: boolean
  created_at: string
}

export type DraftStatus = 'lobby' | 'drafting' | 'building'

/** Carta no draft: o índice no cubo é o que se manda ao escolher ou montar o deck */
export type DraftCard = CubeCard & { idx: number }

export type DraftDeck = { name: string; main: number[]; commanders: number[]; basics: Record<string, number> }

export type DraftView = {
  code: string
  status: DraftStatus
  host: number
  you: number
  seated: boolean
  cube: { id: number; name: string; kind: CubeKind }
  options: DraftOptions
  cube_size: number
  round: number
  direction: 1 | -1
  players: { uid: number; name: string; online: boolean; picks: number; waiting: number; deck: boolean }[]
  pack: DraftCard[] | null
  queue: number
  picks: DraftCard[]
  deck: DraftDeck | null
}

/** Limites (os mesmos de cubes/draft.py) */
export const DRAFT_LIMITS = { packs: [1, 5], size: [5, 20], commanders: [0, 5], players: 8 } as const

const ERRORS: Record<string, string> = {
  bad_name: 'Give the cube a name.',
  bad_kind: 'Choose the cube format.',
  too_many_cubes: 'You already have 20 cubes. Delete one first.',
  too_many_drafts: 'You already have 5 open drafts. Delete one in “Your drafts” first.',
  cube_too_small: 'The cube does not have enough cards for so many players and packs. Use fewer packs or smaller packs.',
  not_enough_commanders: 'The cube does not have enough commanders for every pack. Lower the commanders per pack.',
  not_host: 'Only whoever opened the draft can do that.',
  already_started: 'The draft has already started.',
  cannot_leave: 'You cannot leave the draft now.',
  draft_closed: 'The draft has already started or is full: you can only watch.',
  not_drafting: 'The draft is not picking cards now.',
  no_pack: 'There is no pack waiting for that player.',
  not_in_pack: 'That card is not in the pack anymore.',
  not_building: 'The draft is not building decks now.',
  bad_deck: 'That deck is not valid.',
  need_commander: 'Choose one or two commanders from your picks.',
}

/** Mensagem de um código de erro do draft (WebSocket) */
export const draftMessage = (t: ReturnType<typeof useT>, code: string) => t(ERRORS[code] ?? 'Something went wrong. Try again.')

export const cubeError = (t: ReturnType<typeof useT>, err: unknown) =>
  err instanceof ApiError
    ? err.status === 404
      ? t('Cube not found.')
      : t(ERRORS[err.message] ?? err.message)
    : t('Something went wrong. Try again.')

/** Cores (W U B R G) e incolor, para separar as escolhas */
export const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G', 'M', 'C'] as const
export const colorGroup = (c: CubeCard) => (c.colors.length > 1 ? 'M' : c.colors || 'C')
