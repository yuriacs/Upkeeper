/*
 * OCR no próprio celular (tesseract.js, WebAssembly): nenhuma imagem sai do aparelho. Os arquivos
 * (worker, núcleo e o modelo do inglês, ~4 MB na 1ª vez) vêm do próprio site, em VITE_OCR_PATH
 * (vite.config.ts); o modelo fica guardado no navegador depois do 1º uso.
 */
import type Tesseract from 'tesseract.js'

type Worker = Tesseract.Worker

const BASE = import.meta.env.VITE_OCR_PATH as string

/** Modos de leitura do tesseract: um bloco de texto (6) ou texto esparso em qualquer lugar (11) */
export const BLOCK = '6' as Tesseract.PSM
export const SPARSE = '11' as Tesseract.PSM

let ready: Promise<Worker> | null = null
const listeners = new Set<(progress: number) => void>()

/** Liga o leitor (uma vez); `onProgress` recebe de 0 a 1 enquanto baixa e prepara */
export function loadOcr(onProgress?: (progress: number) => void): Promise<Worker> {
  if (onProgress) listeners.add(onProgress)
  if (!ready) {
    ready = (async () => {
      // A versão ESM já pronta para o navegador (a de src/ é CommonJS e importa coisas do Node)
      const T = (await import('tesseract.js/dist/tesseract.esm.min.js')).default
      // Etapas do carregamento e o peso de cada uma na barra
      const steps: Record<string, [number, number]> = {
        'loading tesseract core': [0, 0.45],
        'initializing tesseract': [0.45, 0.05],
        'loading language traineddata': [0.5, 0.45],
        'initializing api': [0.95, 0.05],
      }
      try {
        const worker = await T.createWorker('eng', T.OEM.LSTM_ONLY, {
          workerPath: `${BASE}/worker.min.js`,
          corePath: `${BASE}/core`,
          langPath: `${BASE}/lang`,
          // Worker pelo endereço do próprio site (sem blob:), que a política de segurança permite
          workerBlobURL: false,
          logger: (m) => {
            const step = steps[m.status]
            if (step) listeners.forEach((fn) => fn(step[0] + step[1] * (m.progress || 0)))
          },
        })
        listeners.forEach((fn) => fn(1))
        return worker
      } finally {
        listeners.clear()
      }
    })()
    ready.catch(() => (ready = null))
  }
  return ready
}

let queue: Promise<unknown> = Promise.resolve()

/** Texto de uma imagem (um pedido por vez: o modo de leitura vale para o worker inteiro) */
export function readText(image: HTMLCanvasElement, mode: Tesseract.PSM = BLOCK): Promise<string> {
  const run = async () => {
    const worker = await loadOcr()
    await worker.setParameters({ tessedit_pageseg_mode: mode })
    const { data } = await worker.recognize(image)
    return data.text ?? ''
  }
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p
}
