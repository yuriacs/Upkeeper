/* Lê qualquer áudio como 44,1 kHz estéreo e escolhe a música de cada vídeo. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)
const USED = 'musicas/uso.json'

export async function readAudio(file) {
  // A voz do Gemini já vem em WAV de 16 bits: música e gravação passam pelo ffmpeg
  let wav = file
  if (!file.startsWith('.cache/')) {
    await mkdir('.cache/wav', { recursive: true })
    wav = `.cache/wav/${createHash('sha1').update(file).digest('hex').slice(0, 16)}.wav`
    if (!existsSync(wav) || (await stat(wav)).mtimeMs < (await stat(file)).mtimeMs) {
      await run(process.execPath, ['node_modules/@remotion/cli/remotion-cli.js', 'ffmpeg', '-y', '-loglevel', 'error', '-i', file, '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', wav])
    }
  }
  const buf = await readFile(wav)
  const channels = buf.readUInt16LE(22)
  const ratio = buf.readUInt32LE(24) / 44100
  let at = 12
  while (buf.toString('latin1', at, at + 4) !== 'data') at += 8 + buf.readUInt32LE(at + 4)
  const size = Math.min(buf.readUInt32LE(at + 4), buf.length - at - 8)
  const count = Math.floor(size / 2 / channels)
  const n = Math.floor((count - 1) / ratio)
  const side = (c) => {
    const read = (i) => buf.readInt16LE(at + 8 + (i * channels + c) * 2) / 32768
    return Float32Array.from({ length: n }, (_, i) => {
      const k = Math.floor(i * ratio)
      const f = i * ratio - k
      return f ? read(k) * (1 - f) + read(k + 1) * f : read(k)
    })
  }
  const left = side(0)
  return { left, right: channels > 1 ? side(1) : left }
}

/**
 * Música do vídeo: a do roteiro, a que ele já usou (gerar de novo não troca) ou a que está há mais
 * tempo sem aparecer. Qualquer áudio posto em musicas/ entra no rodízio.
 */
export async function pickSong(video, wanted) {
  if (wanted === 'batida' || wanted === 'nenhuma') return null
  const files = existsSync('musicas') ? (await readdir('musicas')).filter((f) => /\.(mp3|ogg|wav|m4a|flac)$/i.test(f)).sort() : []
  const used = existsSync(USED) ? JSON.parse(await readFile(USED, 'utf8')) : []
  let song
  if (wanted) {
    song = files.find((f) => f === wanted || f.replace(/\.\w+$/, '') === wanted)
    if (!song) throw new Error(`Não achei a música "${wanted}" em musicas/ (tem: ${files.map((f) => f.replace(/\.\w+$/, '')).join(', ') || 'nenhuma, rode npm run instalar'})`)
  } else {
    if (!files.length) throw new Error('Faltam as músicas: rode npm run instalar (ou use "musica": "batida")')
    song = used.find((u) => u.video === video && files.includes(u.song))?.song
    song ??= files.map((f) => [f, used.findLastIndex((u) => u.song === f)]).sort((a, b) => a[1] - b[1])[0][0]
  }
  const next = [...used.filter((u) => u.video !== video), { video, song }]
  await mkdir('musicas', { recursive: true })
  await writeFile(USED, JSON.stringify(next, null, 1))
  return `musicas/${song}`
}
