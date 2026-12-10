/*
 * Atalhos de carta (backend: tables/card_actions.py). O servidor lê o texto oficial e manda, em
 * cada carta, a lista do que dá para fazer com um clique; aqui ficam o texto dos botões e a busca
 * da imagem da ficha no Scryfall.
 */
import type { TableCard } from '../../hooks/useTableSocket'
import { CARD_COLORS, type CardColor, type CardSpec } from '../../lib/cardRender'
import { counterLabel } from './tableUtils'

/** Custo do texto e, nos modos de "Choose one", `mode` (usar qualquer um gasta a mágica) */
type Cost = { sac?: boolean; life?: number; tap?: boolean; mode?: boolean }
export type CardAct = Cost &
  (
    | {
        k: 'search'
        n: number
        upto?: boolean
        basic?: boolean
        sub?: string[]
        types?: string[]
        /** Para onde vai cada carta escolhida (a última vale para as que sobrarem) */
        to: ('field' | 'field_tapped' | 'hand' | 'top')[]
        noshuffle?: boolean
      }
    /** n = 0: a quantidade depende do jogo (X, "for each..."), o jogador diz quantas */
    | { k: 'tokens'; n: number; name: string; p?: string; t?: string; c?: string; tapped?: boolean }
    | { k: 'counters'; n: number; other?: boolean }
    | { k: 'draw' | 'mill' | 'scry' | 'surveil' | 'gain'; n: number }
    /** gain_x: "each opponent loses X life and you gain X life" */
    | { k: 'drain'; n: number; gain?: number; gain_lost?: boolean; gain_x?: boolean }
    | { k: 'wipe'; to: 'graveyard' | 'exile'; what: string[]; other?: boolean }
    /**
     * Numa carta do campo escolhida pelo jogador (de quem: `ctl`, se o texto pede; `token`: só
     * fichas). n = 0 pergunta quantos (marcadores) ou quantas vezes (+N/+N "for each")
     */
    | {
        k: 'target'
        do: 'destroy' | 'exile' | 'bounce' | 'tap' | 'untap' | 'counters' | 'pump' | 'copy' | 'blink' | 'tuck'
        what: string[]
        ctl?: 'opp' | 'you'
        n?: number
        c?: string
        /** +N/+N até o fim do turno */
        p?: number
        t?: number
        token?: boolean
        /** Sai e volta virada */
        tapped?: boolean
        /** Para o grimório do dono: topo, fundo ou embaralhada nele */
        pos?: 'top' | 'bottom' | 'shuffle'
      }
    /** Na própria carta (ela no campo): marcadores, +N/+N até o fim do turno, cópia */
    | { k: 'self'; do: 'counters' | 'pump' | 'copy'; n?: number; c?: string; p?: number; t?: number }
    /** +N/+N até o fim do turno nas suas criaturas (other: menos esta), nas dos oponentes ou em todas */
    | { k: 'team'; do: 'pump'; p: number; t: number; who?: 'opp' | 'all'; other?: boolean }
    /** Dano num jogador escolhido; n = 0 pergunta quanto */
    | { k: 'damage'; n: number }
    /** Um jogador escolhido perde vida (e você ganha `gain`) */
    | { k: 'lose'; n: number; gain?: number }
    /** Cartas escolhidas no seu cemitério, para a mão ou para o campo */
    | { k: 'regrow'; n: number; to: 'hand' | 'field' | 'field_tapped'; types?: string[]; upto?: boolean }
    | { k: 'look'; n: number }
    /** Exilar do topo do seu grimório (para jogar depois); n = 0 pergunta quantas */
    | { k: 'impulse'; n: number }
    /**
     * Anular o topo da pilha: `what` (tipos que servem, "noncreature"...), `ability` (só
     * habilidade), `any` (mágica ou habilidade), `ctl` "opp" (não pode ser sua), `to` "exile"
     */
    | { k: 'counter'; what?: string[]; ability?: boolean; any?: boolean; ctl?: 'opp'; to?: 'exile' }
    /** Virar o monarca ou pegar a iniciativa (a carta de ajuda vem para o seu campo) */
    | { k: 'helper'; name: string }
    /** Desvirar tudo de um tipo que você controla (other: menos esta) */
    | { k: 'untap'; what: string[]; other?: boolean }
  )

