/*
 * Abrir boosters por diversão (página /pack-opening): tudo no navegador, nada vai ao servidor
 * nem fica salvo. As edições e as cartas vêm do Scryfall; a montagem do pacote é aproximada
 * (proporções de comum, incomum, rara/mítica, terreno e foil de um play booster ou draft booster).
 */

export type PackKind = 'play' | 'draft'
export type Rarity = 'common' | 'uncommon' | 'rare' | 'mythic'

export type PackSet = {
  code: string
  name: string
  icon: string
  released: string
  type: string
  cards: number
}

/** O jeito especial de uma carta (arte alternativa); null: a versão normal */
export type Special = 'showcase' | 'borderless' | 'extended' | 'fullart' | null

export type PackCard = {
  uid: string
  id: string
  name: string
  rarity: Rarity
  image: string
  /** Verso, nas cartas de duas faces */
  back: string | null
  foil: boolean
  special: Special
  usd: number | null
  land: boolean
}

type ScryFace = { image_uris?: { normal?: string } }
type ScryCard = {
  id: string
  name: string
  rarity: string
  type_line?: string
  booster?: boolean
  digital?: boolean
  promo_types?: string[]
  frame_effects?: string[]
  border_color?: string
  full_art?: boolean
  finishes?: string[]
  image_uris?: { normal?: string }
  card_faces?: ScryFace[]
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null }
}

type Print = {
  id: string
  name: string
  rarity: Rarity
  image: string
  back: string | null
  special: Special
  land: boolean
  usd: number | null
  usdFoil: number | null
  canFoil: boolean
  canNonfoil: boolean
}

export type SetPool = {
  commons: Print[]
  uncommons: Print[]
  rares: Print[]
  mythics: Print[]
  lands: Print[]
  /** Versões especiais (showcase, sem borda, arte estendida) por raridade */
  variants: Record<Rarity, Print[]>
}

const HEADERS = { Accept: 'application/json' }

/** fetch com novas tentativas quando o Scryfall está ocupado (429/5xx) ou a rede falha */
async function scry(url: string, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null
    try {
      res = await fetch(url, { headers: HEADERS, signal })
    } catch (err) {
      if (signal?.aborted || attempt >= 3) throw err
    }
    if (res && ((res.status !== 429 && res.status < 500) || attempt >= 3)) return res
    await new Promise((r) => setTimeout(r, 800 * 2 ** attempt))
  }
}

// Tipos de edição com booster de verdade
const SET_TYPES = new Set(['core', 'expansion', 'masters', 'draft_innovation', 'funny'])

let setsCache: Promise<PackSet[]> | null = null

/** Edições que tiveram booster, da mais nova para a mais antiga */
export function fetchSets(): Promise<PackSet[]> {
  setsCache ??= (async () => {
    const r = await scry('https://api.scryfall.com/sets')
    if (!r.ok) throw new Error(`Scryfall ${r.status}`)
    const d: {
      data: { code: string; name: string; icon_svg_uri: string; released_at?: string; set_type: string; card_count: number; digital: boolean }[]
    } = await r.json()
    const today = new Date().toISOString().slice(0, 10)
    return d.data
      .filter((s) => SET_TYPES.has(s.set_type) && !s.digital && s.card_count >= 60 && (s.released_at ?? '9') <= today)
      .map((s) => ({
        code: s.code,
        name: s.name,
        icon: s.icon_svg_uri,
        released: s.released_at ?? '',
        type: s.set_type,
        cards: s.card_count,
      }))
      .sort((a, b) => b.released.localeCompare(a.released))
  })()
  setsCache.catch(() => (setsCache = null))
  return setsCache
}

/** Play booster a partir de Karlov Manor (fev/2024); antes, draft booster */
export const defaultKind = (set: PackSet): PackKind => (set.released >= '2024-02-09' ? 'play' : 'draft')

function special(c: ScryCard): Special {
  const fx = c.frame_effects ?? []
  if (fx.includes('showcase')) return 'showcase'
  if (fx.includes('extendedart')) return 'extended'
  if (c.border_color === 'borderless') return 'borderless'
  if (c.full_art && !(c.type_line ?? '').startsWith('Basic Land')) return 'fullart'
  return null
}

const price = (v?: string | null) => (v ? Number(v) || null : null)

