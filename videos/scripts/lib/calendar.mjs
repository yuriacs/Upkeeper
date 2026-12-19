/*
 * Calendário de postagem (calendario.json): o que já foi gerado e publicado, para não repetir
 * conteúdo, e em que dia entra cada vídeo. Situação: gerado → aprovado → publicado.
 */
import { copyFile, mkdir, readFile, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'

const FILE = 'calendario.json'
const FOLDER = 'postar'
const WEEK = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']
const DAY = 86_400_000

const time = (date) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date, n) => new Date(time(date) + n * DAY).toISOString().slice(0, 10)
const apart = (a, b) => Math.abs(time(a) - time(b)) / DAY
const weekday = (date) => WEEK[new Date(time(date)).getUTCDay()]
export const show = (date) => `${weekday(date)} ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
export function today() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export async function readCalendar() {
  let text
  try {
    text = await readFile(FILE, 'utf8')
  } catch {
    throw new Error(`Não achei ${FILE}`)
  }
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new Error(`${FILE} tem um erro de escrita: ${e.message}`)
  }
}

async function save(calendar) {
  calendar.videos.sort((a, b) => a.data.localeCompare(b.data))
  // Grava ao lado e troca: se parar no meio, o calendário antigo continua inteiro
  await writeFile(`${FILE}.tmp`, JSON.stringify(calendar, null, 2) + '\n')
  await rename(`${FILE}.tmp`, FILE)
}

const words = (s) => new Set((s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
/** De 0 a 1: quanto das palavras os dois ganchos têm em comum */
function alike(a, b) {
  const [x, y] = [words(a), words(b)]
  const both = [...x].filter((w) => y.has(w)).length
  return both / Math.max(1, x.size + y.size - both)
}

/** O que impede este vídeo de sair neste dia (vazio: pode) */
function conflicts({ regras, videos }, video, date) {
  const others = videos.filter((v) => v.nome !== video.nome)
  const out = []
  for (const v of others) {
    const days = apart(v.data, date)
    const when = `"${v.nome}" (${show(v.data)})`
    if (v.data === date) out.push(`já tem ${when} nesse dia`)
    if (v.unico && v.unico === video.unico) out.push(`é o mesmo conteúdo de ${when}`)
    const theme = video.temas.find((t) => v.temas.includes(t))
    if (theme && days < regras.dias_mesmo_tema) out.push(`${theme} já é o tema de ${when}: precisa de ${regras.dias_mesmo_tema} dias entre os dois`)
    if (days < regras.dias_mesmo_gancho && alike(v.gancho, video.gancho) >= 0.6) out.push(`a abertura é quase igual à de ${when}`)
  }
  // Dois do mesmo formato só são "seguidos" se não sobra dia de postagem livre entre eles
  const before = others.filter((v) => v.data < date).sort((a, b) => b.data.localeCompare(a.data))[0]
  const after = others.filter((v) => v.data > date).sort((a, b) => a.data.localeCompare(b.data))[0]
  const free = (from, to) => [...slots({ regras }, addDays(from, 1), apart(from, to) - 1)].length > 0
  if (before?.formato === video.formato && !free(before.data, date)) out.push(`seriam dois "${video.formato}" seguidos, com "${before.nome}"`)
  if (after?.formato === video.formato && !free(date, after.data)) out.push(`seriam dois "${video.formato}" seguidos, com "${after.nome}"`)
  return [...new Set(out)]
}

/** Dias de postagem de `from` em diante, com os formatos de cada um */
function* slots({ regras }, from, days = 365) {
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    const formats = regras.semana[weekday(date)]
    if (formats?.length) yield { date, formats }
  }
}

/** Onde o vídeo entra: o dia que ele já tem ou o primeiro livre do formato dele, sem quebrar as regras */
export function place(calendar, video, from = addDays(today(), 1)) {
  const current = calendar.videos.find((v) => v.nome === video.nome)
  if (current) {
    if (current.situacao === 'publicado') return current.data
    const problems = conflicts(calendar, video, current.data)
    if (problems.length) throw new Error(`Repetição no calendário: ${problems.join('; ')}`)
    return current.data
  }
  let first = null
  for (const { date, formats } of slots(calendar, from)) {
    if (!formats.includes(video.formato) || calendar.videos.some((v) => v.data === date)) continue
    const problems = conflicts(calendar, video, date)
    if (!problems.length) {
      // Só cabe daqui a muito tempo: é repetição, e não falta de vaga
      if (first && apart(first.date, date) > 21) break
      return date
    }
    first ??= { date, problems }
  }
  throw new Error(first ? `Repetição no calendário: ${first.problems.join('; ')}` : `Nenhum dia da semana aceita o formato "${video.formato}" (veja "semana" em ${FILE})`)
}

/** Guarda o vídeo que acabou de ser gerado. Gerar de novo mantém o dia, e ele volta a esperar aprovação */
export async function record(video) {
  const calendar = await readCalendar()
  const date = place(calendar, video)
  const old = calendar.videos.find((v) => v.nome === video.nome)
  const situacao = old?.situacao === 'publicado' ? 'publicado' : 'gerado'
  const entry = { ...old, nome: video.nome, data: date, situacao, formato: video.formato, temas: video.temas, ...(video.unico ? { unico: video.unico } : {}), gancho: video.gancho }
  calendar.videos = [...calendar.videos.filter((v) => v !== old), entry]
  await save(calendar)
  return date
}

const info = (file) => stat(file).catch(() => null)

/**
 * Pastas para postar: postar/<data dia>/ com o vídeo e a legenda de cada um que falta publicar. O que
 * mudou de dia, foi publicado ou saiu do calendário sai das pastas (o original continua em out/).
 */
export async function folders() {
  const { videos } = await readCalendar()
  const wanted = new Map()
  for (const v of videos) {
    if (v.situacao === 'publicado' || !(await info(`out/${v.nome}.mp4`))) continue
    const folder = `${v.data} ${weekday(v.data)}`
    wanted.set(`${folder}/${v.nome}.mp4`, `out/${v.nome}.mp4`)
    if (await info(`out/${v.nome}.txt`)) wanted.set(`${folder}/${v.nome}.txt`, `out/${v.nome}.txt`)
  }
  await mkdir(FOLDER, { recursive: true })
  const days = (await readdir(FOLDER)).filter((d) => /^\d{4}-\d{2}-\d{2} [a-z]+$/.test(d))
  for (const day of days) {
    for (const file of await readdir(`${FOLDER}/${day}`)) if (/\.(mp4|txt)$/.test(file) && !wanted.has(`${day}/${file}`)) await rm(`${FOLDER}/${day}/${file}`)
    // Só some se ficou vazia: algo que você guardou ali continua
    await rmdir(`${FOLDER}/${day}`).catch(() => {})
  }
  for (const [to, from] of wanted) {
    const [a, b] = [await info(from), await info(`${FOLDER}/${to}`)]
    if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) continue
    await mkdir(`${FOLDER}/${to.split('/')[0]}`, { recursive: true })
    await copyFile(from, `${FOLDER}/${to}`)
  }
  return new Set([...wanted.keys()].map((k) => k.split('/')[0])).size
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(time(s)) && addDays(s, 0) === s
const average = (list) => Math.round(list.reduce((a, b) => a + b, 0) / list.length).toLocaleString('pt-BR')

const actions = {
  aprovar: (v) => {
    if (v.situacao === 'publicado') throw new Error(`"${v.nome}" já foi publicado`)
    v.situacao = 'aprovado'
    return `Aprovado: ${v.nome}, para ${show(v.data)}`
  },
  publicar: (v, [link, date = today()]) => {
    if (link && !/^https:\/\//.test(link)) throw new Error('O link precisa começar com https://')
    if (!isDate(date)) throw new Error('Use a data no formato AAAA-MM-DD')
    Object.assign(v, { situacao: 'publicado', data: date }, link && { link })
    return `${v.data > today() ? 'Programado na rede' : 'Publicado'}: ${v.nome}, em ${show(v.data)}`
  },
  marcar: (v, [date], calendar) => {
    if (!isDate(date)) throw new Error('Use a data no formato AAAA-MM-DD')
    if (v.situacao === 'publicado') throw new Error(`"${v.nome}" já foi publicado`)
    if (date < today()) throw new Error('Essa data já passou')
    const problems = conflicts(calendar, v, date)
    if (problems.length) throw new Error(`Não dá para pôr nesse dia: ${problems.join('; ')}`)
    v.data = date
    return `Marcado: ${v.nome}, para ${show(date)}`
  },
  numeros: (v, args) => {
    const [vistas, curtidas, comentarios] = args.map(Number)
    if (args.length !== 3 || ![vistas, curtidas, comentarios].every((n) => Number.isInteger(n) && n >= 0)) throw new Error('Use: npm run agenda -- numeros nome vistas curtidas comentarios')
    if (v.situacao !== 'publicado') throw new Error(`"${v.nome}" ainda não foi publicado`)
    v.numeros = { vistas, curtidas, comentarios, em: today() }
    return `Anotado: ${v.nome}, ${vistas.toLocaleString('pt-BR')} visualizações`
  },
  tirar: (v, _, calendar) => {
    if (v.situacao === 'publicado') throw new Error(`"${v.nome}" já foi publicado: ele fica no histórico`)
    calendar.videos = calendar.videos.filter((x) => x !== v)
    return `Tirado do calendário: ${v.nome} (o roteiro continua na pasta)`
  },
}

/** Guarda o que já foi enviado a uma rede, com o link e o dia em que sai lá */
export async function posted(name, link, date) {
  const calendar = await readCalendar()
  actions.publicar(calendar.videos.find((v) => v.nome === name), [link, date])
  await save(calendar)
  await folders()
}

export async function commented(name) {
  const calendar = await readCalendar()
  calendar.videos.find((v) => v.nome === name).comentado = true
  await save(calendar)
}

/** npm run agenda: sem nada, mostra o calendário; com uma ação, muda um vídeo */
export async function agenda([action, name, ...args]) {
  const calendar = await readCalendar()
  if (action) {
    if (!Object.hasOwn(actions, action)) throw new Error(`Ações: ${Object.keys(actions).join(', ')} (ou nada, para ver o calendário)`)
    const find = (n) => calendar.videos.find((v) => v.nome === n)
    // Aprovar aceita vários nomes de uma vez
    const names = action === 'aprovar' ? [name, ...args] : [name]
    const missing = names.find((n) => !find(n))
    if (names.some((n) => !find(n))) throw new Error(`"${missing ?? ''}" não está no calendário (tem: ${calendar.videos.map((v) => v.nome).join(', ') || 'nenhum'})`)
    const message = names.map((n) => actions[action](find(n), args, calendar)).join('\n')
    await save(calendar)
    await folders()
    return message
  }
  const now = today()
  const line = (v) => `  ${show(v.data)}  ${v.nome}  [${v.formato}, ${v.situacao === 'publicado' && v.data > now ? 'programado na rede' : v.situacao}]${v.data < now && v.situacao !== 'publicado' ? '  ATRASADO' : ''}${v.numeros ? `  ${v.numeros.vistas.toLocaleString('pt-BR')} visualizações` : ''}${v.link ? `  ${v.link}` : ''}`
  const done = calendar.videos.filter((v) => v.situacao === 'publicado')
  const next = calendar.videos.filter((v) => v.situacao !== 'publicado')
  const free = [...slots(calendar, addDays(now, 1), calendar.regras.dias_de_folga)].filter((s) => !calendar.videos.some((v) => v.data === s.date))
  const formats = Map.groupBy(done.filter((v) => v.numeros), (v) => v.formato)
  return [
    `Hoje: ${show(now)}`,
    '\nA publicar:', ...(next.length ? next.map(line) : ['  nada']),
    `\nDias sem vídeo nos próximos ${calendar.regras.dias_de_folga} dias:`, ...(free.length ? free.map((s) => `  ${show(s.date)}  (${s.formats.join(' ou ')})`) : ['  nenhum']),
    '\nPublicados e programados (últimos 20):', ...(done.length ? done.slice(-20).map(line) : ['  nenhum']),
    ...(formats.size ? ['\nMédia de visualizações por formato:', ...[...formats].map(([f, l]) => `  ${f}: ${average(l.map((v) => v.numeros.vistas))} (${l.length} vídeo${l.length > 1 ? 's' : ''})`)] : []),
    ...(calendar.ideias.length ? ['\nIdeias guardadas:', ...calendar.ideias.map((i) => `  ${i}`)] : []),
  ].join('\n')
}