type T = (s: string, v?: Record<string, string | number>) => string

const dest = (t: T, to: string) =>
  ({
    field: t('onto the battlefield'),
    field_tapped: t('onto the battlefield tapped'),
    hand: t('into your hand'),
    top: t('on top of your library'),
  })[to] ?? to

/** O que a busca procura: "basic land", "Forest or Plains", "creature", "card" */
export function searchWhat(t: T, act: Extract<CardAct, { k: 'search' }>): string {
  if (act.sub?.length) return act.sub.join(' / ')
  if (act.basic) return t('basic land')
  if (act.types?.length) return act.types.map((k) => typeName(t, k)).join(' / ')
  return t('card')
}

export const typeName = (t: T, k: string) =>
  ({
    noncreature: t('noncreature'),
    battle: t('battle'),
    land: t('land'),
    creature: t('creature'),
    artifact: t('artifact'),
    enchantment: t('enchantment'),
    instant: t('instant'),
    sorcery: t('sorcery'),
    planeswalker: t('planeswalker'),
    nonland: t('nonland permanent'),
    permanent: t('permanent'),
  })[k] ?? k

/** O alvo: "criatura / artefato", com "de um oponente" ou "sua" quando o texto pede */
function targetWhat(t: T, act: Extract<CardAct, { k: 'target' }>): string {
  const what = act.what.map((k) => typeName(t, k)).join(' / ')
  if (act.ctl === 'opp') return t('{what} an opponent controls', { what })
  if (act.ctl === 'you') return t('{what} you control', { what })
  return what
}

/** "+2/+2", "-3/-1", "+1/+0" */
export const ptText = (p: number, tough: number) => `${p < 0 ? '' : '+'}${p}/${tough < 0 ? '' : '+'}${tough}`

