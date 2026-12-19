/*
 * As poses do mago (public/stickers) em cada cena. O roteiro escolhe pelo humor da fala, no campo
 * "stickers"; onde não escolheu, entra a pose do momento que está há mais tempo sem aparecer.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'

const USED = '.cache/stickers.json'
// Só poses que servem para qualquer fala daquele momento; as outras (angry, sad, oops...) dependem do roteiro
const POOLS = {
  abertura: ['thinking', 'surprised', 'scheming', 'suspicious', 'smug', 'shy', 'deadpan', 'panicked'],
  deck: ['smug', 'scheming', 'love', 'happy', 'laughing', 'surprised'],
  numeros: ['thinking', 'surprised', 'happy', 'love', 'smug'],
  ponto: ['scheming', 'smug', 'laughing', 'surprised', 'happy'],
  votacao: ['suspicious', 'thinking', 'deadpan', 'scheming', 'shy'],
  contagem: ['wait', 'nervous', 'suspicious', 'sleepy', 'panicked', 'shy'],
  resposta: ['celebrate', 'laughing', 'happy', 'surprised', 'trophy'],
  resultado: ['trophy', 'celebrate', 'laughing', 'surprised'],
  momento: ['happy', 'love', 'surprised', 'celebrate'],
  final: ['you', 'happy', 'love', 'celebrate', 'trophy', 'smug', 'laughing'],
}

/** Nome da cena no campo "stickers"; null onde não cabe (grade de cartas, comparação, jogada e votação de 4) */
function slot(s) {
  if (s.type === 'point') return `ponto${s.n}`
  if (['grid', 'versus', 'play'].includes(s.type) || (s.type === 'vote' && s.cards.length > 2)) return null
  return s.key ?? `deck${s.n}`
}

/** Cenas que ganham sticker sem o roteiro pedir: abertura, final e mais duas, conforme o formato */
function automatic(format, scenes) {
  const points = scenes.filter((s) => s.type === 'point')
  const last = `ponto${points.length}`
  const extra = {
    escolha: ['deck2', 'deck4'], deck: ['numeros', last], comandante: ['ponto1', last], duelo: ['deck2', 'votacao'],
    adivinhe: ['contagem', 'resposta'], jogada: ['resultado'], site: [`momento${scenes.filter((s) => s.type === 'screen').length}`],
  }
  return ['abertura', ...(extra[format] ?? []), 'final']
}

export async function putStickers(name, format, scenes, wanted = {}) {
  const poses = (await readdir('public/stickers')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
  const slots = new Map(scenes.map((s) => [slot(s), s]).filter(([k]) => k))
  for (const [k, pose] of Object.entries(wanted)) {
    if (!slots.has(k)) throw new Error(`"stickers" não tem lugar em "${k}" (use: ${[...slots.keys()].join(', ')})`)
    if (pose && !poses.includes(pose)) throw new Error(`Não existe o sticker "${pose}" (tem: ${poses.join(', ')})`)
  }
  const all = existsSync(USED) ? JSON.parse(await readFile(USED, 'utf8')) : []
  const mine = all.find((u) => u.video === name) // gerar de novo não troca as poses
  const used = all.filter((u) => u !== mine)
  const history = used.flatMap((u) => Object.values(u.poses))
  const auto = automatic(format, scenes).filter((k) => slots.has(k) && !Object.hasOwn(wanted, k))
  const picked = Object.fromEntries(Object.entries(wanted).filter(([, pose]) => pose))
  for (const k of auto) if (poses.includes(mine?.poses[k]) && !Object.values(picked).includes(mine.poses[k])) picked[k] = mine.poses[k]
  for (const k of auto) {
    if (picked[k]) continue
    const pool = POOLS[k.replace(/\d+$/, '')]
    const free = pool.filter((p) => !Object.values(picked).includes(p))
    picked[k] = (free.length ? free : pool).map((p) => [p, history.lastIndexOf(p)]).sort((a, b) => a[1] - b[1])[0][0]
  }
  for (const [k, pose] of Object.entries(picked)) slots.get(k).sticker = pose
  // Na abertura, um vídeo de cada lado
  const right = mine?.right ?? !used.at(-1)?.right
  scenes[0].right = right
  const entry = { video: name, right, poses: picked }
  await mkdir('.cache', { recursive: true })
  await writeFile(USED, JSON.stringify(mine ? all.map((u) => (u === mine ? entry : u)) : [...all, entry], null, 1))
}
