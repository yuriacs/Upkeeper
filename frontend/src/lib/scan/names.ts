/*
 * Nomes de todas as cartas (catálogo do Scryfall, ~36 mil) e a busca aproximada do que o OCR leu
 * no topo da carta. O OCR erra letras ("Usin, the Spirit Dragon"), junta lixo nas pontas (o
 * símbolo de mana vira "&X") e às vezes pega a linha errada: cada linha lida é comparada com os
 * nomes pelo melhor trecho (distância de edição com início e fim livres), depois de uma pré-seleção
 * por trigramas. Também serve de autocompletar na busca manual (funciona sem internet depois da 1ª vez).
 */

const CATALOG_URL = 'https://api.scryfall.com/catalog/card-names'
const CACHE = 'upkeeper-scan-v1'
const MAX_AGE = 7 * 24 * 3600 * 1000 // o catálogo muda a cada coleção nova: atualiza por semana

/** Nome sem acento, minúsculo, só letras e números (apóstrofo some: "Praetors’" = "praetors") */
export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const letters = (s: string) => (s.match(/[a-z]/g) ?? []).length

function grams(s: string): Set<string> {
  const p = ` ${s} `
  const out = new Set<string>()
  for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3))
  return out
}

/** Uma face (ou o nome inteiro) de uma carta: "Delver of Secrets" aponta para o nome completo */
type Face = { key: string; full: string; grams: number }

export type NameIndex = { faces: Face[]; byGram: Map<string, number[]>; names: string[] }

export function buildIndex(names: string[]): NameIndex {
  const faces: Face[] = []
  for (const full of names) {
    // Versões de Alchemy ("A-...") só existem no digital
    if (full.startsWith('A-')) continue
    const parts = full.includes(' // ') ? [full, ...full.split(' // ')] : [full]
    for (const part of parts) {
      const key = norm(part)
      if (key.length >= 2) faces.push({ key, full, grams: 0 })
    }
  }
  const byGram = new Map<string, number[]>()
  faces.forEach((f, i) => {
    const g = grams(f.key)
    f.grams = g.size
    for (const t of g) {
      const list = byGram.get(t)
      if (list) list.push(i)
      else byGram.set(t, [i])
    }
  })
  return { faces, byGram, names: names.filter((n) => !n.startsWith('A-')) }
}

/** Catálogo guardado no Cache Storage do navegador (vale offline); se estiver velho, atualiza por trás */
async function fetchCatalog(): Promise<string[]> {
  const fresh = async () => {
    const r = await fetch(CATALOG_URL, { headers: { Accept: 'application/json' } })
    if (!r.ok) throw new Error(`Scryfall ${r.status}`)
    const body = (await r.json()) as { data: string[] }
    try {
      const cache = await caches.open(CACHE)
      await cache.put(
        CATALOG_URL,
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'X-Fetched-At': String(Date.now()) } }),
      )
    } catch {
      /* sem Cache Storage (aba anônima em alguns navegadores): segue sem guardar */
    }
    return body.data
  }
  try {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(CATALOG_URL)
    if (hit) {
      const age = Date.now() - Number(hit.headers.get('X-Fetched-At') ?? 0)
      const data = ((await hit.json()) as { data: string[] }).data
      if (age > MAX_AGE) void fresh().catch(() => undefined)
      return data
    }
  } catch {
    /* segue para a rede */
  }
  return fresh()
}

let loading: Promise<NameIndex> | null = null

/** O índice dos nomes (baixa o catálogo uma vez; as chamadas seguintes reaproveitam) */
export function loadNames(): Promise<NameIndex> {
  if (!loading) {
    loading = fetchCatalog().then(buildIndex)
    loading.catch(() => (loading = null))
  }
  return loading
}

/** Distância de edição do nome com o melhor trecho do texto (início e fim livres no texto) */
function substringDistance(name: string, text: string): { dist: number; start: number; end: number } {
  const m = text.length
  let prev = new Int32Array(m + 1) // início livre: a 1ª linha é toda zero
  let prevStart = Int32Array.from({ length: m + 1 }, (_, j) => j)
  let cur = new Int32Array(m + 1)
  let curStart = new Int32Array(m + 1)
  for (let i = 1; i <= name.length; i++) {
    cur[0] = i
    curStart[0] = 0
    const ch = name.charCodeAt(i - 1)
    for (let j = 1; j <= m; j++) {
      const sub = prev[j - 1] + (ch === text.charCodeAt(j - 1) ? 0 : 1)
      const del = prev[j] + 1
      const ins = cur[j - 1] + 1
      if (sub <= del && sub <= ins) {
        cur[j] = sub
        curStart[j] = prevStart[j - 1]
      } else if (del <= ins) {
        cur[j] = del
        curStart[j] = prevStart[j]
      } else {
        cur[j] = ins
        curStart[j] = curStart[j - 1]
      }
    }
    ;[prev, cur] = [cur, prev]
    ;[prevStart, curStart] = [curStart, prevStart]
  }
  let dist = Infinity
  let end = 0
  for (let j = 0; j <= m; j++)
    if (prev[j] < dist) {
      dist = prev[j]
      end = j
    }
  return { dist, start: prevStart[end], end }
}

