/*
 * Áudio do soundboard no navegador (painel do admin): abre qualquer arquivo que o navegador saiba
 * tocar, áudio ou vídeo, desenha a onda, aplica volume e entrada/saída suaves e gera o arquivo do
 * trecho escolhido. Sai em M4A (AAC, pelo codificador do próprio navegador, WebCodecs) onde existe;
 * senão em WAV. Nada sai do navegador antes de o admin confirmar o envio.
 */

/** Taxa de amostragem do som gerado (a mesma da prévia) */
export const CLIP_RATE = 44100
/** Teto de um som já recortado; o mesmo de tables/sounds.py */
export const MAX_CLIP_BYTES = 8 * 1024 * 1024
/** Arquivos maiores que isso não abrem aqui: a onda inteira ficaria na memória do navegador */
export const MAX_SOURCE_SECONDS = 20 * 60
export const MAX_SOURCE_BYTES = 1024 * 1024 * 1024
/** O menor trecho que dá para escolher */
export const MIN_CLIP_SECONDS = 0.05
/** Volume máximo do controle (300%) */
export const MAX_GAIN = 3

/** Entrada e saída mínimas, mesmo sem suavizar: evitam o estalo do corte no meio da onda */
const EDGE_FADE = 0.005

export type ClipOptions = {
  start: number
  end: number
  /** 1 = volume original */
  gain: number
  fadeIn: boolean
  fadeOut: boolean
}

export type ClipFormat = 'm4a' | 'wav'

/** Duração pelo cabeçalho do arquivo (rápido); null se o navegador não souber ler */
export function mediaDuration(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const media = document.createElement('video') // também lê áudio, e vídeo é aceito
    let done = false
    const finish = (secs: number | null) => {
      if (done) return
      done = true
      media.removeAttribute('src')
      media.load()
      URL.revokeObjectURL(url)
      resolve(secs !== null && Number.isFinite(secs) && secs > 0 ? secs : null)
    }
    media.preload = 'metadata'
    media.muted = true
    media.onloadedmetadata = () => finish(media.duration)
    media.onerror = () => finish(null)
    setTimeout(() => finish(null), 5000)
    media.src = url
  })
}

/** Decodifica o arquivo inteiro (áudio ou a trilha de áudio de um vídeo) a 44,1 kHz */
export async function decodeFile(file: Blob): Promise<AudioBuffer> {
  const data = await file.arrayBuffer()
  const ctx = new OfflineAudioContext(1, 1, CLIP_RATE)
  return await ctx.decodeAudioData(data)
}

/* ---------- onda ---------- */

/** Mínimo e máximo de blocos de amostras (todos os canais juntos), para desenhar rápido */
export type Peaks = { block: number; min: Float32Array; max: Float32Array; peak: number }

const PEAK_BLOCK = 256