function toPrint(c: ScryCard): Print | null {
  const front = c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal
  if (!front) return null
  const rarity: Rarity =
    c.rarity === 'common' || c.rarity === 'uncommon' || c.rarity === 'rare' || c.rarity === 'mythic'
      ? c.rarity
      : 'mythic' // "special"/"bonus" (ex.: cartas da The List e timeshifted) contam como míticas
  const finishes = c.finishes ?? ['nonfoil']
  return {
    id: c.id,
    name: c.name,
    rarity,
    image: front,
    back: c.image_uris ? null : (c.card_faces?.[1]?.image_uris?.normal ?? null),
    special: special(c),
    land: (c.type_line ?? '').startsWith('Basic Land'),
    usd: price(c.prices?.usd),
    usdFoil: price(c.prices?.usd_foil) ?? price(c.prices?.usd_etched),
    canFoil: finishes.includes('foil') || finishes.includes('etched'),
    canNonfoil: finishes.includes('nonfoil'),
  }
}

const poolCache = new Map<string, Promise<SetPool>>()

/** Todas as cartas da edição que saem em booster, separadas por raridade (guardadas só nesta aba) */
export function fetchPool(code: string, signal?: AbortSignal): Promise<SetPool> {
  const hit = poolCache.get(code)
  if (hit) return hit
  const job = (async () => {
    const all: ScryCard[] = []
    let url: string | null =
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${code} game:paper`)}&unique=prints&order=set`
    while (url) {
      const r = await scry(url, signal)
      if (r.status === 404) break
      if (!r.ok) throw new Error(`Scryfall ${r.status}`)
      const d: { data?: ScryCard[]; has_more?: boolean; next_page?: string } = await r.json()
      all.push(...(d.data ?? []))
      url = d.has_more ? (d.next_page ?? null) : null
      if (url) await new Promise((res) => setTimeout(res, 120)) // o Scryfall pede ~10 consultas/s no máximo
    }
    const fun = (c: ScryCard) => (c.promo_types ?? []).includes('boosterfun')
    // Edições antigas às vezes não marcam "booster": aí vale tudo que não é promo
    const inBooster = all.some((c) => c.booster) ? all.filter((c) => c.booster || fun(c)) : all
    const pool: SetPool = {
      commons: [],
      uncommons: [],
      rares: [],
      mythics: [],
      lands: [],
      variants: { common: [], uncommon: [], rare: [], mythic: [] },
    }
    const seen = new Set<string>()
    for (const c of inBooster) {
      if (c.digital) continue
      const p = toPrint(c)
      if (!p) continue
      if (p.land) {
        pool.lands.push(p)
        continue
      }
      if (p.special || fun(c)) {
        pool.variants[p.rarity].push({ ...p, special: p.special ?? 'showcase' })
        continue
      }
      // Uma edição pode ter a mesma carta duas vezes (ex.: lâminas de pré-venda): basta uma
      if (seen.has(p.name)) continue
      seen.add(p.name)
      ;({ common: pool.commons, uncommon: pool.uncommons, rare: pool.rares, mythic: pool.mythics })[p.rarity].push(p)
    }
    if (!pool.commons.length && !pool.uncommons.length && !pool.rares.length) throw new Error('empty')
    return pool
  })()
  poolCache.set(code, job)
  job.catch(() => poolCache.delete(code))
  return job
}

// ---- montagem do pacote ---------------------------------------------------------------------

const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
let uidSeq = 0

function fallback(pool: SetPool, rarity: Rarity): Print[] {
  const order: Rarity[] =
    rarity === 'mythic' ? ['mythic', 'rare', 'uncommon', 'common'] : rarity === 'rare' ? ['rare', 'mythic', 'uncommon', 'common'] : rarity === 'uncommon' ? ['uncommon', 'common', 'rare'] : ['common', 'uncommon', 'rare']
  const lists: Record<Rarity, Print[]> = { common: pool.commons, uncommon: pool.uncommons, rare: pool.rares, mythic: pool.mythics }
  for (const r of order) if (lists[r].length) return lists[r]
  return pool.commons
}

/** Chance de a carta sair na versão especial, quando a edição tem uma (aproximada) */
const VARIANT_CHANCE: Record<Rarity, number> = { common: 0.03, uncommon: 0.05, rare: 0.12, mythic: 0.2 }