/** Texto do botão: o que acontece ao clicar */
export function actLabel(t: T, act: CardAct): string {
  switch (act.k) {
    case 'search': {
      const n = act.upto ? t('up to {n}', { n: act.n }) : String(act.n)
      const where =
        act.to.length > 1
          ? t('1 onto the battlefield tapped, 1 into your hand')
          : dest(t, act.to[0])
      return t('Search {n} {what}, put {where}', { n, what: searchWhat(t, act), where })
    }
    case 'tokens': {
      const what = act.p ? `${act.p}/${act.t} ${act.name}` : act.name
      return act.n ? t('Create {n} {what} token(s)', { n: act.n, what }) : t('Create X {what} tokens', { what })
    }
    case 'counters':
      return act.other
        ? t('{n} +1/+1 counter(s) on each other creature you control', { n: act.n })
        : t('{n} +1/+1 counter(s) on each creature you control', { n: act.n })
    case 'draw':
      return act.n ? t('Draw {n} card(s)', { n: act.n }) : t('Draw X cards')
    case 'mill':
      return t('Mill {n} card(s)', { n: act.n })
    case 'scry':
      return t('Scry {n}', { n: act.n })
    case 'surveil':
      return t('Surveil {n}', { n: act.n })
    case 'gain':
      return act.n ? t('Gain {n} life', { n: act.n }) : t('Gain X life')
    case 'drain': {
      const n = act.n || 'X'
      if (act.gain_x) return t('Each opponent loses X life, you gain X')
      return act.gain_lost
        ? t('Each opponent loses {n} life, you gain what they lost', { n })
        : act.gain
          ? t('Each opponent loses {n} life, you gain {g}', { n, g: act.gain })
          : t('Each opponent loses {n} life', { n })
    }
    case 'wipe': {
      const what = act.what.map((k) => typeName(t, k)).join(' / ')
      if (act.to === 'exile') return act.other ? t('Exile all other: {what}', { what }) : t('Exile all: {what}', { what })
      return act.other ? t('Destroy all other: {what}', { what }) : t('Destroy all: {what}', { what })
    }
    case 'target': {
      const what = targetWhat(t, act)
      switch (act.do) {
        case 'destroy':
          return t('Destroy target {what}', { what })
        case 'exile':
          return t('Exile target {what}', { what })
        case 'bounce':
          return t('Return target {what} to its owner’s hand', { what })
        case 'tap':
          return t('Tap target {what}', { what })
        case 'untap':
          return t('Untap target {what}', { what })
        case 'counters':
          return act.n
            ? t('{n} {counter} counter(s) on target {what}', { n: act.n, counter: counterLabel(t, act.c ?? '+1/+1'), what })
            : t('X {counter} counters on target {what}', { counter: counterLabel(t, act.c ?? '+1/+1'), what })
        case 'pump': {
          const pt = ptText(act.p ?? 0, act.t ?? 0)
          return act.n === 0
            ? t('{pt} × X until end of turn on target {what}', { pt, what })
            : t('{pt} until end of turn on target {what}', { pt, what })
        }
        case 'copy':
          if (act.token) return t('Populate: copy a creature token you control')
          return act.n && act.n > 1
            ? t('Create {n} token copies of target {what}', { n: act.n, what })
            : t('Create a token copy of target {what}', { what })
        case 'blink':
          return act.tapped
            ? t('Exile target {what} and return it tapped', { what })
            : t('Exile target {what} and return it to the battlefield', { what })
        case 'tuck':
          if (act.pos === 'shuffle') return t('Shuffle target {what} into its owner’s library', { what })
          return act.pos === 'top'
            ? t('Put target {what} on top of its owner’s library', { what })
            : t('Put target {what} on the bottom of its owner’s library', { what })
      }
      return what
    }
    case 'self':
      switch (act.do) {
        case 'counters':
          return act.n
            ? t('{n} {counter} counter(s) on this card', { n: act.n, counter: counterLabel(t, act.c ?? '+1/+1') })
            : t('X {counter} counters on this card', { counter: counterLabel(t, act.c ?? '+1/+1') })
        case 'pump': {
          const pt = ptText(act.p ?? 0, act.t ?? 0)
          return act.n === 0
            ? t('This card gets {pt} × X until end of turn', { pt })
            : t('This card gets {pt} until end of turn', { pt })
        }
        case 'copy':
          return act.n && act.n > 1
            ? t('Create {n} token copies of this card', { n: act.n })
            : t('Create a token copy of this card')
      }
      return ''
    case 'team': {
      const pt = ptText(act.p, act.t)
      if (act.who === 'all') return t('All creatures get {pt} until end of turn', { pt })
      if (act.who === 'opp') return t('Creatures your opponents control get {pt} until end of turn', { pt })
      return act.other
        ? t('Other creatures you control get {pt} until end of turn', { pt })
        : t('Creatures you control get {pt} until end of turn', { pt })
    }
    case 'damage':
      return act.n ? t('{n} damage to a player', { n: act.n }) : t('X damage to a player')
    case 'lose': {
      const n = act.n || 'X'
      return act.gain
        ? t('A player loses {n} life, you gain {g}', { n, g: act.gain })
        : t('A player loses {n} life', { n })
    }
    case 'regrow': {
      const what = act.types?.length ? act.types.map((k) => typeName(t, k)).join(' / ') : t('card')
      const n = act.upto ? t('up to {n}', { n: act.n }) : String(act.n)
      return t('Return {n} {what} from your graveyard {where}', { n, what, where: dest(t, act.to) })
    }
    case 'look':
      return t('Look at the top {n} card(s)', { n: act.n })
    case 'impulse':
      return act.n ? t('Exile the top {n} card(s) of your library', { n: act.n }) : t('Exile the top X cards of your library')
    case 'counter': {
      const what = act.what?.map((k) => typeName(t, k)).join(' / ')
      const label = act.ability
        ? t('Counter the ability on top of the stack')
        : act.any
          ? t('Counter the top of the stack')
          : what
            ? t('Counter the spell on top of the stack ({what})', { what })
            : t('Counter the spell on top of the stack')
      return act.to === 'exile' ? t('{action}, exiling it', { action: label }) : label
    }
    case 'helper':
      return act.name === 'The Initiative' ? t('Take the initiative') : t('Become the monarch')
    case 'untap': {
      const what = act.what.map((k) => typeName(t, k)).join(' / ')
      return act.other ? t('Untap all your other: {what}', { what }) : t('Untap all your: {what}', { what })
    }
  }
}

