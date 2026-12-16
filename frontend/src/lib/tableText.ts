/**
 * A mesa em texto, para colar em qualquer assistente de IA e pedir uma leitura da partida. Só entra o
 * que você já vê (a sua mão, e nunca a dos outros). Os nomes dos jogadores viram "Você" e "Oponente N":
 * o texto vai para fora do site. Sem chat nem cochichos.
 */
import { logText } from '../components/table/logText'
import { counterLabel, symbolLabel } from '../components/table/tableUtils'
import type { FieldCard, LogItem, TableCard, TableState, TurnPhase } from '../hooks/useTableSocket'
import { displayName } from './cardName'

type T = (s: string, vars?: Record<string, string | number>) => string

const LOG_LINES = 15
const LOG_SKIP = new Set(['chat', 'spectator_chat', 'sound', 'signal', 'achievement', 'joined', 'afk', 'back'])

const phaseName = (t: T, phase: TurnPhase) =>
  ({
    upkeep: t('Upkeep'),
    draw: t('Draw'),
    main1: t('Main 1'),
    combat: t('Combat'),
    main2: t('Main 2'),
    end: t('End'),
  })[phase]

/** Linhas iguais viram uma com a quantidade ("3x Forest") */
function grouped(lines: string[]): string[] {
  const n = new Map<string, number>()
  for (const l of lines) n.set(l, (n.get(l) ?? 0) + 1)
  return [...n].map(([l, k]) => (k > 1 ? `${k}x ${l}` : l))
}

const names = (cards: TableCard[]) => grouped(cards.map((c) => displayName(c.name))).join(', ')

export function tableText(t: T, table: TableState): string {
  const you = table.players.find((p) => p.id === table.you)
  const label = new Map<string, string>()
  let k = 0
  for (const p of table.players) label.set(p.name, p === you ? t('You') : t('Opponent {n}', { n: ++k }))
  const who = (name: string) => label.get(name) ?? name
  const byId = new Map(table.players.map((p) => [p.id, who(p.name)]))
  const onField = new Map(table.players.flatMap((p) => p.battlefield.map((c) => [c.id, c] as const)))

  const fieldLine = (c: FieldCard): string => {
    const tags: string[] = []
    if (c.stats) tags.push(`${c.stats.p}/${c.stats.t}`)
    if (c.commander) tags.push(t('commander'))
    if (c.token) tags.push(t('token'))
    if (c.tapped) tags.push(t('tapped'))
    for (const [kind, n] of Object.entries(c.counters)) if (n) tags.push(`${n} ${counterLabel(t, kind)}`)
    if (c.controller && c.controller !== c.owner) tags.push(t('owned by {name}', { name: byId.get(c.owner) ?? '?' }))
    const host = c.attached_to ? onField.get(c.attached_to) : null
    if (host) tags.push(t('attached to {card}', { card: host.name ? displayName(host.name) : t('a face-down card') }))
    for (const s of c.symbols) tags.push(symbolLabel(t, s))
    const name = c.face_down
      ? c.name
        ? `${t('a face-down card')} (${displayName(c.name)})`
        : t('a face-down card')
      : displayName(c.name)
    return tags.length ? `${name} [${tags.join(', ')}]` : name
  }

  const out: string[] = [
    t('This is a Magic: The Gathering Commander game on a virtual table. Read the board and tell me who is ahead, what the biggest threats are and what my best plays are.'),
    '',
  ]
  const active = table.turn.player !== null ? byId.get(table.turn.player) : null
  if (active) {
    const phase = table.turn.phase ? ` · ${phaseName(t, table.turn.phase)}` : ''
    out.push(`${t('Turn {n}: {name}', { n: table.turn.number, name: active })}${phase}`, '')
  }

  for (const p of [...(you ? [you] : []), ...table.players.filter((x) => x !== you)]) {
    out.push(`## ${who(p.name)}${p.out != null ? ` (${t('out of the game')})` : ''}`)
    const facts = [t('Life: {n}', { n: p.life })]
    if (p.poison) facts.push(t('Poison: {n}', { n: p.poison }))
    for (const [from, n] of Object.entries(p.cmd_damage))
      if (n) facts.push(t('Commander damage from {name}: {n}', { name: byId.get(Number(from)) ?? '?', n }))
    facts.push(t('Cards in hand: {n}', { n: p.counts.hand }), t('Library: {n}', { n: p.counts.library }))
    const mana = Object.entries(p.mana).filter(([, n]) => n)
    if (mana.length) facts.push(t('Open mana: {mana}', { mana: mana.map(([c, n]) => `${n}${c}`).join(' ') }))
    out.push(facts.join(' · '))
    for (const [id, n] of Object.entries(p.tax)) {
      const c = [...p.battlefield, ...p.command].find((x) => x.id === id)
      if (n && c) out.push(t('Commander tax on {card}: +{n}', { card: displayName(c.name), n: n * 2 }))
    }
    // Comandante parado no quadro dele não está no campo de batalha
    const zone = [...p.command, ...p.battlefield.filter((c) => c.slot != null)]
    if (zone.length) out.push(`${t('Command zone')}: ${names(zone)}`)
    const field = p.battlefield.filter((c) => c.slot == null)
    out.push(`${t('Battlefield')}:`)
    out.push(...(field.length ? grouped(field.map(fieldLine)).map((l) => `- ${l}`) : [`- ${t('empty')}`]))
    if (p.graveyard.length) out.push(`${t('Graveyard')}: ${names(p.graveyard)}`)
    if (p.exile.length) out.push(`${t('Exile')}: ${names(p.exile)}`)
    for (const pile of p.piles ?? [])
      out.push(
        `${t('Pile')} “${pile.label}” (${pile.shared ? t('everyone can draw from it') : t('only {name} draws from it', { name: who(p.name) })}): ${
          pile.cards?.length ? names(pile.cards) : pile.n ? t('{n} cards', { n: pile.n }) : t('empty')
        }`,
      )
    if (p.top) out.push(`${t('Top of library')}: ${displayName(p.top.name)}`)
    // Só vem preenchida a mão que você pode ver (a sua, ou a que estão mostrando a você)
    if (p.hand?.length) out.push(`${t('Hand')}: ${names(p.hand)}`)
    out.push('')
  }

  if (table.stack?.length) {
    out.push(`${t('Stack')}:`)
    for (const s of [...table.stack].reverse())
      out.push(`- ${byId.get(s.owner) ?? '?'}: ${[s.name && displayName(s.name), s.text].filter(Boolean).join(': ')}`)
    out.push('')
  }

  // Os nomes também saem do registro (quem fez, alvo, dono, próximo...)
  const anon = (e: LogItem): LogItem =>
    Object.fromEntries(Object.entries(e).map(([key, v]) => [key, typeof v === 'string' && key !== 'card' ? who(v) : v])) as LogItem
  const recent = table.log.filter((e) => !LOG_SKIP.has(e.kind) && !e.undone).slice(-LOG_LINES)
  if (recent.length) out.push(`${t('Last actions')}:`, ...recent.map((e) => `- ${logText(t, anon(e))}`))
  return out.join('\n').trim()
}
