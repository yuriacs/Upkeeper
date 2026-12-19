/*
 * Envio ao YouTube pela API oficial: sobe os vídeos aprovados em modo privado, com dia e hora para o
 * próprio YouTube publicar, e comenta em cada um depois que ele vai ao ar (vídeo privado não aceita comentário).
 */
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { addDays, commented, posted, readCalendar, show, today } from './calendar.mjs'

const TOKEN = '.youtube.json' // a autorização da conta
const PENDING = '.youtube-envio.json' // o envio em andamento: se cair no meio, continua dele e não sobe duas vezes
const SCOPE = 'https://www.googleapis.com/auth/youtube.upload'
// Para comentar, o Google só oferece esta, que é ampla; aqui ela só é usada nos comentários
const COMMENT_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'
const THREADS = 'https://www.googleapis.com/youtube/v3/commentThreads'
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'
const TASK = 'Upkeeper comentarios'
const TITLE_TAGS = ' #commander #mtg'
const TAGS = ['magic the gathering', 'commander', 'edh', 'mtg', 'mtg brasil', 'precon', 'magic online', 'upkeeper']
const MARGIN = 15 * 60_000 // o YouTube precisa de um tempo para processar antes da hora

const json = (file) => readFile(file, 'utf8').then(JSON.parse, (e) => {
  if (e.code === 'ENOENT') return null
  throw new Error(`Não consegui ler ${file}: ${e.message}`)
})
async function write(file, data) {
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 2) + '\n')
  await rename(`${file}.tmp`, file)
}

// ---------------------------------------------------------------- autorização

async function client() {
  const files = (await readdir('.')).filter((f) => /^client_secret.*\.json$/.test(f))
  if (!files.length) throw new Error('Falta o arquivo de acesso do Google (client_secret....json) na pasta videos. O passo a passo está em youtube/ENVIO.md')
  if (files.length > 1) throw new Error(`Há mais de um arquivo de acesso na pasta videos (${files.join(', ')}): deixe só o atual`)
  const { installed } = await json(files[0])
  if (!installed) throw new Error('Esse arquivo de acesso não é do tipo "App para computador". Crie outro cliente com esse tipo (veja youtube/ENVIO.md)')
  return installed
}

async function token(params) {
  const { client_id, client_secret } = await client()
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ client_id, client_secret, ...params }), signal: AbortSignal.timeout(30_000),
  })
  const body = await res.json().catch(() => ({}))
  if (res.ok) return body
  if (body.error === 'invalid_grant') throw new Error('A autorização do YouTube venceu ou foi retirada. Rode: npm run postar -- --entrar')
  throw new Error(`O Google recusou o acesso: ${body.error_description ?? body.error ?? res.status}`)
}

