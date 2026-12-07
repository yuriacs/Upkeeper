/*
 * Nomes de todas as cartas (catálogo do Scryfall), para achar o nome que a câmera leu. A busca
 * aproximada é a mesma do site (@site/scan/names); aqui só muda onde o catálogo fica guardado: no
 * aparelho, atualizado uma vez por semana.
 */
import { buildIndex, type NameIndex } from '@site/scan/names'

const URL = 'https://api.scryfall.com/catalog/card-names'
const KEY = 'upkeeper-mobile:card-names'
const MAX_AGE = 7 * 24 * 3600 * 1000

type Saved = { at: number; names: string[] }

async function download(): Promise<string[]> {
  const r = await fetch(URL, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`Scryfall ${r.status}`)
  const names = ((await r.json()) as { data: string[] }).data
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), names } satisfies Saved))
  } catch {
    /* sem espaço: baixa de novo na próxima vez */
  }
  return names
}

function saved(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    return null
  }
}

let loading: Promise<NameIndex> | null = null

export function loadNames(): Promise<NameIndex> {
  if (!loading) {
    const cached = saved()
    if (cached) {
      if (Date.now() - cached.at > MAX_AGE) void download().catch(() => undefined)
      loading = Promise.resolve(buildIndex(cached.names))
    } else {
      loading = download().then(buildIndex)
      loading.catch(() => (loading = null))
    }
  }
  return loading
}
