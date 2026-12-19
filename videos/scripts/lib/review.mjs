/*
 * Conferência de um vídeo pronto: quadros de cada cena e o que a voz disse,
 * transcrito pelo Gemini ao lado do texto pedido. Sai em out/conferir/.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { promisify } from 'node:util'
import { readAudio } from './audio.mjs'

const run = promisify(execFile)
const ffmpeg = (...args) => run(process.execPath, ['node_modules/@remotion/cli/remotion-cli.js', 'ffmpeg', '-y', '-loglevel', 'error', ...args])
const MODEL = 'gemini-3.8-flash'
const SR = 44100

/** Um quadro por cena (dois nas longas), em out/conferir/<nome>/ */
async function frames(video, folder) {
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  const shots = video.scenes.flatMap((s, i) => (s.frames > 180 ? [0.4, 0.92] : [0.75]).map((k, j) => ({
    at: (s.from + s.frames * k) / 30, file: `${folder}/${String(i + 1).padStart(2, '0')}${'ab'[j]}-${s.type}.jpg`,
  })))
  const queue = [...shots]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next; (next = queue.shift()); ) await ffmpeg('-ss', next.at.toFixed(2), '-i', `out/${video.name}.mp4`, '-frames:v', '1', '-vf', 'scale=405:720', next.file)
  }))
  return shots.map((s) => s.file)
}

function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24)
  b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((x, i) => b.writeInt16LE(Math.max(-1, Math.min(1, x)) * 32767, 44 + i * 2))
  return b.toString('base64')
}

async function listen(scenes) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const { left } = await readAudio(scenes[0].voice.file)
  const parts = [{ text: `Transcreva os ${scenes.length} trechos em português exatamente como se ouve, um por linha, só "número: texto". Se um trecho começar ou terminar com palavra cortada, escreva [CORTADO]. Se algo soar errado ou estranho, anote entre colchetes.` }]
  scenes.forEach((s, i) => parts.push({ text: `Trecho ${i + 1}:` }, { inlineData: { mimeType: 'audio/wav', data: wav(left.subarray(Math.round(s.voice.start * SR), Math.round(s.voice.end * SR))) } }))
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }] }), signal: AbortSignal.timeout(120_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${res.status} ${data.error?.message ?? ''}`.trim())
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim() || 'sem resposta'
}

export async function review(name) {
  let video
  try {
    video = JSON.parse(await readFile(`public/videos/${name}.json`, 'utf8'))
  } catch {
    throw new Error(`Gere o vídeo antes: npm run video -- ${name}`)
  }
  if (!existsSync(`out/${name}.mp4`)) throw new Error(`Não achei out/${name}.mp4`)
  const talking = video.scenes.filter((s) => s.voice)
  // Uma gravação sua não sai do computador
  const own = talking[0]?.voice.file.startsWith('gravacoes/')
  const [files, heard] = await Promise.all([
    frames(video, `out/conferir/${name}`),
    !talking.length ? 'vídeo sem narração' : own ? 'narração gravada por você: escute antes de aprovar' : listen(talking).catch((e) => `não deu para transcrever (${e.message}): escute antes de aprovar`),
  ])
  return `${name}: ${(video.total / 30).toFixed(1)} s\nQuadros:\n${files.join('\n')}\n\nTexto pedido:\n${talking.map((s, i) => `${i + 1}: ${s.say}`).join('\n')}\n\nO que se ouve:\n${heard}`
}
