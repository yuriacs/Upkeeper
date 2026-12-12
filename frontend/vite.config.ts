import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import { CHANGELOG } from './src/lib/changelog.ts'

const require = createRequire(import.meta.url)

/**
 * WhatsApp, Discord etc. só mostram a imagem de prévia com URL absoluta.
 * Ordem: VITE_SITE_URL (se você definir) → domínio de produção que a Vercel informa no build → relativo.
 */
function siteUrl(mode: string): string {
  const env = loadEnv(mode, process.cwd(), '')
  const explicit = env.VITE_SITE_URL
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL
  const url = explicit || (vercel ? `https://${vercel}` : '')
  return url.replace(/\/+$/, '')
}

function absoluteMetaUrls(mode: string): Plugin {
  const url = siteUrl(mode)
  // Abre a conexão com a API (DNS + TLS) enquanto o JavaScript ainda baixa
  const api = loadEnv(mode, process.cwd(), '').VITE_API_URL?.replace(/\/+$/, '')
  const preconnect = api ? `<link rel="preconnect" href="${api}" crossorigin />` : ''
  return {
    name: 'absolute-meta-urls',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', url).replace('<!--api-preconnect-->', preconnect),
  }
}

/**
 * App do celular (scanner de cartas, coleção e decks): outra página HTML (app.html) com o próprio
 * manifesto de app instalável. Em /app e /app/... o servidor entrega app.html (na Vercel, pelo
 * vercel.json; aqui, em dev e no preview, por este desvio).
 */
function appEntry(): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    if (req.url && /^\/app(?:[/?#]|$)/.test(req.url)) req.url = '/app.html'
    next()
  }
  return {
    name: 'app-entry',
    configureServer: (server) => void server.middlewares.use(rewrite),
    configurePreviewServer: (server) => void server.middlewares.use(rewrite),
  }
}

/**
 * Leitor de cartas do app (OCR do tesseract.js): o worker, o núcleo em WebAssembly e o modelo do
 * inglês saem do node_modules e são servidos pelo próprio site, numa pasta com a versão (cache
 * longo, sem CDN de terceiros). O app lê o endereço em import.meta.env.VITE_OCR_PATH.
 */
const OCR_VERSION = (require('tesseract.js/package.json') as { version: string }).version
const OCR_PATH = `/ocr/${OCR_VERSION}`
function ocrAssets(): Plugin {
  const core = ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']
  const files: Record<string, string> = {
    [`${OCR_PATH}/worker.min.js`]: require.resolve('tesseract.js/dist/worker.min.js'),
    [`${OCR_PATH}/lang/eng.traineddata.gz`]: path.join(
      path.dirname(require.resolve('@tesseract.js-data/eng/package.json')),
      '4.0.0_best_int/eng.traineddata.gz',
    ),
    ...Object.fromEntries(core.map((f) => [`${OCR_PATH}/core/${f}`, require.resolve(`tesseract.js-core/${f}`)])),
  }
  return {
    name: 'ocr-assets',
    configureServer: (server) =>
      void server.middlewares.use((req, res, next) => {
        const file = files[(req.url ?? '').split('?')[0]]
        if (!file) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/gzip')
        fs.createReadStream(file).pipe(res)
      }),
    generateBundle() {
      for (const [url, file] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName: url.slice(1), source: fs.readFileSync(file) })
    },
  }
}

/**
 * Novidades em JSON (/changelog.json): o backend lê de hora em hora e posta os itens novos no
 * #novidades do servidor do Discord (backend/accounts/discord_posts.py).
 */
function changelogJson(): Plugin {
  return {
    name: 'changelog-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'changelog.json', source: JSON.stringify(CHANGELOG) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), absoluteMetaUrls(mode), appEntry(), ocrAssets(), changelogJson()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  define: { 'import.meta.env.VITE_OCR_PATH': JSON.stringify(OCR_PATH) },
  build: {
    rolldownOptions: {
      input: { main: path.resolve(import.meta.dirname, 'index.html'), app: path.resolve(import.meta.dirname, 'app.html') },
    },
  },
  server: {
    port: 5173,
    // Em dev, /api é repassado ao Django — sem dor de cabeça com CORS
    proxy: {
      '/api': 'http://localhost:8000',
      // Mesa virtual: rode o backend com uvicorn (WebSocket), não com runserver
      '/ws': { target: 'ws://localhost:8000', ws: true },
    },
  },
}))
