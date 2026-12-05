/*
 * Dados das cartas para o scanner, direto do Scryfall (pelo navegador, como o deckbuilder): as
 * edições de um nome, a carta pela edição e número, as edições existentes e os nomes impressos em
 * outro idioma (cartas em português). Pedidos espaçados (o Scryfall pede ~10 por segundo no máximo)
 * e guardados na memória enquanto o app está aberto.
 */
import { fromScryfall, type BuilderCard } from '../deckbuilder'

const API = 'https://api.scryfall.com'

type ScryFace = {
  name?: string
  printed_name?: string
  image_uris?: { normal: string; small: string }
  oracle_text?: string
  mana_cost?: string
  type_line?: string
  oracle_id?: string
}
export type ScryCard = ScryFace & {
  id: string
  oracle_id?: string
  name: string
  lang: string
  set: string
  set_name?: string
  collector_number: string
  rarity?: string
  released_at?: string
  promo?: boolean
  variation?: boolean
  finishes?: string[]
  cmc?: number
  color_identity?: string[]
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null }
  legalities?: { commander?: string }
  card_faces?: ScryFace[]
  game_changer?: boolean
}

/** Uma edição exata (no idioma impresso), pronta para a lista do scanner e para o deckbuilder */
export type ScanCard = BuilderCard & {
  lang: string
  /** Nome impresso, quando a carta não é em inglês ("Raio") */
  printedName?: string
  rarity: string
  released: string
  /** nonfoil, foil, etched */
  finishes: string[]
  priceFoil: number | null
  promo: boolean
}

export function toScanCard(c: ScryCard): ScanCard {
  const base = fromScryfall(c)
  const foil = c.prices?.usd_foil ?? c.prices?.usd_etched
  const printed = c.printed_name ?? c.card_faces?.[0]?.printed_name
  return {
    ...base,
    // fromScryfall usa o preço foil quando não há o normal: aqui cada um fica no seu campo
    priceUsd: c.prices?.usd ? Number(c.prices.usd) : null,
    priceFoil: foil ? Number(foil) : null,
    lang: c.lang ?? 'en',
    ...(printed && c.lang !== 'en' ? { printedName: printed } : {}),
    rarity: c.rarity ?? '',
    released: c.released_at ?? '',
    finishes: c.finishes ?? ['nonfoil'],
    promo: !!(c.promo || c.variation),
  }
}

/** Preço da cópia: foil usa o preço foil (sem ele, o normal); a normal, o normal (sem ele, o foil) */
export const copyPrice = (c: ScanCard, foil: boolean) => (foil ? (c.priceFoil ?? c.priceUsd) : (c.priceUsd ?? c.priceFoil))

// ---- pedidos ------------------------------------------------------------------------------------

let last = 0
let chain: Promise<unknown> = Promise.resolve()

/** GET no Scryfall com ~120 ms entre pedidos; 404 vira null */
function get<T>(path: string): Promise<T | null> {
  const run = async () => {
    const wait = last + 120 - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    last = Date.now()
    const r = await fetch(path.startsWith('http') ? path : `${API}${path}`, { headers: { Accept: 'application/json' } })
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`Scryfall ${r.status}`)
    return (await r.json()) as T
  }
  const p = chain.then(run, run)
  chain = p.catch(() => undefined)
  return p
}

const memo = new Map<string, Promise<unknown>>()
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined
  if (!p) {
    p = load()
    memo.set(key, p)
    p.catch(() => memo.delete(key))
  }
  return p
}

type SearchResult = { data?: ScryCard[]; has_more?: boolean; next_page?: string }

async function search(q: string, order = 'released', pages = 1): Promise<ScanCard[]> {
  const out: ScanCard[] = []
  let url: string | null = `/cards/search?q=${encodeURIComponent(q)}&unique=prints&order=${order}&dir=desc`
  for (let n = 0; url && n < pages; n++) {
    const page: SearchResult | null = await get<SearchResult>(url)
    if (!page) break
    out.push(...(page.data ?? []).map(toScanCard).filter((c) => c.image))
    url = page.has_more ? (page.next_page ?? null) : null
  }
  return out
}

const quoted = (name: string) => `!"${name.replace(/"/g, '')}"`

/**
 * Edições de papel de uma carta, da mais nova para a mais antiga: em inglês e, se pedido, num outro
 * idioma. `set` limita a uma coleção (edição lida na carta ou travada pela pessoa).
 */
export function printsOf(name: string, opts: { set?: string; lang?: string } = {}): Promise<ScanCard[]> {
  const langs = opts.lang && opts.lang !== 'en' ? `(lang:en or lang:${opts.lang})` : 'lang:en'
  const q = `${quoted(name)} game:paper ${langs}${opts.set ? ` set:${opts.set}` : ''}`
  return cached(`prints:${q}`, () => search(q, 'released', opts.set ? 1 : 2))
}

/** Todas as edições, em todos os idiomas (para a escolha manual da edição) */
export function allPrintsOf(name: string): Promise<ScanCard[]> {
  const q = `${quoted(name)} game:paper lang:any`
  return cached(`all:${q}`, () => search(q, 'released', 3))
}

/** A carta pela edição e número (no idioma pedido, se existir) */
export function bySetNumber(set: string, number: string, lang?: string): Promise<ScanCard | null> {
  const path = `/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(number)}${lang && lang !== 'en' ? `/${lang}` : ''}`
  return cached(`card:${path}`, async () => {
    const c = await get<ScryCard>(path)
    return c ? toScanCard(c) : null
  })
}

/** A carta pelo id do Scryfall */
export function byId(id: string): Promise<ScanCard | null> {
  return cached(`id:${id}`, async () => {
    const c = await get<ScryCard>(`/cards/${encodeURIComponent(id)}`)
    return c ? toScanCard(c) : null
  })
}

export type SetInfo = { code: string; name: string; released: string; icon: string; digital: boolean; type: string }

/** Coleções do Scryfall (para conferir o código lido na carta e para travar uma edição) */
export function loadSets(): Promise<Map<string, SetInfo>> {
  return cached('sets', async () => {
    type Raw = { code: string; name: string; released_at?: string; icon_svg_uri?: string; digital?: boolean; set_type?: string }
    const body = await get<{ data: Raw[] }>('/sets')
    const map = new Map<string, SetInfo>()
    for (const s of body?.data ?? [])
      map.set(s.code.toLowerCase(), {
        code: s.code.toLowerCase(),
        name: s.name,
        released: s.released_at ?? '',
        icon: s.icon_svg_uri ?? '',
        digital: !!s.digital,
        type: s.set_type ?? '',
      })
    return map
  })
}

/** Cartas de uma coleção num idioma (com o nome impresso), para achar cartas em português pelo nome */
export function printedCards(set: string, lang: string): Promise<ScanCard[]> {
  const q = `set:${set.toLowerCase()} lang:${lang}`
  return cached(`printed:${q}`, () => search(q, 'set', 4))
}
