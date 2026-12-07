/*
 * Sons da abertura de boosters, sintetizados com Web Audio (sem arquivos para baixar).
 * Desligados por padrão; a escolha fica só no navegador.
 */
import { readJSON, writeJSON } from './storage'

const KEY = 'upkeeper:packs-sound'
let on = readJSON<boolean>(KEY, false)
let ctx: AudioContext | null = null

export const soundOn = () => on
export function setSoundOn(value: boolean) {
  on = value
  writeJSON(KEY, value)
}

function audio(): AudioContext | null {
  if (!on || typeof window === 'undefined' || !('AudioContext' in window)) return null
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(ac: AudioContext, freq: number, start: number, dur: number, gain = 0.15, type: OscillatorType = 'sine', slideTo?: number) {
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur)
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  osc.connect(g).connect(ac.destination)
  osc.start(start)
  osc.stop(start + dur + 0.03)
}

function noise(ac: AudioContext, start: number, dur: number, gain: number, from: number, to = from, q = 1) {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 0.6
  const src = ac.createBufferSource()
  src.buffer = buffer
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = q
  filter.frequency.setValueAtTime(from, start)
  filter.frequency.exponentialRampToValueAtTime(to, start + dur)
  const g = ac.createGain()
  g.gain.value = gain
  src.connect(filter).connect(g).connect(ac.destination)
  src.start(start)
}

export type PackSound = 'tear' | 'flip' | 'charge' | 'rare' | 'mythic' | 'foil' | 'special' | 'coin' | 'done'

export function playPack(name: PackSound, step = 0) {
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime + 0.01
  switch (name) {
    case 'tear':
      // Papel laminado rasgando: ruído que sobe, com estalos
      noise(ac, t, 0.42, 0.35, 900, 5200, 0.8)
      for (let i = 0; i < 6; i++) noise(ac, t + i * 0.06, 0.03, 0.25, 3000 + i * 400, 3000 + i * 400, 4)
      break
    case 'flip':
      // Carta virando: estalo curto, um pouco mais agudo a cada carta
      noise(ac, t, 0.07, 0.22, 2400 + step * 90, 1400, 2)
      tone(ac, 520 + step * 22, t, 0.06, 0.03, 'triangle')
      break
    case 'charge':
      // Expectativa antes da rara: um zumbido que sobe
      tone(ac, 180, t, 0.9, 0.06, 'sawtooth', 720)
      noise(ac, t, 0.9, 0.08, 400, 6000, 3)
      break
    case 'rare':
      ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ac, f, t + i * 0.07, 0.6, 0.12, 'triangle'))
      break
    case 'mythic':
      tone(ac, 65.4, t, 1.2, 0.25, 'sine') // impacto grave
      noise(ac, t, 0.5, 0.3, 200, 80, 0.7)
      ;[392, 523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) => tone(ac, f, t + 0.08 + i * 0.065, 0.9, 0.1, 'triangle'))
      for (let i = 0; i < 8; i++) tone(ac, 2000 + Math.random() * 2500, t + 0.5 + i * 0.05, 0.25, 0.04)
      break
    case 'foil':
      for (let i = 0; i < 7; i++) tone(ac, 1800 + i * 260, t + i * 0.035, 0.3, 0.045)
      break
    case 'special':
      ;[440, 554.37, 659.25, 880].forEach((f, i) => tone(ac, f, t + i * 0.05, 0.5, 0.08, 'sine'))
      break
    case 'coin':
      tone(ac, 1318.5, t, 0.08, 0.06, 'square')
      tone(ac, 1760, t + 0.07, 0.25, 0.06, 'square')
      break
    case 'done':
      ;[392, 493.88, 587.33].forEach((f, i) => tone(ac, f, t + i * 0.09, 0.35, 0.08, 'triangle'))
      break
  }
}