export function buildPeaks(buffer: AudioBuffer): Peaks {
  const blocks = Math.ceil(buffer.length / PEAK_BLOCK)
  const min = new Float32Array(blocks).fill(1)
  const max = new Float32Array(blocks).fill(-1)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    for (let b = 0; b < blocks; b++) {
      let lo = min[b]
      let hi = max[b]
      const end = Math.min(data.length, (b + 1) * PEAK_BLOCK)
      for (let i = b * PEAK_BLOCK; i < end; i++) {
        const v = data[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      min[b] = lo
      max[b] = hi
    }
  }
  let peak = 0
  for (let b = 0; b < blocks; b++) peak = Math.max(peak, -min[b], max[b])
  return { block: PEAK_BLOCK, min, max, peak }
}

/** Mínimo e máximo entre as amostras [s0, s1) */
export function rangePeak(buffer: AudioBuffer, peaks: Peaks, s0: number, s1: number): [number, number] {
  s0 = Math.max(0, Math.floor(s0))
  s1 = Math.min(buffer.length, Math.max(s0 + 1, Math.ceil(s1)))
  let lo = 1
  let hi = -1
  if (s1 - s0 >= peaks.block * 2) {
    // Blocos inteiros; as pontas ficam de fora ou sobram um pouco, o que no desenho não aparece
    const b0 = Math.floor(s0 / peaks.block)
    const b1 = Math.min(peaks.min.length, Math.ceil(s1 / peaks.block))
    for (let b = b0; b < b1; b++) {
      if (peaks.min[b] < lo) lo = peaks.min[b]
      if (peaks.max[b] > hi) hi = peaks.max[b]
    }
  } else {
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = buffer.getChannelData(c)
      for (let i = s0; i < s1; i++) {
        const v = data[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
  }
  return lo > hi ? [0, 0] : [lo, hi]
}

/** O pico (0 a 1) do trecho, para o volume automático e o aviso de distorção */
export function selectionPeak(buffer: AudioBuffer, peaks: Peaks, start: number, end: number): number {
  const [lo, hi] = rangePeak(buffer, peaks, start * buffer.sampleRate, end * buffer.sampleRate)
  return Math.max(-lo, hi)
}

/** Volume que deixa o pico do trecho logo abaixo do máximo, sem distorcer */
export function autoGain(peak: number): number {
  if (peak <= 0.0001) return 1
  return Math.min(MAX_GAIN, Math.round((0.95 / peak) * 100) / 100)
}

/** O trecho sem o silêncio das pontas (null se for tudo silêncio) */
export function trimSilence(buffer: AudioBuffer, start: number, end: number): { start: number; end: number } | null {
  const rate = buffer.sampleRate
  const s0 = Math.floor(start * rate)
  const s1 = Math.min(buffer.length, Math.ceil(end * rate))
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  let peak = 0
  for (const data of channels) for (let i = s0; i < s1; i++) peak = Math.max(peak, Math.abs(data[i]))
  // "Silêncio" é o que fica 34 dB abaixo do pico do trecho (ruído de fundo, chiado)
  const floor = Math.max(0.0005, peak * 0.02)
  const loud = (i: number) => channels.some((data) => Math.abs(data[i]) > floor)
  let a = s0
  while (a < s1 && !loud(a)) a++
  let b = s1 - 1
  while (b > a && !loud(b)) b--
  if (a >= b) return null
  // Uma folga curta antes do primeiro som e um pouco mais depois do último (o fim costuma ecoar)
  const newStart = Math.max(start, a / rate - 0.01)
  const newEnd = Math.min(end, (b + 1) / rate + 0.05)
  if (newEnd - newStart < MIN_CLIP_SECONDS) return null
  return { start: newStart, end: newEnd }
}

/* ---------- volume, entrada e saída ---------- */

export const fadeInSeconds = (o: ClipOptions) => (o.fadeIn ? Math.min(0.5, (o.end - o.start) * 0.2) : EDGE_FADE)
export const fadeOutSeconds = (o: ClipOptions) => (o.fadeOut ? Math.min(1.5, (o.end - o.start) * 0.3) : EDGE_FADE)

/** O volume num ponto do trecho (o mesmo que a prévia e o arquivo usam), sem o ganho */
export function envelopeAt(o: ClipOptions, t: number): number {
  const fi = fadeInSeconds(o)
  const fo = fadeOutSeconds(o)
  return Math.max(0, Math.min(1, (t - o.start) / fi, (o.end - t) / fo))
}

/**
 * Agenda o volume do trecho num AudioParam: `at` é o instante do contexto em que a posição `from`
 * do arquivo toca. As rampas são lineares, iguais na prévia e no arquivo final.
 */
export function scheduleEnvelope(param: AudioParam, at: number, from: number, o: ClipOptions) {
  const level = (t: number) => o.gain * envelopeAt(o, t)
  param.cancelScheduledValues(at)
  param.setValueAtTime(level(from), at)
  if (from >= o.end) return
  const inEnd = o.start + fadeInSeconds(o)
  if (inEnd > from) param.linearRampToValueAtTime(level(inEnd), at + (inEnd - from))
  const outStart = o.end - fadeOutSeconds(o)
  if (outStart > from && outStart > inEnd) param.setValueAtTime(level(outStart), at + (outStart - from))
  param.linearRampToValueAtTime(0, at + (o.end - from))
}

/* ---------- arquivo final ---------- */

/** Esquerda e direita são de fato diferentes? (Senão o som sai em mono, com metade do tamanho) */
export function isStereo(buffer: AudioBuffer, start = 0, end = buffer.duration): boolean {
  if (buffer.numberOfChannels < 2) return false
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const s1 = Math.min(buffer.length, Math.ceil(end * buffer.sampleRate))
  for (let i = Math.floor(start * buffer.sampleRate); i < s1; i += 7) {
    if (Math.abs(left[i] - right[i]) > 0.002) return true
  }
  return false
}

/** O trecho já com volume e suavização, em 1 ou 2 canais (vídeo 5.1 vira estéreo pelo próprio navegador) */
async function renderClip(buffer: AudioBuffer, o: ClipOptions, channels: number): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round((o.end - o.start) * buffer.sampleRate))
  const ctx = new OfflineAudioContext(channels, length, buffer.sampleRate)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const gain = ctx.createGain()
  scheduleEnvelope(gain.gain, 0, o.start, o)
  src.connect(gain).connect(ctx.destination)
  src.start(0, o.start, o.end - o.start)
  return await ctx.startRendering()
}

const AAC_CODEC = 'mp4a.40.2'
const aacBitrate = (channels: number) => (channels > 1 ? 128_000 : 96_000)

/** O navegador gera AAC? (Chrome e Edge no Windows e no Mac, Safari recente; o Firefox não) */
export async function canEncodeAac(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    const checks = await Promise.all(
      [1, 2].map((channels) =>
        AudioEncoder.isConfigSupported({ codec: AAC_CODEC, sampleRate: CLIP_RATE, numberOfChannels: channels, bitrate: aacBitrate(channels) }),
      ),
    )
    return checks.every((c) => c.supported === true)
  } catch {
    return false
  }
}

