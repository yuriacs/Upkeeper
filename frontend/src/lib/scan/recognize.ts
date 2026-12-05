/*
 * O reconhecimento de uma carta, em duas partes:
 *  1. readCard: o OCR lê o nome (faixa do topo; se não der, uma área maior) e a linha de edição do
 *     rodapé ("CMM • EN", "0410"), e o nome lido é procurado entre todos os nomes de carta.
 *  2. identify: com o nome, acha a edição exata no Scryfall pela coleção e número lidos (ou a
 *     travada pela pessoa; sem nada disso, a mais recente). Sem nome em inglês, tenta a carta pela
 *     edição+número ou pelo nome impresso em português daquela coleção.
 * Funciona para cartas com a moldura de 2015 em diante (edição e número no rodapé); nas antigas só o
 * nome é lido, e a edição fica para escolher na lista.
 */
import { band } from './frame'
import { confidence, loadNames, matchText, norm, scoreName, type NameMatch } from './names'
import { BLOCK, readText, SPARSE } from './ocr'
import { bySetNumber, loadSets, printedCards, printsOf, type ScanCard } from './scryfall'

/** Idiomas impressos no rodapé → código do Scryfall */
const LANGS: Record<string, string> = {
  EN: 'en', PT: 'pt', ES: 'es', SP: 'es', FR: 'fr', DE: 'de', IT: 'it', JP: 'ja', JA: 'ja', KO: 'ko', KR: 'ko',
  RU: 'ru', CS: 'zhs', CT: 'zht', PH: 'ph',
}

export type InfoLine = { set?: string; lang?: string; numbers: string[] }

/**
 * Lê o rodapé: "U 0410 / CMM • EN", "097/271 C / ONE • EN", "393 U / KHM • PT". O separador "•"
 * sai do OCR como "+", "«", "*"...; o idioma logo depois do código confirma que é a linha certa.
 */
export function parseInfo(text: string): InfoLine {
  const up = text.toUpperCase()
  const m = /\b([A-Z0-9]{3,5})\s*[^A-Z0-9\s]{0,3}\s*(EN|PT|ES|SP|FR|DE|IT|JP|JA|KO|KR|RU|CS|CT|PH)\b/.exec(up)
  const numbers: string[] = []
  // Números de 1 a 4 algarismos (com ou sem "/total"); o ano do copyright fica de fora
  for (const n of up.matchAll(/(?<![\d©])(\d{1,4})(?:\s*\/\s*\d{2,4})?(?!\d)/g)) {
    const after = up.slice((n.index ?? 0) + n[0].length, (n.index ?? 0) + n[0].length + 8)
    if (/WIZ/.test(after)) continue
    numbers.push(n[1].replace(/^0+(?=\d)/, ''))
  }
  return { ...(m ? { set: m[1].toLowerCase(), lang: LANGS[m[2]] } : {}), numbers: [...new Set(numbers)] }
}

export type Reading = {
  name: NameMatch | null
  level: 'sure' | 'likely' | null
  info: InfoLine
  /** Texto lido no topo (para achar o nome impresso em português) */
  title: string
}

/** OCR de uma carta (o recorte do guia, de pé). Não usa a internet depois do 1º carregamento. */
export async function readCard(card: HTMLCanvasElement): Promise<Reading> {
  const names = await loadNames()
  // Faixa do nome: a carta encaixada no guia tem o nome entre 2% e 14% da altura; à direita fica o custo
  let title = await readText(band(card, 0.035, 0.02, 0.82, 0.14, 150), BLOCK)
  let name = matchText(names, title)
  if (!confidence(name)) {
    // Carta menor que o guia ou deslocada: uma área maior, procurando texto solto
    const wide = await readText(band(card, 0.02, 0, 0.98, 0.2, 260), SPARSE)
    const other = matchText(names, wide)
    if (other && (!name || other.score > name.score)) name = other
    title = `${title}\n${wide}`
  }
  const info = parseInfo(await readText(band(card, 0.02, 0.905, 0.55, 0.995, 220), BLOCK))
  return { name, level: confidence(name), info, title }
}

export type IdentifyPrefs = {
  /** Idioma das cartas: "auto" usa o impresso no rodapé */
  lang: 'auto' | 'en' | 'pt'
  /** Coleção travada (código do Scryfall), para escanear uma coleção inteira */
  setLock: string
}

export type Identified = {
  card: ScanCard
  /** Nome completo da carta (inglês) */
  name: string
  /** Leitura firme: entra na lista na hora; senão, só se a próxima leitura confirmar */
  sure: boolean
  /** Como a edição foi escolhida */
  how: 'name' | 'set' | 'number' | 'locked' | 'printed' | 'code'
}

const editDistance = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

const PICKS = 'upkeeper-app:printing-picks'

/** Edição que a pessoa escolheu à mão para um nome: vira a escolha padrão desse nome */
export function rememberPick(card: ScanCard) {
  try {
    const picks = JSON.parse(localStorage.getItem(PICKS) ?? '{}') as Record<string, string>
    picks[card.name] = card.id
    localStorage.setItem(PICKS, JSON.stringify(picks))
  } catch {
    /* sem armazenamento */
  }
}
function pickedFor(name: string): string | undefined {
  try {
    return (JSON.parse(localStorage.getItem(PICKS) ?? '{}') as Record<string, string>)[name]
  } catch {
    return undefined
  }
}