/** Abre a página do Google e guarda a autorização que a pessoa der */
export async function login() {
  const { client_id } = await client()
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(16).toString('base64url')
  let answer
  const code = new Promise((resolve, reject) => (answer = { resolve, reject }))
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname !== '/' || url.searchParams.get('state') !== state) return res.writeHead(404).end()
    const ok = url.searchParams.get('code')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
    res.end(`<p style="font:20px sans-serif;margin:60px">${ok ? 'Pronto! Pode fechar esta aba.' : 'A autorização não foi dada. Pode fechar esta aba.'}</p>`)
    if (ok) answer.resolve(ok)
    else answer.reject(new Error('A autorização não foi dada'))
  })
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
  const redirect_uri = `http://127.0.0.1:${server.address().port}`
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id, redirect_uri, response_type: 'code', scope: `${SCOPE} ${COMMENT_SCOPE}`, state, access_type: 'offline', prompt: 'consent',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`
  console.log(`\nAutorize no navegador, com a conta do canal. Se a página não abrir, copie este endereço:\n\n${url}\n`)
  const open = { win32: ['rundll32', 'url.dll,FileProtocolHandler'], darwin: ['open'] }[process.platform] ?? ['xdg-open']
  spawn(open[0], [...open.slice(1), url], { stdio: 'ignore' }).on('error', () => {})
  const timer = setTimeout(() => answer.reject(new Error('Passaram 10 minutos sem resposta. Rode de novo')), 600_000)
  try {
    const { refresh_token, scope = '' } = await token({ grant_type: 'authorization_code', code: await code, code_verifier: verifier, redirect_uri })
    if (!refresh_token || !scope.split(' ').includes(SCOPE)) throw new Error('Faltou marcar a permissão de enviar vídeos. Rode de novo e deixe a caixa marcada')
    await write(TOKEN, { refresh_token, scope })
    if (!scope.split(' ').includes(COMMENT_SCOPE)) return 'Conta autorizada só para enviar vídeos. Para comentar sozinho, rode de novo e marque as duas permissões'
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }
  return 'Conta autorizada. Agora é só rodar npm run postar'
}

async function access(scope = SCOPE) {
  const saved = await json(TOKEN)
  if (!saved) throw new Error('Falta autorizar a conta do canal. Rode: npm run postar -- --entrar')
  if (scope !== SCOPE && !saved.scope?.split(' ').includes(scope)) throw new Error('Falta a permissão para comentar. Rode: npm run postar -- --entrar, e marque as duas permissões')
  return (await token({ grant_type: 'refresh_token', refresh_token: saved.refresh_token })).access_token
}

// ---------------------------------------------------------------- textos

/** Título, descrição e o resto, a partir do roteiro */
async function texts(name) {
  const r = await json(`roteiros/${name}.json`)
  if (!r) throw new Error(`Não achei roteiros/${name}.json`)
  if (!r.titulo_youtube) throw new Error(`${name}: falta "titulo_youtube" no roteiro`)
  if (!r.legenda) throw new Error(`${name}: falta "legenda" no roteiro`)
  const title = r.titulo_youtube + (r.titulo_youtube.length + TITLE_TAGS.length <= 100 ? TITLE_TAGS : '')
  // Da legenda ficam o gancho e as hashtags; o convite é o do canal
  const parts = r.legenda.split(/\n\s*\n/).map((p) => p.trim())
  const tags = parts.filter((p) => /^#/.test(p)).join(' ')
  const hook = parts.filter((p) => !/^#/.test(p) && !/upkeeper\.online/.test(p))
  const description = [
    ...hook,
    'Jogue Commander de graça, direto no navegador: https://www.upkeeper.online',
    'Vídeo novo todo dia. Inscreva-se pra não perder.',
    tags || '#commander #mtg #magicthegathering',
    'Conteúdo de fã não oficial, permitido pela Fan Content Policy. Não aprovado nem endossado pela Wizards of the Coast.',
  ].join('\n\n')
  if (title.length > 100) throw new Error(`${name}: o título tem ${title.length} letras, e o YouTube aceita até 100`)
  if (/[<>]/.test(title + description)) throw new Error(`${name}: o YouTube não aceita < nem > no título ou na descrição`)
  return { title, description }
}

// ---------------------------------------------------------------- envio

const REASONS = {
  uploadLimitExceeded: 'O canal chegou ao limite de envios do dia. Tente de novo amanhã',
  quotaExceeded: 'A cota diária da API acabou. Tente de novo amanhã',
  rateLimitExceeded: 'Muitos envios seguidos. Espere um pouco e rode de novo',
  youtubeSignupRequired: 'Essa conta do Google não tem canal. Rode npm run postar -- --entrar e escolha a do canal',
  accessNotConfigured: 'A YouTube Data API v3 não está ativada no projeto do Google (veja youtube/ENVIO.md)',
  SERVICE_DISABLED: 'A YouTube Data API v3 não está ativada no projeto do Google (veja youtube/ENVIO.md)',
}
async function refused(res) {
  const { error } = await res.json().catch(() => ({}))
  const reason = error?.errors?.[0]?.reason ?? error?.details?.find((d) => d.reason)?.reason
  return new Error(REASONS[reason] ?? `O YouTube recusou: ${error?.message ?? res.status}${reason ? ` (${reason})` : ''}`)
}

/** Quanto já chegou: o vídeo pronto, o próximo byte, ou null se o envio não existe mais */
async function progress(uri, size) {
  const res = await fetch(uri, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` }, signal: AbortSignal.timeout(60_000) })
  if (res.status === 308) return { next: Number(res.headers.get('range')?.split('-')[1] ?? -1) + 1 }
  if (res.ok) return { video: await res.json() }
  if (res.status === 404 || res.status === 410) return null
  throw await refused(res)
}

async function send({ uri, size }, file, next = 0) {
  const blob = await openAsBlob(file)
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(uri, {
        method: 'PUT', body: blob.slice(next), signal: AbortSignal.timeout(30 * 60_000),
        headers: { 'Content-Type': 'video/mp4', ...(next ? { 'Content-Range': `bytes ${next}-${size - 1}/${size}` } : {}) },
      })
      if (res.ok) return await res.json()
      if (res.status < 500 && res.status !== 308) throw Object.assign(await refused(res), { final: true })
    } catch (e) {
      if (e.final) throw e
    }
    if (attempt === 4) throw new Error('A conexão caiu várias vezes. Rode de novo: o envio continua de onde parou')
    await new Promise((done) => setTimeout(done, 2000 * 2 ** attempt))
    const state = await progress(uri, size).catch((e) => {
      if (e.cause || e.name === 'TimeoutError') return { next }
      throw e
    })
    if (!state) throw new Error('O YouTube descartou esse envio no meio. Rode de novo')
    if (state.video) return state.video
    next = state.next
  }
}