/** Tamanho aproximado do arquivo final, para avisar antes de gerar */
export function estimateBytes(seconds: number, channels: number, format: ClipFormat): number {
  if (format === 'wav') return 44 + Math.round(seconds * CLIP_RATE) * 2 // sempre mono
  return Math.round((seconds * aacBitrate(channels)) / 8) + 2048
}

/** Gera o arquivo do trecho: M4A se o navegador codifica AAC, senão WAV mono */
export async function makeClip(buffer: AudioBuffer, o: ClipOptions, name: string, format: ClipFormat): Promise<File> {
  const base = (name.trim() || 'sound').replace(/[^\p{L}\p{N} _-]+/gu, '').slice(0, 40) || 'sound'
  if (format === 'm4a') {
    try {
      const channels = isStereo(buffer, o.start, o.end) ? 2 : 1
      const audio = await renderClip(buffer, o, channels)
      const bytes = await encodeM4a(audio, aacBitrate(channels))
      return new File([bytes], `${base}.m4a`, { type: 'audio/mp4' })
    } catch {
      /* codificador indisponível ou falhou no meio: vai em WAV */
    }
  }
  const audio = await renderClip(buffer, o, 1)
  return new File([encodeWav(audio)], `${base}.wav`, { type: 'audio/wav' })
}

/** WAV PCM de 16 bits */
function encodeWav(audio: AudioBuffer): ArrayBuffer {
  const channels = audio.numberOfChannels
  const frames = audio.length
  const bytes = new ArrayBuffer(44 + frames * channels * 2)
  const view = new DataView(bytes)
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, channels, true)
  view.setUint32(24, audio.sampleRate, true)
  view.setUint32(28, audio.sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, frames * channels * 2, true)
  const data = Array.from({ length: channels }, (_, c) => audio.getChannelData(c))
  let at = 44
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]))
      view.setInt16(at, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      at += 2
    }
  }
  return bytes
}

/* ---------- M4A (AAC num MP4 só de áudio) ---------- */

