/*
 * Artes do canal do YouTube. Usa o Chrome que o Remotion já baixou em videos/ (npm install lá, uma vez).
 *
 *   node youtube/gerar.mjs                                         foto, banner e marca d'água
 *   node youtube/gerar.mjs capa "Título do vídeo" [pose] [imagem]  capa de vídeo longo (1280×720)
 *
 * No título, *asteriscos* pintam o trecho de dourado. Pose: o nome de um arquivo de mascote/.
 * Imagem (opcional): um print ou arte para o fundo da capa.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const url = (path) => pathToFileURL(resolve(here, path)).href
const pose = (name) => url(`mascote/${name}.png`)

function findChrome() {
  const root = join(here, '../videos/node_modules/.remotion')
  const found = existsSync(root) && readdirSync(root, { recursive: true }).find((f) => /chrome-headless-shell(\.exe)?$/.test(f) && statSync(join(root, f)).isFile())
  if (!found) throw new Error('Chrome não encontrado: rode "npm install" e gere um vídeo na pasta videos/ primeiro.')
  return join(root, found)
}

const CSS = `
@font-face { font-family: Condensed; src: url(${url('../backend/assets/fonts/BarlowCondensed-Bold.ttf')}) }
@font-face { font-family: Barlow; src: url(${url('../backend/assets/fonts/Barlow-SemiBold.ttf')}) }
* { box-sizing: border-box; margin: 0 }
body { overflow: hidden; position: relative; color: #f2f2f0; font-family: Barlow }
img, .abs { position: absolute }
`

const SEATS = { green: '16 208 140', blue: '31 176 245', purple: '166 132 255', gold: '236 185 63' }

/** Foto de perfil: o rosto do mascote, com folga para o recorte em círculo. */
const avatar = () => `<style>
body { background: radial-gradient(circle at 50% 46%, #ffdc7c 0%, #ecb93f 48%, #d1922a 100%) }
</style><img src="${pose('de-frente')}" style="width:770px;left:-24px;top:52px">`

/** Banner: a mesa do Upkeeper vista de cima, com os quatro lugares e as cartas viradas para baixo. */
function banner() {
  const card = (x, y, seat, tapped) => `<div class="abs card" style="left:${x}px;top:${y}px;--c:${SEATS[seat]};${tapped ? 'transform:rotate(90deg)' : ''}"><i></i></div>`
  // Cada lugar: duas fileiras de cartas; os números são as posições na fileira, "t" é carta virada.
  const rows = [
    ['green', 60, 60, ['0', '1', '2', '3t', '5', '6']], ['green', 60, 300, ['0', '2', '3', '5t']],
    ['blue', 1330, 60, ['0', '1t', '3', '4', '5', '6']], ['blue', 1330, 300, ['1', '3', '4', '6']],
    ['purple', 60, 950, ['0', '2', '3t', '5']], ['purple', 60, 1190, ['0', '1', '2', '3', '5t']],
    ['gold', 1330, 950, ['1', '2t', '4', '6']], ['gold', 1330, 1190, ['0', '1', '3', '4t', '6']],
  ]
  const cards = rows.flatMap(([seat, x, y, slots]) => slots.map((s) => card(x + parseInt(s) * 172 + (s.endsWith('t') ? 27 : 0), y, seat, s.endsWith('t')))).join('')
  const seat = (name, x, y, at) => `<div class="abs seat" style="left:${x}px;top:${y}px;--c:${SEATS[name]};--at:${at}"></div>`
  return `<style>
body { background: #09090b }
.seat { width: 1268px; height: 708px; border: 3px solid rgb(var(--c) / .55); border-radius: 22px;
  background: radial-gradient(120% 120% at var(--at), rgb(var(--c) / .34), rgb(var(--c) / .07) 62%), #0d0d10 }
.card { width: 136px; height: 190px; border-radius: 11px; border: 4px solid rgb(var(--c) / .75); box-shadow: 0 14px 26px #000a;
  background: radial-gradient(circle at 50% 45%, #4a2d63, #24143a 60%, #140b22) }
.card i { position: absolute; inset: 12px; border: 2px solid rgb(var(--c) / .4); border-radius: 5px }
.card i::after { content: ''; position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px; transform: rotate(45deg); border: 4px solid rgb(var(--c) / .75) }
.plate { left: 590px; top: 525px; width: 1380px; height: 390px; border-radius: 34px; background: #0b0a0e; border: 4px solid #ecb93f; box-shadow: 0 24px 80px #000c;
  display: flex; flex-direction: column; align-items: center; justify-content: center }
.plate img { position: static; width: 860px }
.line { font: 68px/1 Condensed; text-transform: uppercase; margin-top: 24px; white-space: nowrap }
.line b { font-weight: inherit; color: #ecb93f }
.mascot { filter: drop-shadow(0 24px 34px #000b) }
</style>
${seat('green', 8, 8, '0% 0%')}${seat('blue', 1284, 8, '100% 0%')}${seat('purple', 8, 724, '0% 100%')}${seat('gold', 1284, 724, '100% 100%')}
${cards}
<div class="abs plate"><img src="${pose('nome')}"><div class="line">Commander online, <b>de graça</b>, no navegador</div></div>
<img class="mascot" src="${pose('apontando')}" style="width:850px;left:-85px;top:500px">
<img class="mascot" src="${pose('trofeu')}" style="width:800px;left:1815px;top:502px">`
}