async function finish({ nome, data, quando }, video) {
  const link = `https://www.youtube.com/shorts/${video.id}`
  await posted(nome, link, data)
  await rm(PENDING, { force: true })
  const at = video.status?.publishAt
  if (!at || Date.parse(at) !== Date.parse(quando)) throw new Error(`${nome} subiu (${link}), mas o YouTube não confirmou o horário. Confira no YouTube Studio antes de enviar os outros`)
  return `${show(data)}  ${nome}  ${link}  (canal: ${video.snippet?.channelTitle ?? '?'})`
}

/** Um envio que parou no meio: termina o que já tinha chegado ou abre caminho para recomeçar */
async function resume(log) {
  const pending = await json(PENDING)
  if (!pending) return
  const state = await progress(pending.uri, pending.size)
  if (state?.video) return log(await finish(pending, state.video))
  const file = `out/${pending.nome}.mp4`
  const { size, mtimeMs } = await stat(file).catch(() => ({}))
  const video = (await readCalendar()).videos.find((v) => v.nome === pending.nome)
  const same = size === pending.size && mtimeMs === pending.mtimeMs && video?.situacao === 'aprovado' && video.data === pending.data
  if (state && same && Date.parse(pending.quando) > Date.now() + MARGIN) return log(await finish(pending, await send(pending, file, state.next)))
  await rm(PENDING)
  if (!state) throw new Error(`O envio de "${pending.nome}" parou no meio e já venceu. Veja no YouTube Studio se ele está lá: se estiver, rode npm run agenda -- publicar ${pending.nome} com o link e a data; se não, é só rodar de novo`)
}

/**
 * npm run postar: envia os aprovados dos próximos `dias` dias (ou só os `names`), cada um programado para
 * o seu dia. Com `preview`, só mostra o que seria enviado.
 */
