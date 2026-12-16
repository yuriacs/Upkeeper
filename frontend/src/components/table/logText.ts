/*
 * Texto de cada evento do registro da mesa ("ana moveu Island da mão para o cemitério"). Fica
 * fora da página da mesa para a página de rever a partida usar sem carregar a mesa inteira.
 */
import type { LogItem } from '../../hooks/useTableSocket'
import { achievementName } from '../../lib/achievements'
import { fmtClock } from '../../lib/duration'
import { ordinal } from '../../lib/i18n'
import { helperByName, helperLabel } from './helpers'
import { ptText, typeName } from './cardActs'
import { parseSymbol } from '../../lib/mySymbols'
import { symbolLabel, zoneLabel } from './tableUtils'

/** Avisos da mesa (turno, quem entrou ou saiu, votações, fim da partida): no registro ficam em azul */
const NOTICES = new Set([
  'joined', 'abandoned', 'restored', 'concede', 'team', 'afk', 'back',
  'roll_start', 'turn', 'game_over', 'new_game',
  'end_request', 'end_cancel', 'end_rejected', 'end_confirmed',
  'close_request', 'close_cancel', 'close_rejected', 'close_confirmed',
])
export const isNotice = (e: LogItem) => NOTICES.has(e.kind)

export type T = (s: string, v?: Record<string, string | number>) => string

/** A ação como frase sem o nome de quem fez ("moveu Island da mão para o cemitério"), para o desfazer. */
export function actionText(t: T, e: LogItem): string {
  if (e.kind === 'action') {
    const silent: Record<string, string> = {
      move: t('moved a card on the battlefield'),
      place_many: t('moved cards on the battlefield'),
      arrange: t('arranged their battlefield'),
      lock: t('locked or unlocked a card'),
      toggle_stats: t('changed a power/toughness counter'),
      reorder_top: t('reordered the top of the library'),
    }
    return silent[e.text ?? ''] ?? t('their last action')
  }
  const full = logText(t, e)
  // Tira "ana " / "ana: " do começo (o nome já está na frase de quem desfez)
  return full.startsWith(`${e.who}: `)
    ? full.slice(e.who.length + 2)
    : full.startsWith(`${e.who} `)
      ? full.slice(e.who.length + 1)
      : full
}

/** Resumo do atalho de carta no log */
function actShort(t: T, act: string, n: number, how?: string, e?: LogItem): string {
  // +N/+N até o fim do turno: o registro traz quanto (p e t)
  const pt = e?.p !== undefined && e?.t !== undefined ? ptText(e.p, e.t) : ''
  if (how === 'pump') return t('{pt} until end of turn', { pt })
  if (act === 'self')
    return (
      {
        counters: t('{n} counter(s) on itself', { n }),
        copy: t('token copy'),
      }[how ?? ''] ?? act
    )
  if (act === 'target')
    return (
      {
        destroy: t('destroy'),
        exile: t('exile'),
        bounce: t('return to hand'),
        tap: t('tap the target'),
        untap: t('untap the target'),
        counters: t('{n} counter(s)', { n }),
        copy: t('token copy'),
        blink: t('exile and return'),
        tuck: t('into the library'),
      }[how ?? ''] ?? act
    )
  if (act === 'helper') return how === 'initiative' ? t('take the initiative') : t('become the monarch')
  if (act === 'untap')
    return t('untap all your: {what}', { what: (how ?? '').split('/').map((k) => typeName(t, k)).join(' / ') })
  return (
    {
      damage: t('{n} damage', { n }),
      lose: t('lose {n} life', { n }),
      regrow: t('return from the graveyard'),
      look: t('look at the top {n}', { n }),
      search: t('search the library'),
      tokens: t('{n} token(s)', { n }),
      counters: t('+1/+1 counters on their creatures'),
      draw: t('draw {n}', { n }),
      mill: t('mill {n}', { n }),
      scry: t('scry {n}', { n }),
      surveil: t('surveil {n}', { n }),
      gain: t('gain {n} life', { n }),
      drain: t('each opponent loses {n} life', { n }),
      wipe: t('board wipe'),
      impulse: t('exile the top {n}', { n }),
      counter: t('counter'),
    }[act] ?? act
  )
}