function card(pool: SetPool, rarity: Rarity, foil: boolean, avoid: Set<string>): PackCard {
  let list = fallback(pool, rarity)
  const variants = pool.variants[rarity]
  if (variants.length && Math.random() < VARIANT_CHANCE[rarity]) list = variants
  let p = pick(list)
  // Sem a mesma carta duas vezes no pacote (tenta algumas vezes)
  for (let i = 0; i < 6 && avoid.has(p.name) && list.length > 1; i++) p = pick(list)
  avoid.add(p.name)
  const isFoil = foil ? p.canFoil || !p.canNonfoil : !p.canNonfoil && p.canFoil
  return {
    uid: `c${++uidSeq}`,
    id: p.id,
    name: p.name,
    rarity: p.rarity,
    image: p.image,
    back: p.back,
    foil: isFoil,
    special: p.special,
    usd: isFoil ? (p.usdFoil ?? p.usd) : (p.usd ?? p.usdFoil),
    land: p.land,
  }
}

function rareSlot(pool: SetPool): Rarity {
  if (!pool.mythics.length) return 'rare'
  if (!pool.rares.length) return 'mythic'
  return Math.random() < 1 / 7.4 ? 'mythic' : 'rare'
}

/** Raridade do curinga: qualquer uma, com as raras bem mais difíceis */
function wildRarity(pool: SetPool): Rarity {
  const r = Math.random()
  if (r < 0.04 && pool.mythics.length) return 'mythic'
  if (r < 0.16) return 'rare'
  if (r < 0.48) return 'uncommon'
  return 'common'
}

function landCard(pool: SetPool, foil: boolean, avoid: Set<string>): PackCard {
  if (!pool.lands.length) return card(pool, 'common', foil, avoid)
  const p = pick(pool.lands)
  return {
    uid: `c${++uidSeq}`,
    id: p.id,
    name: p.name,
    rarity: 'common',
    image: p.image,
    back: null,
    foil: foil && p.canFoil,
    special: null,
    usd: foil && p.canFoil ? (p.usdFoil ?? p.usd) : p.usd,
    land: true,
  }
}

/** Um pacote, na ordem em que as cartas aparecem (comuns primeiro, a rara por último) */
export function buildPack(pool: SetPool, kind: PackKind): PackCard[] {
  const avoid = new Set<string>()
  const out: PackCard[] = []
  if (kind === 'play') {
    // 14 cartas: 6 comuns, 1 comum (ou da The List), 3 incomuns, terreno, curinga, foil, rara/mítica
    for (let i = 0; i < 7; i++) out.push(card(pool, 'common', false, avoid))
    for (let i = 0; i < 3; i++) out.push(card(pool, 'uncommon', false, avoid))
    out.push(landCard(pool, Math.random() < 0.2, avoid))
    out.push(card(pool, wildRarity(pool), false, avoid))
    out.push(card(pool, wildRarity(pool), true, avoid))
    out.push(card(pool, rareSlot(pool), false, avoid))
  } else {
    // 15 cartas: 10 comuns (uma vira foil de qualquer raridade em ~1/3 dos pacotes), 3 incomuns, rara/mítica, terreno
    const foil = Math.random() < 1 / 3
    for (let i = 0; i < (foil ? 9 : 10); i++) out.push(card(pool, 'common', false, avoid))
    out.push(landCard(pool, false, avoid))
    for (let i = 0; i < 3; i++) out.push(card(pool, 'uncommon', false, avoid))
    if (foil) out.push(card(pool, wildRarity(pool), true, avoid))
    out.push(card(pool, rareSlot(pool), false, avoid))
  }
  return out
}

const RANK: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, mythic: 3 }

/** Quão "boa" é a carta para o efeito: 0 comum … 3 mítica; foil e arte especial sobem um pouco */
export const hype = (c: PackCard) => RANK[c.rarity] + (c.foil ? 0.5 : 0) + (c.special ? 0.5 : 0)

/** A carta merece a animação especial (rara, mítica, foil, duas faces ou arte especial) */
export const isHit = (c: PackCard) => c.rarity === 'rare' || c.rarity === 'mythic' || c.foil || !!c.special || !!c.back

export const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Baixa as imagens antes de virar as cartas (sem esperar mais que `ms`) */
export function preload(urls: string[], ms = 6000): Promise<void> {
  const all = Promise.all(
    urls.map(
      (u) =>
        new Promise<void>((resolve) => {
          const img = new Image()
          img.onload = img.onerror = () => resolve()
          img.src = u
        }),
    ),
  ).then(() => undefined)
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, ms))])
}