export async function post(names, { preview = false, days = 14, log = console.log } = {}) {
  if (!preview) await resume(log)
  const { videos, regras } = await readCalendar()
  const hour = regras.hora ?? '19:00'
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) throw new Error('"hora" no calendario.json precisa ser como "19:00"')
  for (const n of names) if (!videos.some((v) => v.nome === n)) throw new Error(`"${n}" não está no calendário`)
  const chosen = videos.filter((v) => v.situacao !== 'publicado' && (names.length ? names.includes(v.nome) : v.data <= addDays(today(), days)))
  const queue = []
  for (const v of chosen) {
    const quando = `${v.data}T${hour}:00-03:00` // horário de Brasília
    if (Date.parse(quando) < Date.now() + MARGIN) log(`Pulei ${v.nome}: a hora dele (${show(v.data)}, ${hour}) já passou ou está em cima. Mude o dia com npm run agenda -- marcar`)
    else if (v.situacao !== 'aprovado' && !preview) log(`Pulei ${v.nome} (${show(v.data)}): falta aprovar`)
    else queue.push({ nome: v.nome, aprovado: v.situacao === 'aprovado', data: v.data, quando, ...(await texts(v.nome)) })
  }
  for (const v of queue) v.file = await stat(`out/${v.nome}.mp4`).catch(() => { throw new Error(`Falta o vídeo out/${v.nome}.mp4`) })
  if (preview) {
    for (const v of queue) log(`\n=== ${show(v.data)}, ${hour} - ${v.nome}${v.aprovado ? '' : ' (falta aprovar)'}\n${v.title}\n\n${v.description}`)
    return `${queue.length} vídeo(s), ${queue.filter((v) => v.aprovado).length} aprovado(s). Nada foi enviado`
  }
  if (!queue.length) return 'Nada para enviar'
  for (const { nome, data, quando, title, description, file: { size, mtimeMs } } of queue) {
    const res = await fetch(UPLOAD, {
      method: 'POST', signal: AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${await access()}`, 'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': 'video/mp4',
      },
      body: JSON.stringify({
        snippet: { title, description, tags: TAGS, categoryId: '20', defaultLanguage: 'pt-BR', defaultAudioLanguage: 'pt-BR' },
        status: { privacyStatus: 'private', publishAt: new Date(quando).toISOString(), selfDeclaredMadeForKids: false },
      }),
    })
    const uri = res.headers.get('location')
    if (!res.ok || !uri) throw await refused(res)
    const pending = { nome, data, quando, size, mtimeMs, uri }
    await write(PENDING, pending)
    log(await finish(pending, await send(pending, `out/${nome}.mp4`)))
  }
  return `${queue.length} vídeo(s) programados no YouTube para as ${hour}`
}

// ---------------------------------------------------------------- comentário

const videoId = (link) => link?.match(/(?:shorts\/|v=|youtu\.be\/)([\w-]{6,})/)?.[1]

/** npm run comentar: põe o comentário padrão nos vídeos que foram ao ar nos últimos 7 dias e ainda não o têm */
export async function comment(log = console.log) {
  const { videos, regras } = await readCalendar()
  const text = regras.comentario?.trim()
  if (!text) return 'Sem comentário padrão ("comentario", em regras, no calendario.json)'
  const live = (v) => Date.parse(`${v.data}T${regras.hora ?? '19:00'}:00-03:00`) < Date.now()
  const queue = videos.filter((v) => v.situacao === 'publicado' && !v.comentado && videoId(v.link) && v.data >= addDays(today(), -7) && live(v))
  if (!queue.length) return 'Nenhum vídeo esperando comentário'
  const headers = { Authorization: `Bearer ${await access(COMMENT_SCOPE)}`, 'Content-Type': 'application/json; charset=UTF-8' }
  let failed = 0
  for (const v of queue) {
    const id = videoId(v.link)
    try {
      // Se caiu antes de anotar, o comentário já está lá
      const list = await fetch(`${THREADS}?${new URLSearchParams({ part: 'snippet', videoId: id, order: 'time', maxResults: '100', textFormat: 'plainText' })}`, { headers, signal: AbortSignal.timeout(60_000) })
      if (!list.ok) throw await refused(list)
      const there = (await list.json()).items?.some((t) => t.snippet.topLevelComment.snippet.textDisplay.trim() === text)
      if (!there) {
        const res = await fetch(`${THREADS}?part=snippet`, {
          method: 'POST', headers, signal: AbortSignal.timeout(60_000),
          body: JSON.stringify({ snippet: { videoId: id, topLevelComment: { snippet: { textOriginal: text } } } }),
        })
        if (!res.ok) throw await refused(res)
      }
      await commented(v.nome)
      log(`Comentado: ${v.nome}  ${v.link}`)
    } catch (e) {
      failed++
      log(`${v.nome}: ${e.message}`)
    }
  }
  if (failed) throw new Error(`${failed} vídeo(s) sem comentário: tento de novo na próxima vez`)
  return 'Comentários em dia'
}

/** Na tarefa do Windows ninguém vê a tela: o resultado da última vez fica em .youtube-comentarios.txt */
export async function commentLogged() {
  const lines = [new Date().toLocaleString('pt-BR')]
  const message = await comment((l) => lines.push(l)).catch((e) => `ERRO: ${e.message}`)
  await writeFile('.youtube-comentarios.txt', [...lines, message].join('\n') + '\n')
  return message
}

/** npm run comentar -- --agendar: o Windows passa a rodar o comando todo dia, 10 e 70 minutos depois da postagem */
export async function schedule() {
  if (process.platform !== 'win32') throw new Error('O agendamento só funciona no Windows')
  const { regras } = await readCalendar()
  const [h, m] = (regras.hora ?? '19:00').split(':').map(Number)
  const at = (extra) => new Date(Date.UTC(2000, 0, 1, h, m + extra)).toISOString().slice(11, 16)
  const q = (s) => `'${s.replaceAll("'", "''")}'`
  const script = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ${q(`--headless "${process.execPath}" scripts\\make.mjs comentar --registro`)} -WorkingDirectory ${q(process.cwd())}
$t = @((New-ScheduledTaskTrigger -Daily -At '${at(10)}'), (New-ScheduledTaskTrigger -Daily -At '${at(70)}'))
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName ${q(TASK)} -Action $a -Trigger $t -Settings $s -Force | Out-Null`
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: ['ignore', 'ignore', 'inherit'] })
  const code = await new Promise((done, fail) => child.on('error', fail).on('exit', done))
  if (code) throw new Error('O Windows não aceitou o agendamento')
  return `Agendado: todo dia às ${at(10)} e às ${at(70)} (tarefa "${TASK}" no Agendador de Tarefas do Windows)`
}