/** "ana venceu!" ou, numa dupla (nomes juntos com " & "), "ana & caio venceram!" */
export function wonText(t: T, name: string): string {
  return name.includes(' & ') ? t('{names} win!', { names: name }) : t('{name} won!', { name })
}

export function logText(t: T, e: LogItem): string {
  const who = e.who
  // Ação na carta de outro jogador: "ana virou Sol Ring de beto"
  const named = e.card ?? t('a card')
  const card = e.owner && e.owner !== who ? t('{owner}’s {card}', { owner: e.owner, card: named }) : named
  switch (e.kind) {
    case 'joined':
      return t('{who} sat down', { who })
    case 'end_request':
      return e.winner
        ? t('{who} asked to end the game: {winner} won', { who, winner: e.winner })
        : t('{who} asked to end the game with no winner', { who })
    case 'end_cancel':
      return t('{who} gave up ending the game', { who })
    case 'close_request':
      return t('{who} asked to close the table', { who })
    case 'close_cancel':
      return t('{who} gave up closing the table', { who })
    case 'close_rejected':
      return t('{who} wants to keep playing (the table stays open)', { who })
    case 'close_confirmed':
      return t('{who} confirmed closing the table', { who })
    case 'end_rejected':
      return t('{who} did not confirm the end of the game', { who })
    case 'end_confirmed':
      return t('{who} confirmed the end of the game', { who })
    case 'abandoned':
      return t('{who} left the table (the seat is free)', { who })
    case 'restored':
      return t('{who} restored the table: the game continues where it stopped', { who })
    case 'deck':
      // Mesa com os decks escondidos até o primeiro turno: o dos outros vem sem nome
      return e.deck
        ? t('{who} loaded {deck} ({n} cards)', { who, deck: e.deck, n: e.n ?? 0 })
        : t('{who} loaded a deck ({n} cards)', { who, n: e.n ?? 0 })
    case 'reveal_deck':
      return t('{who} is playing {deck}', { who, deck: e.deck ?? '' })
    case 'draw':
      return e.n === 1 ? t('{who} drew a card', { who }) : t('{who} drew {n} cards', { who, n: e.n ?? 0 })
    case 'move':
      if (e.to === 'library')
        return e.position === 'bottom'
          ? t('{who} put {card} on the bottom of the library', { who, card })
          : t('{who} put {card} on top of the library', { who, card })
      if (e.down) return t('{who} put a card from {from} onto the battlefield face down', { who, from: zoneLabel(t, String(e.frm)) })
      return t('{who} moved {card} from {from} to {to}', {
        who,
        card,
        from: zoneLabel(t, String(e.frm)),
        to: zoneLabel(t, String(e.to)),
      })
    case 'tap':
      return t('{who} tapped {card}', { who, card })
    case 'untap':
      return t('{who} untapped {card}', { who, card })
    case 'untap_all':
      return t('{who} untapped everything', { who })
    case 'arrange':
      return t('{who} arranged their battlefield in rows', { who })
    case 'shuffle':
      return t('{who} shuffled the library', { who })
    case 'mulligan':
      return t('{who} took a mulligan', { who })
    case 'restart':
      return t('{who} restarted the game', { who })
    case 'life':
      return t('{who}: life {from} → {to}', { who, from: e.frm ?? '', to: e.to ?? '' })
    case 'counter':
      return t('{who}: {card} now has {n} {counter} counter(s)', { who, card, n: e.n ?? 0, counter: e.counter ?? '' })
    case 'tax':
      return t('{who}: commander tax for {card} is now +{n}', { who, card, n: e.n ?? 0 })
    case 'cmd_damage':
      return t('{who} has taken {n} commander damage from {source}', { who, n: e.n ?? 0, source: e.source ?? '' })
    case 'poison':
      return t('{who} has {n} poison counter(s)', { who, n: e.n ?? 0 })
    case 'search':
      return t('{who} is searching their library', { who })
    case 'card_action':
      if (typeof e.to === 'string' && e.to)
        return t('{who} used {card}: {action} → {target}', {
          who,
          card,
          action: actShort(t, e.act ?? '', e.n ?? 0, e.do, e),
          target: e.to,
        })
      return t('{who} used {card}: {action}', { who, card, action: actShort(t, e.act ?? '', e.n ?? 0, e.do, e) })
    case 'regrow_put':
      return t('{who} returned {cards} from the graveyard', { who, cards: e.text ?? '' })
    case 'search_put':
      return e.text
        ? t('{who} found {n} card(s) ({cards}) and shuffled', { who, n: e.n ?? 0, cards: e.text })
        : t('{who} found {n} card(s) and shuffled', { who, n: e.n ?? 0 })
    case 'look':
      return t('{who} looked at the top {n} card(s) of their library', { who, n: e.n ?? 0 })
    case 'reveal':
      if (e.cards && e.cards.length > 1)
        return t('{who} revealed the top {n} cards: {cards}', {
          who,
          n: e.cards.length,
          cards: e.cards.map((c) => c.name).join(', '),
        })
      return t('{who} revealed {card}', { who, card })
    case 'draw_to': {
      const where = {
        graveyard: t('to the graveyard'),
        exile: t('to exile'),
        facedown: t('to the facedown pile'),
        hand: t('to their hand'),
        battlefield: t('onto the battlefield'),
        battlefield_down: t('onto the battlefield face down'),
      }[String(e.to)]
      const what = e.text ? ` (${e.text})` : ''
      return e.position === 'bottom'
        ? t('{who} put {n} card(s) from the bottom of the library {where}', { who, n: e.n ?? 0, where: where ?? '' }) +
            what
        : t('{who} put {n} card(s) from the top of the library {where}', { who, n: e.n ?? 0, where: where ?? '' }) +
            what
    }
    case 'top_revealed':
      return t('{who} is playing with the top of the library revealed', { who })
    case 'top_hidden':
      return t('{who} stopped revealing the top of the library', { who })
    case 'scoop':
      return t('{who} scooped: all their cards went back to the library', { who })
    case 'shake':
      return t('{who} shook {card}', { who, card })
    case 'invert':
      return t('{who} turned {card} upside down', { who, card })
    case 'uninvert':
      return t('{who} turned {card} right side up', { who, card })
    case 'highlight':
      return t('{who} highlighted {card}', { who, card })
    case 'note':
      return e.text
        ? t('{who} wrote on {card}: “{text}”', { who, card, text: e.text })
        : t('{who} removed the note from {card}', { who, card })
    case 'zone_counter':
      return t('{who}: {card} ({zone}) now has {n} {counter} counter(s)', {
        who,
        card,
        zone: zoneLabel(t, String(e.frm ?? '')).toLowerCase(),
        n: e.n ?? 0,
        counter: e.counter ?? '',
      })
    case 'zone_note':
      return e.text
        ? t('{who} wrote on {card} ({zone}): “{text}”', {
            who,
            card,
            zone: zoneLabel(t, String(e.frm ?? '')).toLowerCase(),
            text: e.text,
          })
        : t('{who} removed the note from {card}', { who, card })
    case 'random_hand':
      return e.to === 'graveyard'
        ? t('{who} discarded at random ({n} in hand): {card}', { who, n: e.n ?? 0, card })
        : e.to === 'exile'
          ? t('{who} exiled at random from their hand ({n} in hand): {card}', { who, n: e.n ?? 0, card })
          : t('{who} revealed a random card from their hand ({n} in hand): {card}', { who, n: e.n ?? 0, card })
    case 'attractions':
      return e.n
        ? t('{who} set up an Attraction deck with {n} card(s)', { who, n: e.n })
        : t('{who} removed their Attraction deck', { who })
    case 'attraction_open':
      return t('{who} opened an Attraction: {card}', { who, card })
    case 'visit':
      return e.cards?.length
        ? t('{who} rolled {n} to visit Attractions: {cards}', {
            who,
            n: e.n ?? 0,
            cards: e.cards.map((c) => c.name).join(', '),
          })
        : t('{who} rolled {n} to visit Attractions: none lit', { who, n: e.n ?? 0 })
    case 'cast':
      return t('{who} cast {card}', { who, card })
    case 'ability':
      return e.card
        ? e.text
          ? t('{who} put an ability of {card} on the stack: {text}', { who, card, text: e.text })
          : t('{who} put an ability of {card} on the stack', { who, card })
        : t('{who} put an ability on the stack: {text}', { who, text: e.text ?? '' })
    case 'resolve':
      return e.to === 'battlefield'
        ? t('{who} resolved {card}: it entered the battlefield', { who, card })
        : e.to === 'graveyard'
          ? t('{who} resolved {card}', { who, card })
          : t('{who} resolved an ability: {card}', { who, card: e.card ?? e.text ?? '' })
    case 'unstack':
      return e.to === 'hand'
        ? t('{who} returned {card} from the stack to its owner’s hand', { who, card })
        : e.to === 'exile'
          ? t('{who} exiled {card} from the stack', { who, card })
          : e.to === 'library'
            ? t('{who} put {card} from the stack on top of its owner’s library', { who, card })
            : e.to === 'graveyard'
              ? t('{who} countered {card}', { who, card })
              : t('{who} countered an ability: {card}', { who, card: e.card ?? e.text ?? '' })
    case 'planes':
      return e.n
        ? t('{who} set up a planar deck with {n} card(s), starting on {card}', { who, n: e.n, card })
        : t('{who} removed the planar deck', { who })
    case 'planeswalk':
      return t('{who} planeswalked to {card}', { who, card })
    case 'planar_roll': {
      const cost = e.n ? t(' (cost {n})', { n: e.n }) : ''
      return e.what === 'walk'
        ? t('{who} rolled the planar die{cost}: planeswalk to {card}', { who, cost, card })
        : e.what === 'chaos'
          ? t('{who} rolled the planar die{cost}: chaos ({card})', { who, cost, card })
          : t('{who} rolled the planar die{cost}: blank', { who, cost })
    }
    case 'schemes':
      return e.n
        ? t('{who} set up a scheme deck with {n} card(s)', { who, n: e.n })
        : t('{who} removed their scheme deck', { who })
    case 'scheme':
      return e.what === 'ongoing'
        ? t('{who} set an ongoing scheme in motion: {card}', { who, card })
        : t('{who} set a scheme in motion: {card}', { who, card })
    case 'abandon_scheme':
      return t('{who} abandoned {card}', { who, card })
    case 'symbol':
      return t('{who} marked {card}: {symbol}', { who, card, symbol: [parseSymbol(e.text ?? '')?.emoji, symbolLabel(t, e.text ?? '')].filter(Boolean).join(' ') })
    case 'face_down':
      return t('{who} turned {card} face down', { who, card })
    case 'face_up':
      return t('{who} turned {card} face up', { who, card })
    case 'flip':
      return t('{who} turned {card} to its other face', { who, card })
    case 'control':
      return t('{who} gave control of {card} to {to}', { who, card, to: e.to ?? '' })
    case 'helper': {
      const h = helperByName(e.card ?? '')
      const name = h ? helperLabel(t, h.key) : (e.card ?? '')
      return e.owner
        ? t('{who} took {card} from {owner}', { who, card: name, owner: e.owner })
        : t('{who} put {card} on the battlefield', { who, card: name })
    }
    case 'control_ask':
      return t('{who} asked {to} for control of {card}', { who, card, to: e.to ?? '' })
    case 'control_no':
      return t('{who} kept control of {card} (asked by {to})', { who, card, to: e.to ?? '' })
    case 'show_hand':
      if (e.spectators) return t('{who} is showing their hand to spectators', { who })
      return e.target
        ? t('{who} is showing their hand to {target}', { who, target: e.target })
        : t('{who} is showing their hand to everyone', { who })
    case 'hide_hand':
      if (e.spectators) return t('{who} stopped showing their hand to spectators', { who })
      return e.target
        ? t('{who} stopped showing their hand to {target}', { who, target: e.target })
        : t('{who} stopped showing their hand', { who })
    case 'concede':
      return e.target
        ? t('{who} and {target} conceded and are out of the game ({place})', { who, target: e.target, place: ordinal(e.n ?? 0) })
        : t('{who} conceded and is out of the game ({place})', { who, place: ordinal(e.n ?? 0) })
    case 'team':
      return t('{who} joined team {n}', { who, n: e.n ?? 1 })
    case 'afk':
      return e.target ? t('{who} marked {target} as away', { who, target: e.target }) : t('{who} is away', { who })
    case 'back':
      return e.target ? t('{who} marked {target} as back', { who, target: e.target }) : t('{who} is back', { who })
    case 'attach':
      return t('{who} attached {card} to {to}', { who, card, to: e.to ?? t('a card') })
    case 'detach':
      return t('{who} detached {card}', { who, card })
    case 'tap_many':
      return t('{who} tapped {n} cards', { who, n: e.n ?? 0 })
    case 'untap_many':
      return t('{who} untapped {n} cards', { who, n: e.n ?? 0 })
    case 'move_many':
      return (
        t('{who} moved {n} cards to {to}', {
          who,
          n: e.n ?? 0,
          to:
            e.to === 'library'
              ? e.position === 'bottom'
                ? e.random
                  ? t('Bottom of library (random order)')
                  : t('Bottom of library')
                : e.random
                  ? t('Top of library (random order)')
                  : t('Top of library')
              : zoneLabel(t, String(e.to)),
        }) + (e.text ? ` (${e.text})` : '')
      )
    case 'target': {
      const target =
        e.to_owner && e.to_owner !== who && e.to_ref
          ? t('{owner}’s {card}', { owner: e.to_owner, card: e.to ?? t('a card') })
          : (e.to ?? t('a card'))
      if (e.refs) return t('{who}: {n} cards target {target}', { who, n: e.n ?? e.refs.length, target })
      return t('{who}: {card} targets {target}', { who, card, target })
    }
    case 'token':
      return t('{who} created a {card} token', { who, card })
    case 'clone':
      return e.n && e.n > 1
        ? t('{who} created {n} token copies of {card}', { who, card, n: e.n })
        : t('{who} created a token copy of {card}', { who, card })
    case 'reveal_next':
      return t('{who} revealed {card} from the top ({n} revealed)', { who, card, n: e.n ?? 1 })
    case 'reveal_bottom':
      return t('{who} put the {n} revealed card(s) on the bottom of their library in a random order', { who, n: e.n ?? 0 })
    case 'reveal_back':
      return t('{who} stopped revealing: {n} card(s) back on top of their library', { who, n: e.n ?? 0 })
    case 'library_ask':
      if (String(e.to).startsWith('play_'))
        return t('{who} asked {target} to play the top card of their library', { who, target: e.target ?? '' })
      return e.n
        ? t('{who} asked {target} for a card from the top {n} of their library', { who, target: e.target ?? '', n: e.n })
        : t('{who} asked {target} for a card from their library', { who, target: e.target ?? '' })
    case 'library_yes':
      return t('{who} let {target} take a card from their library', { who, target: e.target ?? '' })
    case 'library_no':
      return t('{who} refused {target} a card from their library', { who, target: e.target ?? '' })
    case 'library_play':
      return e.to === 'play_up'
        ? t('{who} played {card} from the top of the library (asked by {target})', { who, card, target: e.target ?? '' })
        : e.to === 'play_mine'
          ? t('{target} got the top card of {who}’s library, face down', { who, target: e.target ?? '' })
          : t('{who} put the top card of the library onto the battlefield face down (asked by {target})', {
              who,
              target: e.target ?? '',
            })
    case 'library_take':
      return e.to === 'down'
        ? t('{who} took a card from the library of {target}, face down', { who, target: e.target ?? '' })
        : e.to === 'up'
          ? t('{who} took {card} from the library of {target} (exiled face up, they can play it)', {
              who,
              card,
              target: e.target ?? '',
            })
          : t('{who} took {card} from the library of {target} onto their battlefield', { who, card, target: e.target ?? '' })
    case 'pile_new':
      return e.shared
        ? t('{who} made {pile}, and everyone can draw from it', { who, pile: pileName(t, e) })
        : t('{who} made {pile}', { who, pile: pileName(t, e) })
    case 'pile_put':
      if (e.frm === 'library')
        return t('{who} put the top {n} card(s) of the library in {pile}', { who, n: e.n ?? 0, pile: pileName(t, e) })
      return e.card
        ? t('{who} put {card} in {pile}', { who, card: named, pile: pileName(t, e) })
        : t('{who} put {n} card(s) in {pile}', { who, n: e.n ?? 1, pile: pileName(t, e) })
    case 'pile_draw':
      return e.card
        ? t('{who} drew {card} from {pile}', { who, card: named, pile: pileName(t, e) })
        : t('{who} drew {n} card(s) from {pile}', { who, n: e.n ?? 1, pile: pileName(t, e) })
    case 'pile_shuffle':
      return t('{who} shuffled {pile}', { who, pile: pileName(t, e) })
    case 'pile_look':
      return t('{who} looked at the cards in {pile}', { who, pile: pileName(t, e) })
    case 'pile_open':
      return t('{who} turned {pile} face up', { who, pile: pileName(t, e) })
    case 'pile_close':
      return t('{who} turned {pile} face down', { who, pile: pileName(t, e) })
    case 'pile_share':
      return t('{who} let everyone draw from {pile}', { who, pile: pileName(t, e) })
    case 'pile_unshare':
      return t('{who} stopped sharing {pile}', { who, pile: pileName(t, e) })
    case 'pile_remove':
      return e.n
        ? t('{who} undid {pile}: {n} card(s) to {to}', { who, pile: pileName(t, e), n: e.n, to: zoneLabel(t, String(e.to)) })
        : t('{who} removed {pile}', { who, pile: pileName(t, e) })
    case 'box_add':
      return t('{who} added a box to their battlefield: {text}', { who, text: e.text ?? '' })
    case 'box_remove':
      return t('{who} removed the box {text}', { who, text: e.text ?? '' })
    case 'pay':
      return e.n
        ? t('{who} paid {cost}, tapping {n} permanent(s)', { who, cost: e.text ?? '', n: e.n })
        : t('{who} paid {cost} with open mana', { who, cost: e.text ?? '' })
    case 'token_gone':
      return t('{who}: the {card} token left the battlefield', { who, card })
    case 'sound':
      return t('{who} played the sound {name}', { who, name: [e.what, e.card].filter(Boolean).join(' ') })
    case 'roll_start': {
      const list = (e.rolls ?? []).map((r) => `${r.name} ${r.n.join(' → ')}`).join(', ')
      return e.seats
        ? t('{who} drew seats and who goes first with a d20 each: {list}. {winner} goes first', { who, list, winner: e.winner ?? '' })
        : t('{who} drew who goes first with a d20 each: {list}. {winner} goes first', { who, list, winner: e.winner ?? '' })
    }
    case 'turn':
      if (e.n === 1 && e.next && e.next !== who) return t('{who} started the game (turn 1)', { who: e.next })
      return e.n === 1 && e.next === who
        ? t('{who} started the game (turn 1)', { who })
        : e.took != null
          ? t('{who} passed the turn to {next} (turn {n}) after {time}', {
              who,
              next: e.next ?? '',
              n: e.n ?? 0,
              time: fmtClock(e.took),
            })
          : t('{who} passed the turn to {next} (turn {n})', { who, next: e.next ?? '', n: e.n ?? 0 })
    case 'stat':
      return t('{who}: {card} is now {p}/{t}', { who, card, p: e.p ?? 0, t: e.t ?? 0 })
    case 'game_over':
      return e.winner
        ? e.winner.includes(' & ')
          ? t('{who} ended the game: {winner} win!', { who, winner: e.winner })
          : t('{who} ended the game: {winner} won!', { who, winner: e.winner })
        : t('{who} ended the game with no winner', { who })
    case 'new_game':
      return t('{who} started a new game', { who })
    case 'signal':
      return e.what === 'alert' ? t('{who}: Alert! I have a response', { who }) : t('{who}: No response', { who })
    case 'achievement':
      return t('{who} unlocked the achievement {name}', { who, name: achievementName(t, e.key ?? '') })
    case 'roll':
      return e.sides === 2
        ? t('{who} flipped a coin: {result}', { who, result: e.n === 1 ? t('heads') : t('tails') })
        : t('{who} rolled a d{sides}: {n}', { who, sides: e.sides ?? 0, n: e.n ?? 0 })
    case 'undo':
      return t('{who} undid: {action}', { who, action: e.undone ? actionText(t, e.undone) : t('their last action') })
    case 'rewind':
      return t('{who} took the table back to: {action}', {
        who,
        action: e.undone ? logText(t, e.undone) : t('an earlier moment'),
      })
    case 'undo_rejected':
      return t('{who} declined the undo requested by {owner}', { who, owner: e.owner ?? '' })
    case 'undo_failed':
      return t("Couldn't undo {action}: the table changed since then", {
        action: e.undone ? actionText(t, e.undone) : t('the last action'),
      })
    case 'action':
      return actionText(t, e)
    default:
      return who
  }
}

/** O monte no registro: o nome entre aspas (ou "um monte") e de quem é, quando é de outro jogador */
function pileName(t: T, e: LogItem): string {
  const name = e.text ? t('the pile “{name}”', { name: e.text }) : t('a pile')
  return e.owner ? t('{pile} of {owner}', { pile: name, owner: e.owner }) : name
}
