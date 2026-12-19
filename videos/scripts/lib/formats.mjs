/*
 * Formatos dos vídeos. Cada um lê o roteiro (roteiros/*.json) e devolve a lista de cenas; a duração
 * de cada cena é em compassos da trilha (1 = 2,2 s). As cenas são desenhadas em src/scenes.
 * Formato novo: uma função aqui e, se precisar, uma cena nova lá.
 */
import { allPrecons, assets, cardsByName, edhrec, large, precon } from './data.mjs'
import { loadReplay, playScenes } from './replay.mjs'
import { screen } from './screen.mjs'
import { putStickers } from './stickers.mjs'
import { LEAD, narrate, script } from './voice.mjs'

const BAR = 66 // quadros de um compasso
const number = (n) => Number(n).toLocaleString('pt-BR')
const deckName = (name) => name.replace(/\s*\(.*\)$/, '')
/** Estica ou aperta a gravação para acompanhar a fala; passou do limite, ela para no último quadro */
const playbackRate = ({ seconds, start, frames }) => Math.min(1.6, Math.max(0.7, (seconds - start) / (frames / 30)))
const front = (name) => name.split(' // ')[0]
const money = (usd) => (usd ? `US$ ${number(Math.round(Number(usd)))}` : null)

/** Frase com ponto no fim, para a voz fazer a pausa */
const stop = (s) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)
const ORDER = ['um', 'dois', 'três', 'quatro']

function need(roteiro, field) {
  const v = roteiro[field]
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) throw new Error(`Falta "${field}" no roteiro`)
  return v
}

/**
 * Frases do roteiro ({titulo, texto, carta}) como cenas; sem carta, usa a do comandante. `known`:
 * cartas que já vieram com o deck (na versão dele); as outras vêm do Scryfall.
 */
async function points(list, fallback, add, known = []) {
  const same = (c, name) => c.name.toLowerCase() === front(name).toLowerCase()
  const wanted = (p) => p.cartas ?? (p.carta ? [p.carta] : [])
  const named = list.flatMap(wanted).filter((n) => !known.some((c) => same(c, n)))
  const cards = [...known, ...(await cardsByName([...new Set(named)]))]
  return list.map((p, i) => {
    const shown = wanted(p).length ? wanted(p).map((n) => cards.find((x) => same(x, n))) : [fallback]
    return { type: 'point', bars: 1.5, n: i + 1, title: need(p, 'titulo'), text: p.texto ?? '', say: p.fala ?? `${stop(p.titulo)} ${p.texto ?? ''}`, images: shown.map((c) => add(large(c.image))), art: add(shown[0].art) }
  })
}

const face = (d) => ({
  name: front(d.face_commander.name), colors: d.color_identity || 'C', image: d.face_commander.image_normal, art: d.face_commander.image_art_crop,
})

const spokenDecks = (name, e) =>
  `${name} tem ${e.decks >= 2000 ? `mais de ${Math.floor(e.decks / 1000)} mil` : e.decks} decks no EDHREC${e.rank && e.rank <= 100 ? `. É o número ${e.rank} em popularidade` : ''}.`

