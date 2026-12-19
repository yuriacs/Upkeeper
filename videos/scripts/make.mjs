/*
 * A fábrica: lê roteiros/<nome>.json e gera out/<nome>.mp4 (e a legenda em out/<nome>.txt).
 *   npm run video -- nome [outro-nome ...]   gera estes
 *   npm run video -- todos                   gera todos os da pasta
 *   npm run ver -- nome                      abre no editor, sem gerar
 *   npm run falas -- nome                    mostra o texto para gravar a narração
 *   npm run conferir -- nome                 quadros e transcrição de um vídeo pronto
 *   npm run pastas                           refaz postar/<dia>/ com o vídeo e a legenda (relê as legendas)
 *   npm run agenda                           calendário de postagem (aprovar, publicar, marcar...)
 *   npm run postar                           envia os aprovados ao YouTube, programados (--ver: só mostra)
 *   npm run comentar                         comenta nos que já foram ao ar (--agendar: todo dia, sozinho)
 *   npm run novo -- formato nome             cria um roteiro para preencher
 */
import { spawn } from 'node:child_process'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { pickSong } from './lib/audio.mjs'
import { agenda, folders, place, readCalendar, record, show } from './lib/calendar.mjs'
import { FORMATS, prepare } from './lib/formats.mjs'
import { review } from './lib/review.mjs'
import { soundtrack } from './lib/sound.mjs'
import { comment, commentLogged, login, post, schedule } from './lib/youtube.mjs'

const TEMPLATES = {
  escolha: { titulo: 'Qual precon você pegaria?', decks: [], chamada: 'Comenta o número do seu' },
  deck: { titulo: '', deck: 'slug-do-precon', plano: [{ titulo: 'Frase curta', texto: 'Uma explicação de até duas linhas.', carta: 'Sol Ring' }] },
  comandante: { titulo: '', comandante: 'Nome em inglês', motivos: [{ titulo: 'Frase curta', texto: 'Uma explicação de até duas linhas.' }] },
  jogada: { titulo: 'Olha essa jogada', replay: 'link público do replay', final: 'Jogue a sua hoje' },
  duelo: { titulo: '', decks: ['slug-do-precon-1', 'slug-do-precon-2'], planos: ['Frase curta', 'Frase curta'], chamada: 'Comenta 1 ou 2' },
  adivinhe: { titulo: 'Adivinhe o comandante', comandante: 'Nome em inglês', pistas: ['A mais difícil', 'Uma média', 'A mais fácil'] },
  site: { titulo: '', momentos: [{ titulo: 'Frase curta', video: 'nome-do-arquivo-em-telas', fala: 'O que a voz conta enquanto o vídeo passa.' }] },
}

// --sem-agenda: não confere repetição nem guarda no calendário (para testar)
const [command, ...rest] = process.argv.slice(2)
const args = rest.filter((a) => a !== '--sem-agenda')
// Os vídeos do mesmo comando já contam uns para os outros, na ordem em que foram pedidos
const planned = []
const check = rest.includes('--sem-agenda') ? undefined : async (post) => {
  const calendar = await readCalendar()
  calendar.videos.push(...planned.filter((p) => !calendar.videos.some((v) => v.nome === p.nome)))
  planned.push({ ...post, data: place(calendar, post) })
}
const fail = (message) => {
  console.error(`\n${message}\n`)
  process.exit(1)
}
// Sem process.exit: no Windows ele quebra se ainda há conexão aberta
const finish = (job) => job.then((m) => console.log(`\n${m}\n`), (e) => {
  console.error(`\n${e.message}\n`)
  process.exitCode = 1
})
const roteiroSong = (r) => r.musica ?? 'nenhuma'
const validName = (n) => /^[a-z0-9][a-z0-9-]*$/.test(n)

async function read(name) {
  if (!validName(name)) throw new Error('O nome só pode ter letras minúsculas, números e hífen')
  let text
  try {
    text = await readFile(`roteiros/${name}.json`, 'utf8')
  } catch {
    throw new Error(`Não achei roteiros/${name}.json`)
  }
  let roteiro
  try {
    roteiro = JSON.parse(text)
  } catch (e) {
    throw new Error(`roteiros/${name}.json tem um erro de escrita: ${e.message}`)
  }
  // Campo vazio no roteiro = usar o texto padrão do formato
  for (const [k, v] of Object.entries(roteiro)) if (v === '') delete roteiro[k]
  return roteiro
}

async function load(name, options) {
  const roteiro = await read(name)
  const video = await prepare(name, roteiro, options)
  await mkdir('public/videos', { recursive: true })
  await writeFile(`public/videos/${name}.json`, JSON.stringify(video))
  const song = await pickSong(name, roteiro.musica)
  await soundtrack(video, `public/${video.sound}`, { song, silent: roteiro.musica === 'nenhuma', start: roteiro.musica_inicio ?? null })
  return { roteiro, video, song }
}

