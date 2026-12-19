/* Gravações de tela do formato "site": ficam em public/telas (mp4, webm ou mov). */
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const FOLDER = 'public/telas'

export async function screen(name, { inicio = 0, foco = null } = {}) {
  const files = (await readdir(FOLDER).catch(() => [])).filter((f) => /\.(mp4|webm|mov)$/i.test(f))
  const base = (f) => f.replace(/\.\w+$/, '')
  const file = files.find((f) => f === name || base(f) === name)
  if (!file) throw new Error(`Não achei a gravação "${name}" em ${FOLDER}${files.length ? ` (tem: ${files.map(base).join(', ')})` : ''}`)
  const { getVideoMetadata } = await import('@remotion/renderer')
  const { durationInSeconds, width, height } = await getVideoMetadata(resolve(FOLDER, file))
  if (!(inicio >= 0 && inicio < durationInSeconds)) throw new Error(`"inicio" precisa ser menor que a gravação "${name}" (${durationInSeconds.toFixed(1)} s)`)
  if (foco && ![foco.x, foco.y, foco.zoom].every(Number.isFinite)) throw new Error('"foco" precisa de x, y (de 0 a 1) e zoom (por exemplo 1.5)')
  return { video: `telas/${file}`, width, height, seconds: durationInSeconds, start: inicio, focus: foco && { x: foco.x, y: foco.y, zoom: foco.zoom } }
}