const formats = {
  /** 4 precons e a pergunta "qual você pegaria?" */
  async escolha(r, add, topic) {
    let decks
    if (r.decks?.length) {
      if (r.decks.length !== 4) throw new Error('"decks" precisa de exatamente 4 slugs (ou vazio, para sortear)')
      decks = await Promise.all(r.decks.map(precon))
    } else {
      const pool = await allPrecons()
      decks = []
      while (decks.length < 4) {
        const d = pool[Math.floor(Math.random() * pool.length)]
        if (decks.every((p) => p.color_identity !== d.color_identity)) decks.push(d)
      }
    }
    const list = decks.map((d) => ({ ...face(d), deck: deckName(d.name), year: d.release_date.slice(0, 4), price: money(d.price_usd) }))
    const cards = list.map((d) => add(large(d.image)))
    topic.only = decks.map((d) => d.slug).sort().join(' + ')
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? 'Qual precon você pegaria?', cards },
      ...list.map((d, i) => ({
        type: 'deck', bars: 1, n: i + 1, say: `Número ${ORDER[i]}: ${d.deck}, com ${d.name} no comando.`, title: d.deck, subtitle: d.name, colors: d.colors, image: cards[i], art: add(d.art),
        facts: [d.year, d.price && `${d.price} em cartas`].filter(Boolean).join('  ·  '),
      })),
      { type: 'vote', bars: 2, key: 'votacao', say: `${stop(r.pergunta ?? 'Um, dois, três ou quatro?')} ${stop(r.chamada ?? 'Comenta o número do seu')}`, title: r.pergunta ?? '1, 2, 3 ou 4?', callout: r.chamada ?? 'Comenta o número do seu', cards },
    ]
  },

  /** Um precon: comandante, números, plano de jogo e cartas mais valiosas */
  async deck(r, add, topic) {
    const d = await precon(need(r, 'deck'))
    const c = face(d)
    const name = deckName(d.name)
    topic.main = [c.name]
    const count = (k) => d.analysis.categories[k]?.count ?? 0
    const top = d.price.top.filter((t) => t.usd).slice(0, 4)
    const image = add(large(c.image))
    const inDeck = d.sections.flatMap((s) => s.cards).map(({ card }) => ({ name: front(card.name), image: card.image_normal, art: card.image_art_crop }))
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? `${name}: vale a pena?`, cards: [image, ...top.slice(0, 3).map((t) => add(large(t.image)))] },
      { type: 'deck', bars: 1.5, key: 'deck', say: `Esse aqui é o ${name}, e quem manda nele é ${c.name}.`, title: name, subtitle: c.name, colors: c.colors, image, art: add(c.art), facts: `${d.edition.name}  ·  ${d.release_date.slice(0, 4)}` },
      {
        type: 'stats', bars: 1.5, key: 'numeros', title: 'O que vem nele',
        say: `E olha o que já vem na caixa: ${count('ramp')} cartas pra acelerar a mana, ${count('draw')} pra comprar carta e ${count('removal')} remoções.`, art: add(c.art), source: 'Análise do Upkeeper',
        rows: [
          { value: number(count('ramp')), label: 'para acelerar a mana' },
          { value: number(count('draw')), label: 'para comprar cartas' },
          { value: number(count('removal')), label: 'remoções' },
          { value: money(d.price.usd) ?? `${d.analysis.lands}`, label: d.price.usd ? 'somando as cartas avulsas' : 'terrenos' },
        ],
      },
      ...(await points(r.plano ?? [], c, add, inDeck)),
      ...(top.length === 4
        ? [{ type: 'grid', bars: 2, key: 'cartas', say: 'E estas são as cartas mais valiosas do deck.', title: r.titulo_cartas ?? 'As mais valiosas', cards: top.map((t) => ({ image: add(large(t.image)), caption: money(t.usd) })), source: 'Preços do Scryfall' }]
        : []),
    ]
  },

  /** Um comandante: popularidade, motivos para jogar e cartas mais usadas com ele */
  async comandante(r, add, topic) {
    const [c] = await cardsByName([need(r, 'comandante')])
    const e = await edhrec(c.name)
    let names = r.cartas
    topic.main = [c.name]
    if (names && names.length !== 4) throw new Error('"cartas" precisa de exatamente 4 nomes (ou tire o campo, para usar as do EDHREC)')
    const views = e.lists.flatMap((l) => l.cardviews)
    names ??= (e.lists.find((l) => l.tag === 'topcards')?.cardviews ?? []).slice(0, 4).map((v) => v.name)
    const cards = await cardsByName(names)
    const image = add(c.image)
    const use = (name) => {
      const v = views.find((x) => front(x.name) === name)
      return v?.potential_decks ? `${Math.round((v.num_decks / v.potential_decks) * 100)}% dos decks` : ''
    }
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? `Por que todo mundo joga de ${c.name.split(',')[0]}?`, cards: [image, ...cards.slice(0, 3).map((x) => add(x.image))] },
      {
        type: 'deck', bars: 1.5, key: 'deck', say: spokenDecks(c.name.split(',')[0], e), title: c.name.split(',')[0], subtitle: c.name.split(', ')[1] ?? r.subtitulo ?? '', colors: c.colors, image, art: add(c.art),
        facts: `${number(e.decks)} decks no EDHREC${e.rank ? `  ·  ${e.rank}º mais jogado` : ''}`,
      },
      ...(await points(need(r, 'motivos'), c, add)),
      ...(cards.length === 4
        ? [{ type: 'grid', bars: 2, key: 'cartas', say: 'E estas cartas não podem faltar.', title: r.titulo_cartas ?? 'Não podem faltar', cards: cards.map((x) => ({ image: add(x.image), caption: use(x.name) })), source: 'Dados do EDHREC' }]
        : []),
    ]
  },

  /** Um turno de uma partida do Upkeeper, pelo link público do replay */
  async jogada(r, add, topic) {
    const replay = await loadReplay(need(r, 'replay'))
    topic.only = `${r.replay} turno ${r.turno ?? 'melhor'}`
    const play = playScenes(replay, r, add)
    const images = [...new Set(play.scene.steps.map((s) => s.image).filter(Boolean))]
    for (const f of play.scene.steps.at(-1).field) if (f.image && images.length < 4 && !images.includes(f.image)) images.push(f.image)
    const rows = [
      play.lost > 0 && { value: `−${play.lost}`, label: 'de vida nos oponentes' },
      play.out > 0 && { value: `${play.out}`, label: play.out === 1 ? 'jogador eliminado' : 'jogadores eliminados' },
      { value: `${play.turn}`, label: 'foi o turno da jogada' },
    ].filter(Boolean)
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? 'Olha essa jogada', cards: images, demo: play.scene.demo },
      { ...play.scene, key: 'jogada', say: `Turno ${play.turn}. ${play.cards.length ? `Ele joga ${play.cards.slice(0, 3).join(', e depois ')}.` : ''}` },
      {
        type: 'stats', bars: 1.5, key: 'resultado', title: r.resultado ?? (play.won ? 'E ganhou o jogo' : 'Num turno só'),
        say: `${play.lost ? `Foram ${play.lost} de vida num turno só. ` : ''}${stop(r.resultado ?? (play.won ? 'E ganhou o jogo' : 'Que turno'))}`,
        rows, source: play.player, demo: play.scene.demo },
    ]
  },

  /** Dois precons lado a lado: plano de cada um, comparação dos números e "quem ganha?" */
  async duelo(r, add, topic) {
    const slugs = need(r, 'decks')
    if (slugs.length !== 2) throw new Error('"decks" precisa de exatamente 2 slugs')
    if (r.planos && r.planos.length !== 2) throw new Error('"planos" precisa de 2 frases, uma para cada deck (ou tire o campo)')
    const decks = await Promise.all(slugs.map(precon))
    const sides = decks.map((d) => ({ ...face(d), deck: deckName(d.name), year: d.release_date.slice(0, 4) }))
    const cards = sides.map((s) => add(large(s.image)))
    topic.main = sides.map((s) => s.name)
    topic.only = decks.map((d) => d.slug).sort().join(' x ')
    const count = (d, k) => d.analysis.categories[k]?.count ?? 0
    const decimal = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    /** Uma linha da comparação; `best` diz quem leva (o menor ou o maior), sem vencedor no empate */
    const row = (label, values, best, show = number) => {
      const won = best(...values)
      return { label, values: values.map(show), winner: values[0] === values[1] ? -1 : values.indexOf(won) }
    }
    const removal = (d) => count(d, 'removal') + count(d, 'board_wipe')
    const rows = [
      row('Aceleração de mana', decks.map((d) => count(d, 'ramp')), Math.max),
      row('Compra de cartas', decks.map((d) => count(d, 'draw')), Math.max),
      row('Remoções', decks.map(removal), Math.max),
      row('Custo médio de mana', decks.map((d) => Number(decimal(d.analysis.avg_cmc).replace(',', '.'))), Math.min, decimal),
    ]
    const prices = decks.map((d) => Math.round(Number(d.price.usd ?? 0)))
    if (prices.every(Boolean)) rows.push(row('Preço das cartas', prices, Math.min, money))
    const wins = [0, 1].map((i) => rows.filter((x) => x.winner === i).length)
    const score = wins[0] === wins[1] ? 'Nos números, deu empate.' : `Nos números, quem leva é ${sides[wins[0] > wins[1] ? 0 : 1].deck}.`
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? `${sides[0].deck} ou ${sides[1].deck}?`, cards },
      ...sides.map((s, i) => ({
        type: 'deck', bars: 1.5, n: i + 1, title: s.deck, subtitle: s.name, colors: s.colors, image: cards[i], art: add(s.art), facts: r.planos?.[i] ?? s.year,
        say: `${i ? 'Do outro lado' : 'De um lado'}, ${s.deck}, com ${s.name} no comando.${r.planos ? ` ${stop(r.planos[i])}` : ''}`,
      })),
      { type: 'versus', bars: 3, key: 'numeros', title: r.titulo_numeros ?? 'Quem leva?', say: `Agora, os números lado a lado. ${score}`, cards, names: sides.map((s) => s.deck), rows, source: 'Análise do Upkeeper e preços do Scryfall' },
      { type: 'vote', bars: 2, key: 'votacao', say: `${stop(r.pergunta ?? 'Quem ganha essa?')} ${stop(r.chamada ?? 'Comenta o número do seu')}`, title: r.pergunta ?? 'Quem ganha?', callout: r.chamada ?? 'Comenta 1 ou 2', cards },
    ]
  },

  /** Três pistas, contagem regressiva e a resposta */
  async adivinhe(r, add, topic) {
    const clues = need(r, 'pistas').map((p) => (typeof p === 'string' ? { texto: p } : p))
    if (clues.length !== 3) throw new Error('"pistas" precisa de exatamente 3 pistas, da mais difícil para a mais fácil')
    const [c] = await cardsByName([need(r, 'comandante')])
    const e = await edhrec(c.name)
    const name = c.name.split(',')[0]
    topic.main = [c.name]
    topic.only = c.name
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? 'Adivinhe o comandante', cards: [], mystery: true, say: r.titulo ?? 'Você consegue adivinhar esse comandante com três pistas?' },
      ...clues.map((p, i) => ({
        type: 'clue', bars: 2, key: `pista${i + 1}`, n: i + 1, clues: clues.slice(0, i + 1).map((x) => need(x, 'texto')),
        say: p.fala ?? `${['Primeira', 'Segunda', 'Última'][i]} pista: ${stop(p.texto)}`,
      })),
      { type: 'countdown', bars: 90 / BAR, key: 'contagem', title: r.pergunta ?? 'Quem é?' },
      {
        type: 'deck', bars: 2, key: 'resposta', title: name, subtitle: c.name.split(', ')[1] ?? '', colors: c.colors, image: add(c.image), art: add(c.art),
        say: `É ${name}! Acertou? Comenta em qual pista você descobriu.`, facts: `${number(e.decks)} decks no EDHREC${e.rank ? `  ·  ${e.rank}º mais jogado` : ''}`,
      },
    ]
  },

  /** O site em uso: gravações de tela com uma frase em cada */
  async site(r, _, topic) {
    const moments = need(r, 'momentos')
    topic.only = moments.map((m) => m.video).join(' + ')
    const clips = await Promise.all(moments.map((m) => screen(need(m, 'video'), m)))
    return [
      { type: 'hook', bars: 1, key: 'abertura', title: r.titulo ?? 'Commander com os amigos, de longe', cards: [] },
      ...moments.map((m, i) => ({ type: 'screen', bars: 2, n: i + 1, key: `momento${i + 1}`, title: need(m, 'titulo'), say: m.fala ?? stop(m.titulo), ...clips[i] })),
    ]
  },
}