export type NameMatch = {
  /** Nome completo da carta ("Delver of Secrets // Insectile Aberration") */
  name: string
  /** Face que bateu com a linha lida */
  face: string
  /** 1 = idêntico; desconta letras erradas e letras da linha fora do nome */
  score: number
  /** Letras da linha fora do trecho casado */
  outside: number
  line: string
}

/** O nome que mais parece com uma linha do OCR (sem limite de nota) */
export function matchLine(idx: NameIndex, raw: string): NameMatch | null {
  const text = norm(raw)
  if (letters(text) < 3) return null
  const hits = new Map<number, number>()
  for (const g of grams(text)) {
    const list = idx.byGram.get(g)
    // Trigramas comuns demais ("the") não ajudam a escolher
    if (!list || list.length > 4000) continue
    for (const i of list) hits.set(i, (hits.get(i) ?? 0) + 1)
  }
  const ranked = [...hits].map(([i, h]) => [i, h / idx.faces[i].grams] as const).sort((a, b) => b[1] - a[1]).slice(0, 250)
  let best: NameMatch | null = null
  for (const [i] of ranked) {
    const f = idx.faces[i]
    const { dist, start, end } = substringDistance(f.key, text)
    const sim = 1 - dist / f.key.length
    // Lixo de 1–2 letras nas pontas é comum (moldura, símbolo de mana); uma palavra inteira a mais, não
    const outside = letters(text.slice(0, start)) + letters(text.slice(end))
    const score = sim - 0.04 * Math.max(0, outside - 2)
    if (!best || score > best.score || (score === best.score && f.key.length > norm(best.face).length))
      best = { name: f.full, face: f.key, score, outside, line: raw.trim() }
  }
  return best
}

/** Nota (0–1) de um nome qualquer (o impresso em português, por exemplo) contra uma linha lida */
export function scoreName(name: string, raw: string): number {
  const key = norm(name)
  const text = norm(raw)
  if (!key || !text) return 0
  const { dist, start, end } = substringDistance(key, text)
  const outside = letters(text.slice(0, start)) + letters(text.slice(end))
  return 1 - dist / key.length - 0.04 * Math.max(0, outside - 2)
}

/** Melhor nome entre as linhas lidas */
export function matchText(idx: NameIndex, text: string): NameMatch | null {
  let best: NameMatch | null = null
  for (const line of text.split('\n')) {
    const m = matchLine(idx, line)
    if (m && (!best || m.score > best.score)) best = m
  }
  return best
}

/**
 * Quanto confiar: "sure" adiciona na hora; "likely" precisa da mesma leitura duas vezes seguidas
 * (nomes curtos como "Opt" aparecem dentro de qualquer lixo, por isso exigem leitura perfeita).
 */
export function confidence(m: NameMatch | null): 'sure' | 'likely' | null {
  if (!m) return null
  const len = m.face.replace(/ /g, '').length
  if (len < 6) return m.score >= 0.99 && m.outside <= 1 ? 'likely' : null
  if (m.score >= 0.95 && len >= 8) return 'sure'
  return m.score >= 0.82 ? 'likely' : null
}

/** Autocompletar da busca manual: começa com o texto primeiro, depois contém; os mais curtos antes */
export function suggest(idx: NameIndex, query: string, limit = 12): string[] {
  const q = norm(query)
  if (q.length < 2) return []
  const starts: string[] = []
  const contains: string[] = []
  const seen = new Set<string>()
  for (const f of idx.faces) {
    if (seen.has(f.full)) continue
    if (f.key.startsWith(q)) {
      starts.push(f.full)
      seen.add(f.full)
    } else if (f.key.includes(q)) {
      contains.push(f.full)
      seen.add(f.full)
    }
  }
  const byLength = (a: string, b: string) => a.length - b.length || a.localeCompare(b)
  return [...starts.sort(byLength), ...contains.sort(byLength)].slice(0, limit)
}
