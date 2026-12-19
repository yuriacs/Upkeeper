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

const ICONS = {
  instagram: '<g fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2.2" y="2.2" width="19.6" height="19.6" rx="5.6"/><circle cx="12" cy="12" r="4.6"/></g><circle cx="17.7" cy="6.3" r="1.5"/>',
  x: '<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>',
  discord: '<path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.37-.44.86-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6.01-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.98 0c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/>',
}
/** Redes do banner: cada grupo é uma lista de ícones e o texto deles. */
const SOCIAL = [
  [['instagram', 'x'], '@upkeeperonline'],
  [['discord'], 'discord.gg/tcKzY3cdtM'],
]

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
.plate img { position: static; width: 740px }
.line { font: 62px/1 Condensed; text-transform: uppercase; margin-top: 18px; white-space: nowrap }
.line b { font-weight: inherit; color: #ecb93f }
.social { display: flex; gap: 52px; margin-top: 24px; font: 46px/1 Barlow; white-space: nowrap }
.social span { display: flex; align-items: center; gap: 16px }
.social svg { width: 48px; height: 48px; fill: currentColor; color: #ecb93f }
.mascot { filter: drop-shadow(0 24px 34px #000b) }
</style>
${seat('green', 8, 8, '0% 0%')}${seat('blue', 1284, 8, '100% 0%')}${seat('purple', 8, 724, '0% 100%')}${seat('gold', 1284, 724, '100% 100%')}
${cards}
<div class="abs plate"><img src="${pose('nome')}"><div class="line">Commander online, <b>de graça</b>, no navegador</div>
<div class="social">${SOCIAL.map(([icons, text]) => `<span>${icons.map((i) => `<svg viewBox="0 0 24 24">${ICONS[i]}</svg>`).join('')}${text}</span>`).join('')}</div></div>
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
    // O Windows às vezes ainda segura a pasta temporária; as artes já estão salvas.
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* fica para a limpeza do sistema */ }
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
