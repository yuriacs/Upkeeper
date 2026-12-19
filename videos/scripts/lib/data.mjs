/* Dados e imagens dos vídeos: catálogo do Upkeeper, Scryfall e EDHREC. */
import { createHash } from 'node:crypto'
import { access, mkdir, writeFile } from 'node:fs/promises'

export const API = 'https://choose-at-random.onrender.com/api'
const HEADERS = { 'User-Agent': 'UpkeeperVideos/1.0', Accept: '*/*' }

async function request(url, options = {}) {
  let last
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { ...options, headers: { ...HEADERS, ...options.headers }, signal: AbortSignal.timeout(40_000) })
      if (res.ok) return res
      last = new Error(`${res.status} em ${url}`)
      if (res.status < 500 && res.status !== 429) break
    } catch (e) {
      last = new Error(`Sem resposta de ${url} (${e.message})`)
    }
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
  }
  throw last
}
export const getJson = async (url, options) => (await request(url, options)).json()

/** Precon do catálogo, pelo slug (o fim do endereço /deck/...) */
export async function precon(slug) {
  const clean = String(slug).replace(/\/+$/, '').split('/').pop()
  try {
    return await getJson(`${API}/decks/${encodeURIComponent(clean)}/`)
  } catch (e) {
    throw e.message.startsWith('404') ? new Error(`Precon não encontrado: "${clean}"`) : e
  }
}

/** Todos os precons do catálogo (sem as edições de colecionador, que repetem o deck) */
export async function allPrecons() {
  const first = await getJson(`${API}/decks/`)
  const pages = Math.ceil(first.count / first.results.length)
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(`${API}/decks/?page=${i + 2}`)))
  return [first, ...rest].flatMap((p) => p.results).filter((d) => !d.slug.includes('collectors-edition'))
}

/** Cartas pelo nome em inglês, na mesma ordem */
export async function cardsByName(names) {
  if (!names.length) return []
  const body = JSON.stringify({ identifiers: names.map((name) => ({ name })) })
  const { data, not_found } = await getJson('https://api.scryfall.com/cards/collection', {
    method: 'POST', body, headers: { 'Content-Type': 'application/json' },
  })
  if (not_found.length) throw new Error(`Carta não encontrada no Scryfall: ${not_found.map((n) => n.name).join(', ')}`)
  return names.map((name) => {
    // O Scryfall aceita o nome sem apóstrofo ou acento: compara só as letras
    const letters = (n) => n.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')
    const same = (n) => letters(n) === letters(name)
    const c = data.find((x) => same(x.name) || x.name.split(' // ').some(same))
    if (!c) throw new Error(`Não achei a carta "${name}": confira o nome em inglês`)
    const images = c.image_uris ?? c.card_faces[0].image_uris
    return { name: c.name.split(' // ')[0], colors: c.color_identity.join('') || 'C', image: images.png, art: images.art_crop }
  })
}

/** Página do comandante no EDHREC */
export async function edhrec(name) {
  const slug = name.split(' // ')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-')
  const page = await getJson(`https://json.edhrec.com/pages/commanders/${slug}.json`)
  const { card, cardlists } = page.container.json_dict
  return { decks: card.num_decks, rank: card.rank, theme: page.panels.taglinks?.[0]?.value ?? null, lists: cardlists }
}

/** Imagem grande (PNG) a partir de qualquer tamanho do Scryfall */
export const large = (url) =>
  url.includes('cards.scryfall.io') ? url.replace(/\/(small|normal|large)\//, '/png/').replace('.jpg', '.png') : url

/** Guarda as imagens em public/cache (uma vez só); `add` devolve o caminho que a cena usa */
export function assets() {
  const wanted = new Map()
  return {
    add(url) {
      if (!url) return ''
      if (url.startsWith('/')) url = new URL(url, API).href
      const ext = new URL(url).pathname.match(/\.(png|jpe?g|webp|svg|gif)$/i)?.[0] ?? '.png'
      const file = `cache/${createHash('sha1').update(url).digest('hex').slice(0, 16)}${ext}`
      wanted.set(file, url)
      return file
    },
    async download() {
      await mkdir('public/cache', { recursive: true })
      const queue = [...wanted]
      const worker = async () => {
        for (let next; (next = queue.pop()); ) {
          const [file, url] = next
          if (await access(`public/${file}`).then(() => true, () => false)) continue
          await writeFile(`public/${file}`, Buffer.from(await (await request(url)).arrayBuffer()))
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
    },
  }
}