/** Codifica em AAC com o WebCodecs e monta o M4A */
async function encodeM4a(audio: AudioBuffer, bitrate: number): Promise<Uint8Array<ArrayBuffer>> {
  const rate = audio.sampleRate
  const channels = audio.numberOfChannels
  const frames: Uint8Array<ArrayBuffer>[] = []
  let config: Uint8Array<ArrayBuffer> | null = null
  let failure: unknown = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const bytes = new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      frames.push(bytes)
      const description = meta?.decoderConfig?.description
      if (description && !config) {
        // Cópia: o navegador pode reaproveitar a memória de onde a configuração veio
        config = new Uint8Array(
          ArrayBuffer.isView(description)
            ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
            : new Uint8Array(description),
        )
      }
    },
    error: (err) => {
      failure = err
    },
  })
  encoder.configure({ codec: AAC_CODEC, sampleRate: rate, numberOfChannels: channels, bitrate })
  const step = rate // um segundo por vez
  for (let i = 0; i < audio.length && !failure; i += step) {
    const n = Math.min(step, audio.length - i)
    const planar = new Float32Array(n * channels)
    for (let c = 0; c < channels; c++) planar.set(audio.getChannelData(c).subarray(i, i + n), c * n)
    const data = new AudioData({
      format: 'f32-planar',
      sampleRate: rate,
      numberOfFrames: n,
      numberOfChannels: channels,
      timestamp: Math.round((i / rate) * 1e6),
      data: planar,
    })
    encoder.encode(data)
    data.close()
    // Deixa o codificador andar (e a página respirar) em sons longos
    if (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 0))
  }
  if (!failure) await encoder.flush()
  if (encoder.state !== 'closed') encoder.close()
  if (failure) throw failure
  if (!frames.length) throw new Error('aac_empty')
  return muxM4a(frames, config ?? audioSpecificConfig(rate, channels), rate, channels)
}

/** Configuração do AAC-LC (2 bytes), para o caso de o codificador não mandar a dele */
function audioSpecificConfig(rate: number, channels: number): Uint8Array<ArrayBuffer> {
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
  const index = Math.max(0, rates.indexOf(rate))
  return new Uint8Array([(2 << 3) | (index >> 1), ((index & 1) << 7) | (channels << 3)])
}

type Part = Uint8Array<ArrayBuffer> | number[]

