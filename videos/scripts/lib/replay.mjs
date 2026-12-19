/*
 * Escolhe os momentos de uma partida (o replay do link público do Upkeeper) para o vídeo.
 * Os jogadores aparecem pelo nome do deck; com "mostrar_nomes", pelo nome que o link público mostra.
 */
import { readFile } from 'node:fs/promises'
import { API, getJson } from './data.mjs'

const MAX_STEPS = 9
/** Ações que viram cena: menor = mais importante (sai por último quando há ações demais) */
const PRIORITY = { game_over: 0, concede: 0, life: 1, cmd_damage: 1, poison: 1, cast: 2, move: 2, card_action: 2, unstack: 2, token: 3, attach: 4, counter: 5 }

export async function loadReplay(ref) {
  if (ref.endsWith('.json')) return JSON.parse(await readFile(ref, 'utf8'))
  const key = ref.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop()
  try {
    return await getJson(`${API}/tables/replays/shared/${encodeURIComponent(key)}/`)
  } catch (e) {
    throw e.message.startsWith('404') ? new Error('Replay não encontrado: ligue o link público da partida (Rever → Compartilhar link)') : e
  }
}

const lives = (boards) => new Map(boards.map((b) => [b.seat, b.life]))

/** Turno com a maior virada: mais vida tirada dos outros, com bônus por jogador eliminado */
function bestTurn(replay) {
  let best = replay.turns.length - 1
  let top = 0
  for (let i = 1; i < replay.turns.length; i++) {
    const before = lives(replay.turns[i - 1].boards)
    const active = replay.players.find((p) => p.name === replay.turns[i].player)?.seat
    let score = 0
    for (const b of replay.turns[i].boards) {
      const was = before.get(b.seat) ?? b.life
      if (b.seat !== active && was > b.life) score += Math.min(was, was - b.life) + (was > 0 && b.life <= 0 ? 20 : 0)
    }
    if (score > top) [top, best] = [score, i]
  }
  return best
}