if (command === 'novo') {
  const [format, name] = args
  if (!FORMATS.includes(format) || !name || !validName(name)) fail(`Use: npm run novo -- formato nome\nFormatos: ${FORMATS.join(', ')}. Nome: minúsculas, números e hífen.`)
  const body = { formato: format, ...TEMPLATES[format], titulo_youtube: '', legenda: '' }
  await writeFile(`roteiros/${name}.json`, JSON.stringify(body, null, 2) + '\n', { flag: 'wx' }).catch(() => fail(`roteiros/${name}.json já existe`))
  console.log(`Criado: roteiros/${name}.json`)
} else if (command === 'falas') {
  if (args.length !== 1) fail('Use: npm run falas -- nome')
  const texts = await read(args[0]).then((r) => prepare(args[0], r, { onlyText: true, check })).catch((e) => fail(`${args[0]}: ${e.message}`))
  console.log(`\n${texts.join('\n\n')}\n\nGrave tudo de uma vez, com uma pausa de 1 segundo entre os parágrafos, e salve em gravacoes/${args[0]}.m4a (ou .mp3, .wav).`)
} else if (command === 'ver') {
  if (args.length !== 1) fail('Use: npm run ver -- nome')
  await load(args[0]).catch((e) => fail(`${args[0]}: ${e.message}`))
  const props = `public/videos/${args[0]}.json`
  spawn(process.execPath, ['node_modules/@remotion/cli/remotion-cli.js', 'studio', `--props=${props}`], { stdio: 'inherit' })
} else if (command === 'agenda') {
  console.log(`\n${await agenda(args).catch((e) => fail(e.message))}\n`)
} else if (command === 'pastas') {
  for (const f of await readdir('roteiros')) {
    if (!f.endsWith('.json') || !(await readdir('out').catch(() => [])).includes(f.replace('.json', '.mp4'))) continue
    const { legenda } = await read(f.slice(0, -5)).catch((e) => fail(e.message))
    if (legenda) await writeFile(`out/${f.slice(0, -5)}.txt`, legenda + '\n')
  }
  console.log(`\n${await folders().catch((e) => fail(e.message))} pastas em postar/\n`)
} else if (command === 'postar') {
  const names = args.filter((a) => !a.startsWith('--'))
  const unknown = args.find((a) => a.startsWith('--') && !['--entrar', '--ver'].includes(a))
  if (unknown || names.some((n) => !validName(n))) fail('Use: npm run postar [-- nome ...] (--ver: só mostra; --entrar: autoriza a conta)')
  await finish(args.includes('--entrar') ? login() : post(names, { preview: args.includes('--ver') }))
} else if (command === 'comentar') {
  if (args.length > 1 || (args[0] && !['--agendar', '--registro'].includes(args[0]))) fail('Use: npm run comentar (--agendar: todo dia, sozinho)')
  await finish(args[0] === '--agendar' ? schedule() : args[0] ? commentLogged() : comment())
} else if (command === 'conferir') {
  if (args.length !== 1 || !validName(args[0])) fail('Use: npm run conferir -- nome')
  console.log(`\n${await review(args[0]).catch((e) => fail(e.message))}\n`)
} else if (command === 'video') {
  let names = args
  if (args.length === 1 && args[0] === 'todos') names = (await readdir('roteiros')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
  if (!names.length) fail('Use: npm run video -- nome   (ou: npm run video -- todos)')

  // Um roteiro com erro não impede os outros
  const ready = []
  let errors = 0
  for (const name of names) {
    try {
      ready.push({ name, ...(await load(name, { check })) })
      console.log(`${name}: pronto para gerar (${(ready.at(-1).video.total / 30).toFixed(1)} s, música: ${ready.at(-1).song?.split('/').pop() ?? roteiroSong(ready.at(-1).roteiro)})`)
    } catch (e) {
      errors++
      console.error(`${name}: ${e.message}`)
    }
  }
  if (ready.length) {
    const { bundle } = await import('@remotion/bundler')
    const { openBrowser, renderMedia, selectComposition } = await import('@remotion/renderer')
    await mkdir('out', { recursive: true })
    const serveUrl = await bundle({ entryPoint: 'src/index.tsx' })
    const browser = await openBrowser('chrome')
    for (const { name, roteiro, video } of ready) {
      try {
        const composition = await selectComposition({ serveUrl, id: 'Video', inputProps: video, puppeteerInstance: browser })
        await renderMedia({
          serveUrl, composition, inputProps: video, puppeteerInstance: browser, codec: 'h264', colorSpace: 'bt709', outputLocation: `out/${name}.mp4`,
        })
        if (roteiro.legenda) await writeFile(`out/${name}.txt`, roteiro.legenda + '\n')
        const date = check && video.post && (await record(video.post))
        console.log(`Gerado: out/${name}.mp4${date ? ` (${show(date)})` : ''}`)
      } catch (e) {
        errors++
        console.error(`${name}: ${e.message}`)
      }
    }
    await browser.close({ silent: true })
    await rm(serveUrl, { recursive: true, force: true }) // cópia de public/, passa de 1 GB
    if (check) await folders()
  }
  process.exit(errors ? 1 : 0)
} else fail('Comandos: npm run novo, npm run falas, npm run ver, npm run video, npm run conferir, npm run pastas, npm run agenda, npm run postar, npm run comentar')