function concat(parts: Part[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const u8 = (n: number) => [n & 0xff]
const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff]
const u24 = (n: number) => [(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const fourcc = (s: string) => [...s].map((c) => c.charCodeAt(0))

function box(type: string, ...parts: Part[]): Uint8Array<ArrayBuffer> {
  const body = concat(parts)
  return concat([u32(body.length + 8), fourcc(type), body])
}

const fullBox = (type: string, version: number, flags: number, ...parts: Part[]) => box(type, [version, ...u24(flags)], ...parts)

/** Descritor do MPEG-4 (dentro do esds), com o tamanho em 4 bytes como o ffmpeg grava */
function descriptor(tag: number, ...parts: Part[]): number[] {
  const body = concat(parts)
  const n = body.length
  return [tag, 0x80 | ((n >>> 21) & 0x7f), 0x80 | ((n >>> 14) & 0x7f), 0x80 | ((n >>> 7) & 0x7f), n & 0x7f, ...body]
}

const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32)

/** Um M4A simples: ftyp, moov (antes dos dados, para tocar enquanto baixa) e mdat com os quadros AAC */
function muxM4a(frames: Uint8Array<ArrayBuffer>[], config: Uint8Array<ArrayBuffer>, rate: number, channels: number): Uint8Array<ArrayBuffer> {
  const samples = frames.length * 1024
  const dataBytes = frames.reduce((n, f) => n + f.length, 0)
  const seconds = samples / rate
  const avgBitrate = Math.round((dataBytes * 8) / Math.max(seconds, 0.001))
  const largest = frames.reduce((n, f) => Math.max(n, f.length), 0)
  // Pedaços de ~1 s (43 quadros), como o ffmpeg faz
  const perChunk = Math.max(1, Math.round(rate / 1024))
  const chunks = Math.ceil(frames.length / perChunk)
  const lastChunk = frames.length - (chunks - 1) * perChunk

  const ftyp = box('ftyp', fourcc('M4A '), u32(0x200), fourcc('M4A '), fourcc('isom'), fourcc('iso2'), fourcc('mp41'))

  const moov = (dataStart: number) => {
    const offsets: number[] = []
    for (let c = 0, at = dataStart; c < chunks; c++) {
      offsets.push(...u32(at))
      for (let f = c * perChunk; f < Math.min(frames.length, (c + 1) * perChunk); f++) at += frames[f].length
    }
    const esds = fullBox(
      'esds',
      0,
      0,
      descriptor(
        0x03,
        u16(1), // ES_ID
        u8(0),
        descriptor(0x04, u8(0x40), u8(0x15), u24(largest), u32(avgBitrate), u32(avgBitrate), descriptor(0x05, config)),
        descriptor(0x06, [0x02]),
      ),
    )
    const mp4a = box(
      'mp4a',
      [0, 0, 0, 0, 0, 0],
      u16(1), // data_reference_index
      u32(0),
      u32(0),
      u16(channels),
      u16(16),
      u16(0),
      u16(0),
      u32(rate * 65536),
      esds,
    )
    const stsc =
      lastChunk === perChunk || chunks === 1
        ? fullBox('stsc', 0, 0, u32(1), u32(1), u32(chunks === 1 ? frames.length : perChunk), u32(1))
        : fullBox('stsc', 0, 0, u32(2), u32(1), u32(perChunk), u32(1), u32(chunks), u32(lastChunk), u32(1))
    const stbl = box(
      'stbl',
      fullBox('stsd', 0, 0, u32(1), mp4a),
      fullBox('stts', 0, 0, u32(1), u32(frames.length), u32(1024)),
      stsc,
      fullBox('stsz', 0, 0, u32(0), u32(frames.length), frames.flatMap((f) => u32(f.length))),
      fullBox('stco', 0, 0, u32(chunks), offsets),
    )
    const minf = box('minf', fullBox('smhd', 0, 0, u16(0), u16(0)), box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))), stbl)
    const mdia = box(
      'mdia',
      fullBox('mdhd', 0, 0, u32(0), u32(0), u32(rate), u32(samples), u16(0x55c4), u16(0)), // idioma "und"
      fullBox('hdlr', 0, 0, u32(0), fourcc('soun'), u32(0), u32(0), u32(0), fourcc('SoundHandler'), u8(0)),
      minf,
    )
    const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(samples), u32(0), u32(0), u16(0), u16(0), u16(0x0100), u16(0), MATRIX, u32(0), u32(0))
    const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(rate), u32(samples), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(2))
    return box('moov', mvhd, box('trak', tkhd, mdia))
  }

  // O tamanho do moov não depende dos endereços: monta uma vez para medir e outra com os certos
  const dataStart = ftyp.length + moov(0).length + 8
  const mdatHeader = concat([u32(dataBytes + 8), fourcc('mdat')])
  return concat([ftyp, moov(dataStart), mdatHeader, ...frames])
}

/* ---------- tempo ---------- */

/** 75.5 → "1:15.50" */
export function formatTime(secs: number, digits = 2): string {
  const total = Math.max(0, secs)
  const m = Math.floor(total / 60)
  let s = (total - m * 60).toFixed(digits)
  // 59.999 arredonda para "60.00": vira o minuto seguinte
  if (Number(s) >= 60) return formatTime((m + 1) * 60, digits)
  s = s.padStart(digits ? digits + 3 : 2, '0')
  return `${m}:${s}`
}

/** "1:15,5", "75.5" ou "1:02:03" → segundos (null se não der para ler) */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':')
  if (!parts.length || parts.length > 3) return null
  let total = 0
  for (const p of parts) {
    if (!/^\d+(\.\d*)?$|^\.\d+$/.test(p)) return null
    total = total * 60 + Number(p)
  }
  return Number.isFinite(total) ? total : null
}

/** 1536 → "1,5 KB" (no idioma do site) */
export function formatBytes(bytes: number, lang: string): string {
  const fmt = (n: number, d: number) => n.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: d })
  if (bytes < 1024 * 1024) return `${fmt(bytes ? Math.max(1, bytes / 1024) : 0, 0)} KB`
  return `${fmt(bytes / 1024 / 1024, 1)} MB`
}