export const FORMATS = Object.keys(formats)

/** Lê o roteiro, baixa as imagens e devolve o que o Remotion precisa */
export async function prepare(name, roteiro, { onlyText = false, check } = {}) {
  const build = Object.hasOwn(formats, roteiro.formato ?? '') && formats[roteiro.formato]
  if (!build) throw new Error(`"formato" precisa ser um destes: ${FORMATS.join(', ')}`)
  const files = assets()
  const topic = { main: [], only: null } // do que o vídeo trata, para o calendário não repetir
  const scenes = await build(roteiro, files.add, topic)
  const final = roteiro.final ?? 'Jogue com ele hoje'
  scenes.push({ type: 'outro', bars: 1.5, key: 'final', title: final, say: `${stop(final)} Chama os amigos: é de graça, direto no navegador, em upkeeper ponto online.` })
  // Falas escritas no roteiro ("falas") ganham das automáticas; "" deixa a cena sem voz
  for (const s of scenes) {
    if (s.type === 'hook') s.say ??= stop(s.title)
    s.say = roteiro.falas?.[s.key ?? `deck${s.n}`] ?? s.say
  }
  const unknown = Object.keys(roteiro.falas ?? {}).filter((k) => !scenes.some((s) => (s.key ?? `deck${s.n}`) === k))
  if (unknown.length) throw new Error(`"falas" não tem: ${unknown.join(', ')} (use: ${scenes.filter((s) => s.type !== 'point').map((s) => s.key ?? `deck${s.n}`).join(', ')})`)
  const post = { nome: name, formato: roteiro.formato, temas: topic.main, unico: topic.only && `${roteiro.formato}: ${topic.only}`, gancho: scenes[0].say || scenes[0].title }
  // Antes de gastar a cota da voz (partida de demonstração não vai para o calendário)
  const demo = scenes.some((s) => s.demo)
  if (check && !demo) await check(post)
  if (onlyText) return (await script(scenes, roteiro)).read
  await putStickers(name, roteiro.formato, scenes, roteiro.stickers)
  await narrate(name, scenes, roteiro)
  for (const s of scenes) for (const c of s.type === 'deck' ? s.colors : '') files.add(`https://svgs.scryfall.io/card-symbols/${c}.svg`)
  for (const s of scenes) if (s.type === 'deck') s.mana = [...s.colors].map((c) => files.add(`https://svgs.scryfall.io/card-symbols/${c}.svg`))
  await files.download()
  let at = 0
  for (const s of scenes) {
    s.from = at
    // A cena espera a fala acabar, com um respiro (maior no final)
    const speech = s.voice ? LEAD + Math.ceil((s.voice.end - s.voice.start) * 30) + (s.type === 'outro' ? 36 : 4) : 0
    s.frames = Math.max(Math.round(s.bars * BAR), speech)
    // Batida sintetizada: os cortes caem no compasso
    if (roteiro.musica === 'batida' && s.type !== 'outro') s.frames = Math.ceil(s.frames / BAR) * BAR
    at += s.frames
  }
  for (const s of scenes) if (s.type === 'screen') s.rate = playbackRate(s)
  return { name, bar: BAR, total: at, sound: `videos/${name}.wav`, scenes, post: demo ? null : post }
}