/** O alvo é um jogador (dano, perder vida), não uma carta do campo */
export const targetsPlayer = (act: CardAct) => act.k === 'damage' || act.k === 'lose'

/** Pede para escolher uma carta do campo (ou um jogador, no dano) antes de usar */
export const needsTarget = (act: CardAct) => act.k === 'target' || targetsPlayer(act)

/** Quantidade que depende do jogo (X, "for each..."): pergunta antes de usar */
export const needsAmount = (act: CardAct) => {
  switch (act.k) {
    case 'tokens':
    case 'damage':
    case 'draw':
    case 'gain':
    case 'drain':
    case 'lose':
    case 'impulse':
      return !act.n
    case 'target':
    case 'self':
      return act.n === 0 // marcadores X, ou +N/+N "for each" (quantas vezes)
  }
  return false
}

/** Custo que vem junto ("sacrifica", "paga 1 de vida", "vira") */
export function costLabel(t: T, act: CardAct): string {
  return [
    act.tap && !act.sac ? t('tap') : '',
    act.life ? t('pay {n} life', { n: act.life }) : '',
    act.sac ? t('sacrifice') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Mágicas usam o atalho da mão; permanentes, do campo */
export const isSpell = (card: TableCard) => !!card.types?.some((k) => k === 'instant' || k === 'sorcery')

/** Atinge outros jogadores (pede confirmação): destruir tudo, drenar, -N/-N nas criaturas de todos */
export const affectsOthers = (act: CardAct) =>
  act.k === 'wipe' || act.k === 'drain' || (act.k === 'team' && !!act.who)

type ScryFace = { name: string; oracle_id?: string; image_uris?: { normal: string } }
type ScryToken = ScryFace & { card_faces?: ScryFace[] }
/** Ficha achada: a imagem e qual ficha é (para a arte personalizada do jogador) */
export type FoundToken = { image: string; oracleId?: string }

/**
 * Imagem da face com esse nome. A busca pelo nome exato também traz fichas de duas faces
 * ("Dinosaur // Treasure"): a imagem tem que ser a da face "Treasure", não a da primeira.
 */
function faceImage(c: ScryToken, name: string): FoundToken | null {
  if (c.name === name && c.image_uris) return { image: c.image_uris.normal, oracleId: c.oracle_id }
  const face = c.card_faces?.find((f) => f.name === name)
  const image = face?.image_uris?.normal ?? (c.name === name ? (c.card_faces?.[0]?.image_uris?.normal ?? null) : null)
  return image ? { image, oracleId: face?.oracle_id ?? c.oracle_id } : null
}

/** O que o atalho sabe da ficha, para o jogador montar a sua quando o Scryfall não a tem */
export function tokenDraft(act: Extract<CardAct, { k: 'tokens' }>): Partial<CardSpec> {
  const colors = [...(act.c ?? '').toUpperCase()].filter((c): c is CardColor => (CARD_COLORS as readonly string[]).includes(c))
  return {
    name: act.name,
    type: act.p ? `Creature — ${act.name}` : '',
    colors,
    power: act.p ?? '',
    toughness: act.t ?? '',
  }
}

/** Imagem de uma ficha com esse nome (e, se der, a mesma força/resistência e cor) no Scryfall */
export async function findTokenImage(act: Extract<CardAct, { k: 'tokens' }>): Promise<FoundToken | null> {
  const name = `!"${act.name}"`
  const pt = act.p ? ` pow=${act.p} tou=${act.t}` : ''
  const color = act.c ? ` c=${act.c === 'c' ? 'c' : act.c}` : ''
  for (const q of [`t:token ${name}${pt}${color}`, `t:token ${name}${pt}`, `t:token ${name}`]) {
    try {
      const r = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=art`, {
        headers: { Accept: 'application/json' },
      })
      if (!r.ok) continue
      const data: { data?: ScryToken[] } = await r.json()
      const cards = data.data ?? []
      // Fichas de uma face só primeiro; as de duas faces só se não houver outra
      const single = cards.find((c) => c.name === act.name && c.image_uris)
      if (single?.image_uris) return { image: single.image_uris.normal, oracleId: single.oracle_id }
      for (const c of cards) {
        const found = faceImage(c, act.name)
        if (found) return found
      }
    } catch {
      return null
    }
  }
  return null
}