/** Marca d'água: só a cabeça, legível em 150 px sobre qualquer vídeo. */
const watermark = () => `<div class="abs" style="inset:0;background:url(${url('../frontend/public/logo-mark.webp')}) center/100% no-repeat"></div>`

function cover(title, name = 'apontando', image) {
  const safe = title.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\*(.+?)\*/g, '<b>$1</b>')
  return `<style>
body { background: radial-gradient(90% 130% at 82% 60%, #57408a 0%, #24173f 45%, #0b0a0e 100%) }
.bg { inset: 0; ${image ? `background: linear-gradient(90deg, #09090bf2 25%, #09090b66 75%), url("${pathToFileURL(resolve(image)).href}") center/cover` : ''} }
.box { left: 56px; top: 120px; width: 630px; height: 544px; display: flex; align-items: center }
h1 { font: 170px/.94 Condensed; text-transform: uppercase; text-shadow: 0 6px 0 #09090b, 0 10px 30px #000c }
h1 b { font-weight: inherit; color: #ecb93f }
</style><div class="abs bg"></div>
<img src="${pose('nome')}" style="width:300px;left:56px;top:44px">
<div class="abs box"><h1>${safe}</h1></div>
<img src="${pose(name)}" style="height:720px;right:-85px;top:20px;filter:drop-shadow(0 18px 30px #000c)">
<script>
const h = document.querySelector('h1'), box = document.querySelector('.box')
window.fit = () => { for (let s = 170; s > 60 && (h.scrollHeight > box.clientHeight || h.scrollWidth > box.clientWidth); s -= 4) h.style.fontSize = s + 'px' }
</script>`
}

/** Abre o Chrome sem janela e devolve `send`, que manda um comando do DevTools e espera a resposta. */
async function openChrome(profile) {
  const chrome = spawn(findChrome(), ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'])
  const address = await new Promise((done, fail) => {
    let log = ''
    chrome.stderr.on('data', (data) => { log += data; const found = log.match(/ws:\/\/\S+/); if (found) done(found[0]) })
    chrome.on('exit', () => fail(new Error(`O Chrome fechou: ${log}`)))
  })
  const socket = new WebSocket(address)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  const waiting = new Map()
  let last = 0
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    const answer = waiting.get(id)
    if (!answer) return
    waiting.delete(id)
    if (error) answer.fail(new Error(error.message))
    else answer.done(result)
  }
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
    waiting.set(++last, { done, fail })
    socket.send(JSON.stringify({ id: last, method, params, sessionId }))
  })
  return { chrome, send }
}

/** Cada arte é { file, width, height, body }; todas saem do mesmo Chrome. */
async function render(arts) {
  const dir = mkdtempSync(join(tmpdir(), 'upkeeper-yt-'))
  const { chrome, send } = await openChrome(join(dir, 'perfil'))
  const limit = setTimeout(() => { chrome.kill(); console.error('Passou de 60 segundos sem terminar.'); process.exit(1) }, 60_000)
  try {
    await Promise.all(arts.map(async ({ file, width, height, body }) => {
      const page = join(dir, `${file}.html`)
      writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${CSS}body{width:${width}px;height:${height}px}</style>${body}`)
      const { targetId } = await send('Target.createTarget', { url: pathToFileURL(page).href })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId)
      await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId)
      const ready = `new Promise((ok) => document.readyState === 'complete' ? ok() : addEventListener('load', ok))
        .then(() => document.fonts.ready).then(() => Promise.all([...document.images].map((i) => i.decode())))
        .then(() => window.fit?.()).then(() => location.href)`
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: ready, awaitPromise: true }, sessionId)
      if (exceptionDetails || result.value === 'about:blank') throw new Error(`${file}: a página não carregou (${exceptionDetails?.exception?.description ?? result.value})`)
      const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId)
      writeFileSync(join(here, 'artes', file), Buffer.from(data, 'base64'))
      console.log(`youtube/artes/${file}`)
    }))
  } finally {
    clearTimeout(limit)
    const closed = new Promise((done) => chrome.once('exit', done))
    await Promise.race([send('Browser.close').then(() => closed), new Promise((done) => setTimeout(done, 3000))]).catch(() => {})
    chrome.kill()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

const [command, title, name, image] = process.argv.slice(2)
if (command === 'capa') {
  if (!title) throw new Error('Falta o título: node youtube/gerar.mjs capa "Título do vídeo"')
  if (name && !existsSync(join(here, 'mascote', `${name}.png`))) throw new Error(`Pose "${name}" não existe em youtube/mascote.`)
  if (image && !existsSync(image)) throw new Error(`Imagem não encontrada: ${image}`)
  const slug = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  await render([{ file: `capa-${slug}.png`, width: 1280, height: 720, body: cover(title, name, image) }])
} else {
  await render([
    { file: 'foto-de-perfil.png', width: 800, height: 800, body: avatar() },
    { file: 'banner.png', width: 2560, height: 1440, body: banner() },
    { file: 'marca-dagua.png', width: 150, height: 150, body: watermark() },
  ])
}
process.exit(0)