/** Edição mais provável entre as edições de um nome, pelo que se leu no rodapé */
function choosePrinting(prints: ScanCard[], info: InfoLine, lang: string | undefined): { card: ScanCard; how: Identified['how'] } | null {
  if (!prints.length) return null
  let pool = prints
  let how: Identified['how'] = 'name'
  if (info.set) {
    const exact = pool.filter((p) => p.set.toLowerCase() === info.set)
    // Uma letra trocada no código ("LAM" lido para "2XM" não passa; "FON" para "FDN" passa)
    const near = exact.length ? exact : pool.filter((p) => editDistance(p.set.toLowerCase(), info.set!) <= 1)
    if (near.length && new Set(near.map((p) => p.set)).size === 1) {
      pool = near
      how = 'set'
    }
  }
  if (info.numbers.length) {
    const byNumber = pool.filter((p) => info.numbers.includes(p.number.replace(/^0+(?=\d)/, '')))
    if (byNumber.length && (how === 'set' || new Set(byNumber.map((p) => p.set)).size === 1)) {
      pool = byNumber
      how = 'number'
    }
  }
  if (how === 'set') {
    // Coleção lida, número não: a impressão normal dela (sem promo, o menor número; as variantes de
    // arte estendida, sem borda ou etched vêm com números maiores, depois da coleção principal)
    const regular = pool.filter((p) => !p.promo)
    pool = [...(regular.length ? regular : pool)].sort((a, b) => (parseInt(a.number, 10) || 1e6) - (parseInt(b.number, 10) || 1e6))
  }
  if (how === 'name') {
    // Sem edição lida: a que a pessoa escolheu da última vez; senão a mais nova que não seja promo
    const picked = pickedFor(prints[0].name)
    const remembered = picked && pool.find((p) => p.id === picked)
    if (remembered) return { card: remembered, how }
    const regular = pool.filter((p) => !p.promo)
    if (regular.length) pool = regular
  }
  const inLang = lang && lang !== 'en' ? pool.filter((p) => p.lang === lang) : []
  const english = pool.filter((p) => p.lang === 'en')
  return { card: (inLang[0] ?? english[0] ?? pool[0])!, how }
}

/** A carta da leitura (com a edição); null se não deu para saber qual é */
export async function identify(reading: Reading, prefs: IdentifyPrefs): Promise<Identified | null> {
  const lang = prefs.lang === 'auto' ? reading.info.lang : prefs.lang
  const lock = prefs.setLock || undefined
  // Código lido no rodapé só vale se existir (o OCR inventa códigos às vezes)
  const sets = await loadSets().catch(() => null)
  const info: InfoLine = { ...reading.info }
  if (info.set && sets && !sets.has(info.set)) delete info.set
  if (lock) info.set = lock

  if (reading.name && reading.level) {
    let prints = await printsOf(reading.name.name, { lang, ...(lock ? { set: lock } : {}) })
    if (!prints.length && lock) prints = await printsOf(reading.name.name, { lang })
    const chosen = choosePrinting(prints, info, lang)
    if (chosen)
      return {
        card: chosen.card,
        name: reading.name.name,
        // Coleção lida sem o número: a impressão é um palpite, então espera outra leitura (que pode achar o número)
        sure: reading.level === 'sure' && chosen.how !== 'set',
        how: lock && chosen.card.set.toLowerCase() === lock ? 'locked' : chosen.how,
      }
  }

  if (info.set) {
    // Carta em outro idioma: o nome impresso daquela coleção ("Raio" → Lightning Bolt)
    if (lang && lang !== 'en') {
      const printed = await printedCards(info.set, lang).catch(() => [] as ScanCard[])
      const lines = reading.title.split('\n').filter((l) => norm(l).length >= 3)
      let best: { card: ScanCard; score: number } | null = null
      for (const c of printed) {
        if (!c.printedName || norm(c.printedName).length < 4) continue
        for (const line of lines) {
          const score = scoreName(c.printedName, line)
          if (!best || score > best.score) best = { card: c, score }
        }
      }
      if (best && best.score >= 0.8) {
        const same = printed.filter((c) => c.printedName === best.card.printedName)
        const byNumber = same.find((c) => info.numbers.includes(c.number.replace(/^0+(?=\d)/, '')))
        return { card: byNumber ?? best.card, name: best.card.name, sure: false, how: 'printed' }
      }
    }
    // Só a edição e o número: confirma pela próxima leitura (o número lido erra às vezes)
    for (const number of info.numbers.slice(0, 2)) {
      let card = await bySetNumber(info.set, number, lang).catch(() => null)
      if (!card && lang && lang !== 'en') card = await bySetNumber(info.set, number).catch(() => null)
      if (card) return { card, name: card.name, sure: false, how: 'code' }
    }
  }
  return null
}