export function playScenes(replay, { turno, mostrar_nomes }, add) {
  const index = turno == null ? bestTurn(replay) : replay.turns.findIndex((t) => t.turn === turno)
  if (index < 0) throw new Error(`Esta partida não tem o turno ${turno} (vai até o ${replay.turns.at(-1).turn})`)
  const turn = replay.turns[index]

  const used = new Map()
  const labels = new Map(replay.players.map((p) => {
    const base = mostrar_nomes ? p.name.replace(/^Player (\d+)$/, 'Jogador $1') : p.deck.name
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    return [p.seat, n > 1 ? `${base} (${n})` : base]
  }))
  const seatOf = (name) => replay.players.find((p) => p.name === name)?.seat
  const active = seatOf(turn.player) ?? seatOf(replay.winner) ?? replay.players[0].seat
  const imageOf = new Map(Object.values(replay.cards ?? {}).map((c) => [c.name, c.image]))

  // Mesa antes do turno e depois de cada ação
  const now = new Map((replay.turns[index - 1]?.boards ?? turn.boards).map((b) => [b.seat, b]))
  const start = lives([...now.values()])
  const frames = []
  for (const e of turn.events) {
    const before = lives([...now.values()])
    for (const b of e.b ?? []) now.set(b.seat, b)
    for (const b of now.values()) for (const c of b.field) if (c.name && c.image) imageOf.set(c.name, c.image)
    frames.push({ e, before, boards: [...now.values()] })
  }
  if (frames.length) frames.at(-1).boards = turn.boards

  const steps = []
  frames.forEach((f, i) => {
    const { e } = f
    let keep = e.kind in PRIORITY
    if (e.kind === 'move') keep = e.to === 'battlefield' && e.frm !== 'battlefield' && !!e.card
    if (e.kind === 'unstack') keep = e.to === 'graveyard'
    const last = steps.at(-1)
    if (!keep) {
      // A ação não vira cena, mas o que ela mudou na mesa aparece na cena anterior
      if (last) last.boards = f.boards
      return
    }
    // Vida do mesmo jogador mexida várias vezes seguidas: uma cena só
    if (e.kind === 'life' && last?.e.kind === 'life' && last.e.who === e.who) {
      last.e = { ...last.e, to: e.to }
      last.boards = f.boards
      return
    }
    steps.push({ e, i, boards: f.boards })
  })
  while (steps.length > MAX_STEPS) {
    const worst = Math.max(...steps.map((s) => PRIORITY[s.e.kind]))
    const at = steps.findLastIndex((s) => PRIORITY[s.e.kind] === worst)
    if (at > 0) steps[at - 1].boards = steps[at].boards
    steps.splice(at, 1)
  }
  if (!steps.length) throw new Error(`O turno ${turn.turn} não tem ações para mostrar: escolha outro em "turno"`)

  const describe = (e) => {
    switch (e.kind) {
      case 'cast': return ['Conjura', e.card]
      case 'move': return ['Entra em campo', e.card]
      case 'card_action': return ['Ativa', e.card]
      case 'unstack': return ['Anulado!', e.card ?? e.text]
      case 'token': return ['Cria uma ficha', e.card]
      case 'attach': return ['Equipa', e.card]
      case 'counter': return [`${e.n} marcador${e.n === 1 ? '' : 'es'} ${e.counter ?? ''}`.trim(), e.card]
      case 'cmd_damage': return ['Dano de comandante', `${e.n} no total`]
      case 'poison': return ['Veneno', `${e.n} marcador${e.n === 1 ? '' : 'es'}`]
      case 'concede': return ['Desistiu', 'Está fora do jogo']
      case 'game_over': return ['Fim de jogo', '']
      default: {
        const diff = Number(e.to) - Number(e.frm)
        return [diff < 0 ? 'Perde vida' : 'Ganha vida', `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`]
      }
    }
  }
  const view = (boards) => ({
    lives: boards.map((b) => ({ seat: b.seat, life: b.life })),
    field: (boards.find((b) => b.seat === active)?.field ?? [])
      .filter((c) => c.slot == null)
      .map((c, i) => ({
        id: c.id ?? `${i}`, x: c.x ?? 0.04 + (i % 9) * 0.11, y: c.y ?? Math.floor(i / 9) * 0.5, tapped: !!c.tapped,
        image: c.face_down ? '' : add(c.image || imageOf.get(c.name) || replay.cards?.[c.id]?.image),
        attached: !!c.attached_to,
      })),
  })
  const end = lives(turn.boards)
  const lost = [...start].filter(([seat]) => seat !== active).reduce((n, [seat, was]) => n + Math.max(0, was - (end.get(seat) ?? was)), 0)
  const out = [...end].filter(([seat, life]) => seat !== active && life <= 0 && (start.get(seat) ?? 0) > 0).length
  return {
    turn: turn.turn,
    player: labels.get(active),
    cards: [...new Set(steps.filter((s) => ['cast', 'move'].includes(s.e.kind) && s.e.card && (seatOf(s.e.who) ?? active) === active).map((s) => s.e.card))],
    lost,
    out,
    won: index === replay.turns.length - 1 && !!replay.winner && replay.winner.split(' & ').includes(turn.player),
    scene: {
      type: 'play',
      bars: steps.length / 2,
      turn: turn.turn,
      active,
      demo: !!replay.demo,
      players: replay.players.map((p) => ({ seat: p.seat, name: labels.get(p.seat) })),
      before: view(replay.turns[index - 1]?.boards ?? turn.boards),
      steps: steps.map(({ e, boards }) => {
        const [kicker, text] = describe(e)
        const image = e.card ? imageOf.get(e.card) : null
        const seat = seatOf(e.who) ?? e.seat ?? active
        return { kicker, text: text ?? '', who: labels.get(seat) ?? '', seat, image: image ? add(image) : null, ...view(boards) }
      }),
    },
  }
}
