/*
 * Som dos vídeos: a música (uma faixa de musicas/ ou a batida sintetizada aqui), os efeitos dos
 * cortes e a narração. A música abaixa enquanto a voz fala.
 */
import { writeFile } from 'node:fs/promises'
import { readAudio } from './audio.mjs'
import { LEAD } from './voice.mjs'

const SR = 44100

export async function soundtrack({ bar, total, scenes }, file, { song = null, silent = false, start = null } = {}, fps = 30) {
  const beat = !song && !silent
  const N = Math.ceil((total / fps) * SR)
  const BAR = bar / fps
  const BEAT = BAR / 4
  const track = () => ({ L: new Float64Array(N), R: new Float64Array(N) })
  const music = track()
  const effects = track()
  let bus = music

  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12)

  /** Soma um som de `dur` segundos a partir de `at`; `fn(t)` devolve a amostra */
  function add(at, dur, gain, fn, pan = 0) {
    const start = Math.round(at * SR)
    const n = Math.round(dur * SR)
    for (let i = 0; i < n; i++) {
      const k = start + i
      if (k < 0 || k >= N) continue
      const s = fn(i / SR) * gain
      bus.L[k] += s * (1 - Math.max(0, pan))
      bus.R[k] += s * (1 + Math.min(0, pan))
    }
  }

  const kick = (at, g = 0.5) => add(at, 0.35, g, (t) => Math.sin(2 * Math.PI * (48 * t + 9 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11))
  const hat = (at, g = 0.05) => {
    let last = 0
    add(at, 0.05, g, (t) => { const x = noise(); const y = x - last; last = x; return y * Math.exp(-t * 90) }, 0.3)
  }
  const tick = (at, g = 0.16) => add(at, 0.05, g, (t) => Math.sin(2 * Math.PI * 1500 * t) * Math.exp(-t * 110))
  const pluck = (at, midi, g = 0.1, pan = 0) =>
    add(at, 0.7, g, (t) => (Math.sin(2 * Math.PI * hz(midi) * t) + 0.35 * Math.sin(4 * Math.PI * hz(midi) * t)) * Math.exp(-t * 6) * Math.min(1, t * 300), pan)
  const pad = (at, dur, notes, g = 0.045) =>
    notes.forEach((m, j) =>
      [-0.05, 0.05].forEach((det, d) =>
        add(at, dur, g, (t) => {
          const p = hz(m + det) * t
          const env = Math.min(1, t * 6, (dur - t) * 6)
          return (Math.sin(2 * Math.PI * p) + 0.4 * Math.sin(4 * Math.PI * p) + 0.18 * Math.sin(6 * Math.PI * p)) * env
        }, (d ? 0.5 : -0.5) * (j % 2 ? 1 : -1))))
  function whoosh(end, dur = 0.4, g = 0.3) {
    let low = 0
    add(end - dur, dur + 0.08, g, (t) => {
      const x = Math.min(1, t / dur)
      low += (0.02 + 0.25 * x * x) * (noise() - low)
      return low * x * x * (t > dur ? 1 - (t - dur) / 0.08 : 1)
    })
  }
  function hit(at, g = 0.5) {
    let low = 0
    add(at, 0.5, g, (t) => { low += 0.12 * (noise() - low); return (low * 1.6 * Math.exp(-t * 14)) + Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t * 8) })
  }

  const last = scenes.at(-1).from
  const bars = Math.round(last / bar)

  // Ré menor: Dm na abertura, depois Dm, Bb, F, C | Gm, A em roda | ré maior no final
  const INTRO = [50, 57, 62, 65]
  const LOOP = [INTRO, [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]]
  const TURN = [[43, 50, 58, 62], [45, 52, 57, 61]]
  for (let b = 0; beat && b < bars; b++) {
    const c = b === 0 ? INTRO : bars - b <= 2 ? TURN[2 - (bars - b)] : LOOP[(b - 1) % 4]
    const at = b * BAR
    pad(at, BAR + 0.1, c)
    add(at, BAR, 0.13, (t) => Math.sin(2 * Math.PI * hz(c[0] - 12) * t) * Math.min(1, t * 40, (BAR - t) * 20))
    if (b > 0) {
      for (let i = 0; i < 4; i++) kick(at + i * BEAT, bars - b <= 2 && i % 2 ? 0.3 : 0.45)
      for (let i = 0; i < 8; i++) hat(at + (i + 0.5) * (BEAT / 2))
      for (let i = 0; i < 8; i++) pluck(at + i * (BEAT / 2), c[[1, 2, 3, 2][i % 4]] + 12, 0.085, i % 2 ? 0.4 : -0.4)
    }
  }
  bus = effects
  // Abertura: roleta (as cartas trocam a cada 4 quadros, como na tela)
  for (let f = 0; scenes[0].cards.length && f < Math.min(scenes[0].frames, bar); f += 4) tick(f / fps, 0.1 + 0.08 * (f / scenes[0].frames))
  hit(0, 0.4)
  for (const s of scenes.slice(1, -1)) {
    whoosh(s.from / fps)
    hit(s.from / fps, 0.55)
    // Cartas em sequência e cada ação da jogada também batem
    if (s.type === 'vote' || s.type === 'grid') for (let i = 1; i < 4; i++) hit((s.from + i * 5) / fps, 0.25)
    if (s.type === 'versus') for (let i = 0; i < s.rows.length; i++) hit((s.from + ((i + 0.5) * s.frames) / (s.rows.length + 1)) / fps, 0.3)
    if (s.type === 'countdown') for (let i = 0; i < 3; i++) { tick((s.from + (i * s.frames) / 3) / fps, 0.9); hit((s.from + (i * s.frames) / 3) / fps, 0.5) }
    if (s.type === 'play') for (let i = 1; i < s.steps.length; i++) hit((s.from + (i * s.frames) / s.steps.length) / fps, 0.35)
  }
  // Final
  const end = last / fps
  const tail = total / fps - end
  whoosh(end, 0.5)
  hit(end, 0.6)
  if (beat) {
    bus = music
    pad(end, tail, [50, 57, 62, 66, 69], 0.06)
    add(end, tail, 0.16, (t) => Math.sin(2 * Math.PI * hz(38) * t) * Math.min(1, t * 40) * Math.exp(-t * 0.9))
    ;[62, 66, 69, 74, 78, 81].forEach((m, i) => pluck(end + i * 0.09, m + 12, 0.11, i % 2 ? 0.4 : -0.4))
  }

  if (song) {
    const { left, right } = await readAudio(song)
    const from = start == null ? firstLoud(left) : Math.round(start * SR) % left.length
    for (let i = 0; i < N; i++) {
      const k = (from + i) % left.length
      music.L[i] = left[k]
      music.R[i] = right[k]
    }
  }

  // Narração: cada cena toca a sua parte da gravação
  const voice = new Float64Array(N)
  const speaking = new Float64Array(N)
  for (const s of scenes) {
    if (!s.voice) continue
    const { left } = await readAudio(s.voice.file)
    const g = db(-17) / rms(left, 0.02)
    const at = Math.round(((s.from + LEAD) / fps) * SR)
    const part = left.subarray(Math.round(s.voice.start * SR), Math.round(s.voice.end * SR))
    const edge = SR * 0.01 // entrada e saída suaves, para o corte não estalar
    for (let i = 0; i < part.length && at + i < N; i++) voice[at + i] += part[i] * g * Math.min(1, i / edge, (part.length - i) / edge)
    speaking.fill(1, Math.max(0, at - SR * 0.12), Math.min(N, at + part.length))
  }
  const narrated = scenes.some((s) => s.voice)

  const gain = db(narrated ? -19 : -16) / Math.max(1e-6, rms(music.L, 0.005))
  const buf = Buffer.alloc(44 + N * 4)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24)
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40)
  const speed = 1 / (SR * 0.12)
  let duck = 0
  for (let i = 0; i < N; i++) {
    duck += (speaking[i] - duck) * speed
    const m = gain * (1 - 0.66 * duck) * Math.min(1, i / (SR * 0.15))
    const fx = (narrated ? 0.3 : 0.45) * (1 - 0.4 * duck)
    const out = Math.min(1, (N - i) / (SR * 0.7))
    buf.writeInt16LE(Math.round(limit(music.L[i] * m + effects.L[i] * fx + voice[i]) * out * 32767), 44 + i * 4)
    buf.writeInt16LE(Math.round(limit(music.R[i] * m + effects.R[i] * fx + voice[i]) * out * 32767), 46 + i * 4)
  }
  await writeFile(file, buf)
}

const db = (x) => 10 ** (x / 20)
/** Volume médio, sem contar o silêncio */
function rms(a, floor) {
  let sum = 0
  let n = 0
  for (const x of a) if (Math.abs(x) > floor) { sum += x * x; n++ }
  return n ? Math.sqrt(sum / n) : 1
}
/** Acima de 0,7 comprime em vez de estourar (nunca passa de 0,9) */
const limit = (x) => {
  const a = Math.abs(x)
  return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.2 * Math.tanh((a - 0.7) / 0.2))
}
/** Onde a música engata: pula o silêncio e a introdução baixa (até um terço da faixa) */
function firstLoud(a) {
  const level = rms(a, 0.005)
  const step = SR / 2
  for (let i = 0; i + step < a.length / 3; i += step) {
    let sum = 0
    for (let j = i; j < i + step; j++) sum += a[j] * a[j]
    if (Math.sqrt(sum / step) > level * 0.7) return i
  }
  return 0
}
