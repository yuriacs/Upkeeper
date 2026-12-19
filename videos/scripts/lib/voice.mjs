/*
 * Narração: o vídeo inteiro é falado de uma vez (a entonação segue de uma cena para a outra) e o
 * áudio é cortado nas pausas, uma parte por cena. Vem da voz do Gemini ou de uma gravação sua em
 * gravacoes/<nome do roteiro>.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { readAudio } from './audio.mjs'

const URL_TTS = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const MODEL = 'gemini-3.8-flash-tts'
const VOICE = 'pt-br-podcaster-12'
const STYLE = 'conversa descontraída entre amigos, animado, ritmo natural'
const SR = 44100
export const LEAD = 3 // quadros entre o corte e a fala

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** O texto como a voz deve ler: troca palavras inteiras pelo jeito de falar */
function spoken(text, ways) {
  const words = Object.keys(ways).sort((a, b) => b.length - a.length)
  if (!words.length) return text
  const find = new Map(words.map((w) => [w.toLowerCase(), ways[w]]))
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), (m) => find.get(m.toLowerCase()))
}

async function gemini(text, voice, style, file) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('Falta a chave da voz: ponha GEMINI_API_KEY=... em videos/.env (ou use "voz": "nenhuma")')
  const body = {
    model: MODEL,
    input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  }
  const res = await fetch(URL_TTS, {
    method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
  }).catch((e) => { throw new Error(`A voz do Gemini não respondeu (${e.message})`) })
  const data = await res.json().catch(() => ({}))
  if (res.status === 429) throw new Error('Acabou a cota gratuita da voz do Gemini por agora: tente mais tarde (o que já foi narrado fica guardado)')
  if (!res.ok) throw new Error(`A voz do Gemini recusou (${res.status}): ${data.error?.message ?? 'sem detalhes'}`)
  const audio = (data.steps ?? []).flatMap((s) => s.content ?? []).filter((c) => c.type === 'audio').at(-1)
  if (!audio) throw new Error('A voz do Gemini não devolveu áudio')
  await writeFile(file, Buffer.from(audio.data, 'base64'))
}

/** Pausas do áudio (em segundos) e onde a fala começa e acaba */
function pauses(a) {
  const step = SR / 100
  const level = []
  for (let i = 0; i + step <= a.length; i += step) {
    let sum = 0
    for (let j = i; j < i + step; j++) sum += a[j] * a[j]
    level.push(Math.sqrt(sum / step))
  }
  const loud = [...level].sort((x, y) => x - y)[Math.floor(level.length * 0.9)]
  const on = level.map((x) => x > loud * 0.06)
  const first = on.indexOf(true)
  const last = on.lastIndexOf(true)
  const gaps = []
  for (let i = first; i <= last; i++) {
    if (on[i]) continue
    const from = i
    while (!on[i]) i++
    if (i - from >= 12) gaps.push({ from: from / 100, to: i / 100 })
  }
  return { first: first / 100, last: (last + 1) / 100, gaps }
}

/**
 * A pausa entre cada cena: as mais longas perto de onde o texto diz que a cena acaba. Escolhe todas
 * juntas (programação dinâmica), para um erro numa não empurrar as outras.
 */
function split(texts, { first, last, gaps }) {
  const size = texts.reduce((n, t) => n + t.length, 0)
  let seen = 0
  const expected = texts.slice(0, -1).map((t) => first + ((seen += t.length) / size) * (last - first))
  if (gaps.length < expected.length) throw new Error('Não achei pausas suficientes na narração: faça uma pausa entre as cenas')
  const cost = (g, e) => 0.5 * Math.abs((g.from + g.to) / 2 - e) - 5 * Math.min(g.to - g.from, 1)
  let rows = [{ total: 0, picked: [] }]
  const none = { total: Infinity, picked: [] }
  // rows[j]: melhor escolha até aqui usando só as pausas antes da j-ésima
  rows = Array(gaps.length + 1).fill(rows[0])
  for (const e of expected) {
    const next = [none]
    gaps.forEach((g, j) => {
      const total = rows[j].total + cost(g, e)
      next.push(total < next[j].total ? { total, picked: [...rows[j].picked, g] } : next[j])
    })
    rows = next
  }
  const { picked } = rows.at(-1)
  return texts.map((_, i) => ({
    start: Math.max(0, (picked[i - 1]?.to ?? first) - 0.1),
    end: (picked[i]?.from ?? last) + 0.1,
  }))
}

/** Textos da narração, na ordem (também é o que se lê para gravar) */
export async function script(scenes, roteiro) {
  const ways = { ...JSON.parse(await readFile('pronuncias.json', 'utf8')), ...roteiro.pronuncia }
  const talking = scenes.filter((s) => s.say)
  return { talking, read: talking.map((s) => s.say), voice: talking.map((s) => spoken(s.say, ways)) }
}

export async function narrate(name, scenes, roteiro) {
  if (roteiro.voz === 'nenhuma') return
  const { talking, voice } = await script(scenes, roteiro)
  if (!talking.length) return
  const recorded = existsSync('gravacoes') && (await readdir('gravacoes')).find((f) => f.replace(/\.\w+$/, '') === name)
  let file
  if (recorded) file = `gravacoes/${recorded}`
  else {
    const take = [voice, roteiro.voz ?? VOICE, roteiro.estilo ?? STYLE, roteiro.tomada ?? 1]
    await mkdir('.cache/falas', { recursive: true })
    file = `.cache/falas/${createHash('sha1').update(JSON.stringify(take)).digest('hex').slice(0, 16)}.wav`
    if (!existsSync(file)) await gemini(voice.join('\n\n'), take[1], take[2], file)
  }
  const { left } = await readAudio(file)
  const found = pauses(left)
  let parts
  if (roteiro.cortes) {
    if (roteiro.cortes.length !== talking.length - 1) throw new Error(`"cortes" precisa de ${talking.length - 1} tempos (em segundos), um entre cada cena`)
    const at = [found.first, ...roteiro.cortes, found.last]
    parts = talking.map((_, i) => ({ start: at[i], end: at[i + 1] }))
  } else parts = split(voice, found)
  talking.forEach((s, i) => (s.voice = { file, ...parts[i] }))
}
